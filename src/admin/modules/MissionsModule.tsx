import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import { normalizeAsciiLower } from '../../utils/asciiNormalize';
import {
  Sparkles,
  Plus,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  Clock,
  ExternalLink,
  Gift,
  Wallet,
  Bot,
  Key,
  FileText,
  AlertTriangle,
  RefreshCw,
  Search,
  Check,
  Copy,
  Zap,
  Shield,
  Layers,
  HelpCircle,
  Eye,
  EyeOff,
  Users,
  X,
} from 'lucide-react';
import type {
  Mission,
  MissionSubmission,
  MissionAiApiKey,
  MissionAuditLog,
  MissionRewardCode,
} from '../../types/mission';
import { missionService } from '../../services/missionService';
import { useModalEscape } from '../../hooks/useModalEscape';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

export const MissionsModule: React.FC = () => {
  const { t, language, formatCurrency, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const { platformWalletEnabled } = useBrand();
  const [activeTab, setActiveTab] = useState<'missions' | 'submissions' | 'pools' | 'ai_keys'>('missions');
  const [isLoading, setIsLoading] = useState(false);
  const [notification, setNotification] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // --- Missions State ---
  const [missions, setMissions] = useState<Mission[]>([]);
  const [isMissionModalOpen, setIsMissionModalOpen] = useState(false);
  const [editingMission, setEditingMission] = useState<Partial<Mission> | null>(null);

  // --- Missions Selection & Batch State ---
  const [selectedMissionIds, setSelectedMissionIds] = useState<string[]>([]);
  const [isBatchProcessing, setIsBatchProcessing] = useState(false);
  const [togglingMissionId, setTogglingMissionId] = useState<string | null>(null);
  const [missionSearch, setMissionSearch] = useState<string>('');
  const [missionFilterStatus, setMissionFilterStatus] = useState<'ALL' | 'ACTIVE' | 'CLOSED'>('ALL');

  // --- Submissions State ---
  const [submissions, setSubmissions] = useState<MissionSubmission[]>([]);
  const [filterMissionId, setFilterMissionId] = useState<string>('all');
  const [filterStatus, setFilterStatus] = useState<string>('all');
  const [rejectingSubId, setRejectingSubId] = useState<string | null>(null);
  const [rejectionReason, setRejectionReason] = useState<string>('');

  // --- Reward Pools State ---
  const [selectedPoolMissionId, setSelectedPoolMissionId] = useState<string>('');
  const [poolCodes, setPoolCodes] = useState<MissionRewardCode[]>([]);
  const [poolStats, setPoolStats] = useState<{ total: number; available: number; claimed: number } | null>(null);
  const [rawCodesInput, setRawCodesInput] = useState<string>('');

  // --- AI Keys & Logs State ---
  const [aiKeys, setAiKeys] = useState<MissionAiApiKey[]>([]);
  const [newKeyName, setNewKeyName] = useState<string>('');
  const [newKeyScope, setNewKeyScope] = useState<'FULL' | 'REVIEW_ONLY'>('FULL');
  const [copiedEndpoint, setCopiedEndpoint] = useState<string | null>(null);
  const [generatedRawKey, setGeneratedRawKey] = useState<string | null>(null);
  const [auditLogs, setAuditLogs] = useState<MissionAuditLog[]>([]);
  const [isCopiedKey, setIsCopiedKey] = useState(false);

  useModalEscape(isMissionModalOpen, () => setIsMissionModalOpen(false));
  useModalEscape(Boolean(rejectingSubId), () => setRejectingSubId(null));

  const showNotification = (type: 'success' | 'error', message: string) => {
    setNotification({ type, message });
    setTimeout(() => setNotification(null), 4000);
  };

  // 1. Fetch Missions
  const loadMissions = async () => {
    setIsLoading(true);
    try {
      const res = await missionService.getMissions(true);
      if (res.success) {
        setMissions(res.missions);
        if (!selectedPoolMissionId && res.missions.length > 0) {
          const codeMission = res.missions.find((m) => m.reward_type === 'CODE');
          if (codeMission) setSelectedPoolMissionId(codeMission.id);
        }
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errLoadMissions'));
    } finally {
      setIsLoading(false);
    }
  };

  // 2. Fetch Submissions
  const loadSubmissions = async () => {
    setIsLoading(true);
    try {
      const res = await missionService.getAdminSubmissions(filterMissionId, filterStatus);
      if (res.success) {
        setSubmissions(res.submissions);
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errLoadSubmissions'));
    } finally {
      setIsLoading(false);
    }
  };

  // 3. Fetch Pool Codes
  const loadPoolCodes = async (missionId: string) => {
    if (!missionId) return;
    setIsLoading(true);
    try {
      const res = await missionService.getRewardPool(missionId);
      if (res.success) {
        setPoolCodes(res.codes);
        setPoolStats(res.stats);
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errLoadPool'));
    } finally {
      setIsLoading(false);
    }
  };

  // 4. Fetch AI Keys & Audit Logs
  const loadAiKeysAndLogs = async () => {
    setIsLoading(true);
    try {
      const [keysRes, logsRes] = await Promise.all([
        missionService.getAiKeys(),
        missionService.getAuditLogs(),
      ]);
      if (keysRes.success) setAiKeys(keysRes.keys);
      if (logsRes.success) setAuditLogs(logsRes.logs);
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errLoadAiLogs'));
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'missions') loadMissions();
    else if (activeTab === 'submissions') loadSubmissions();
    else if (activeTab === 'pools') {
      if (missions.length === 0) loadMissions();
      else if (selectedPoolMissionId) loadPoolCodes(selectedPoolMissionId);
    } else if (activeTab === 'ai_keys') loadAiKeysAndLogs();
  }, [activeTab, filterMissionId, filterStatus]);

  useEffect(() => {
    if (activeTab === 'pools' && selectedPoolMissionId) {
      loadPoolCodes(selectedPoolMissionId);
    }
  }, [selectedPoolMissionId]);

  // --- Handlers: Missions CRUD ---
  const handleOpenCreateMission = () => {
    setEditingMission({
      title: '',
      description: '',
      task_type: 'POST_SHARE_GROUP_PAGE',
      target_channel_name: '',
      target_channel_url: '',
      guide_steps: [
        t('admOpsBExt.ms_guideStep1'),
        t('admOpsBExt.ms_guideStep2'),
        t('admOpsBExt.ms_guideStep3'),
      ],
      content_requirements: t('admOpsBExt.ms_defaultContentReq'),
      reward_type: 'CODE',
      reward_value: 0,
      quota: 50,
      min_account_age_days: 0,
      max_resubmissions: 2,
      resubmission_cooldown_seconds: 60,
      review_mode: 'AI_AUTO',
      ai_prompt_guidelines: t('admOpsBExt.ms_defaultAiPrompt'),
      allowed_domains: 'facebook.com,fb.com,fb.watch',
      recurrence_type: 'ONCE',
      start_time: '',
      end_time: '',
      status: 'ACTIVE',
      sort_order: 0,
    });
    setIsMissionModalOpen(true);
  };

  const handleSaveMission = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMission || !editingMission.title?.trim()) {
      showNotification('error', t('admOpsBExt.ms_errTitleRequired'));
      return;
    }

    setIsLoading(true);
    try {
      if (editingMission.id) {
        const res = await missionService.updateMission(editingMission.id, editingMission);
        if (res.success) {
          showNotification('success', t('admOpsBExt.ms_updatedOk'));
          setIsMissionModalOpen(false);
          loadMissions();
        } else {
          showNotification('error', res.message || t('admOpsBExt.ms_errUpdate'));
        }
      } else {
        const res = await missionService.createMission(editingMission);
        if (res.success) {
          showNotification('success', t('admOpsBExt.ms_createdOk'));
          setIsMissionModalOpen(false);
          loadMissions();
        } else {
          showNotification('error', res.message || t('admOpsBExt.ms_errCreate'));
        }
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errSave'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteMission = async (id: string) => {
    if (!(await appConfirm(t('admOpsBExt.ms_confirmDelete'), { tone: 'danger' }))) return;
    setIsLoading(true);
    try {
      const res = await missionService.deleteMission(id, false);
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_deletedOk'));
        loadMissions();
      } else {
        const msgAscii = normalizeAsciiLower(res.message || '');
        if (
          res.code === 'MISSION_HAS_SUBMISSIONS' ||
          msgAscii.includes('ho so nop bai') ||
          msgAscii.includes('submissions')
        ) {
          if (
            await appConfirm(
              t('admOpsBExt.ms_confirmForceDelete', { msg: res.message }),
              { tone: 'danger' }
            )
          ) {
            const forceRes = await missionService.deleteMission(id, true);
            if (forceRes.success) {
              showNotification('success', t('admOpsBExt.ms_forceDeletedOk'));
              loadMissions();
            } else {
              showNotification('error', forceRes.message || t('admOpsBExt.ms_errForceDelete'));
            }
          }
        } else {
          showNotification('error', res.message || t('admOpsBExt.ms_errCannotDelete'));
        }
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errDelete'));
    } finally {
      setIsLoading(false);
    }
  };

  // --- Handlers: Toggle Status (Open / Closed - Show / Hide on storefront) ---
  const handleToggleMissionStatus = async (m: Mission) => {
    const isCurrentlyActive = m.status === 'ACTIVE';
    const newStatus = isCurrentlyActive ? 'CLOSED' : 'ACTIVE';
    const actionLabel = newStatus === 'ACTIVE' ? t('admOpsBExt.ms_actionOpen') : t('admOpsBExt.ms_actionClose');

    setTogglingMissionId(m.id);

    // Optimistic UI update
    setMissions((prev) =>
      prev.map((item) => (item.id === m.id ? { ...item, status: newStatus } : item))
    );

    try {
      const res = await missionService.updateMission(m.id, { ...m, status: newStatus });
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_toggleStatusOk', { action: actionLabel }));
      } else {
        // Revert on failure
        setMissions((prev) =>
          prev.map((item) => (item.id === m.id ? { ...item, status: m.status } : item))
        );
        showNotification('error', res.message || t('admOpsBExt.ms_errUpdateStatus'));
      }
    } catch (err: any) {
      setMissions((prev) =>
        prev.map((item) => (item.id === m.id ? { ...item, status: m.status } : item))
      );
      showNotification('error', err?.message || t('admOpsBExt.ms_errUpdateStatus'));
    } finally {
      setTogglingMissionId(null);
    }
  };

  // --- Handlers: Multi-select & Batch Actions ---
  const filteredMissions = missions.filter((m) => {
    if (missionFilterStatus === 'ACTIVE' && m.status !== 'ACTIVE') return false;
    if (missionFilterStatus === 'CLOSED' && m.status === 'ACTIVE') return false;
    if (missionSearch.trim()) {
      const q = missionSearch.toLowerCase();
      return (
        m.title.toLowerCase().includes(q) ||
        (m.target_channel_name && m.target_channel_name.toLowerCase().includes(q)) ||
        m.task_type.toLowerCase().includes(q)
      );
    }
    return true;
  });

  const isAllMissionsSelected =
    filteredMissions.length > 0 &&
    filteredMissions.every((m) => selectedMissionIds.includes(m.id));
  const isSomeMissionsSelected =
    filteredMissions.some((m) => selectedMissionIds.includes(m.id)) && !isAllMissionsSelected;

  const handleToggleSelectAllMissions = () => {
    if (isAllMissionsSelected) {
      setSelectedMissionIds((prev) => prev.filter((id) => !filteredMissions.some((m) => m.id === id)));
    } else {
      const newIds = new Set([...selectedMissionIds, ...filteredMissions.map((m) => m.id)]);
      setSelectedMissionIds(Array.from(newIds));
    }
  };

  const handleToggleSelectMission = (id: string) => {
    setSelectedMissionIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const handleBatchUpdateStatus = async (status: 'ACTIVE' | 'CLOSED') => {
    if (selectedMissionIds.length === 0) return;
    const actionLabel = status === 'ACTIVE' ? t('admOpsBExt.ms_actionOpen') : t('admOpsBExt.ms_actionClose');
    setIsBatchProcessing(true);

    // Optimistic UI update
    setMissions((prev) =>
      prev.map((m) => (selectedMissionIds.includes(m.id) ? { ...m, status } : m))
    );

    try {
      const res = await missionService.batchUpdateStatus(selectedMissionIds, status);
      if (res.success) {
        showNotification('success', res.message || t('admOpsBExt.ms_batchStatusOk', { action: actionLabel, count: selectedMissionIds.length }));
        setSelectedMissionIds([]);
        loadMissions();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errBatchUpdate'));
        loadMissions();
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errBatchUpdate'));
      loadMissions();
    } finally {
      setIsBatchProcessing(false);
    }
  };

  const handleBatchDeleteMissions = async () => {
    if (selectedMissionIds.length === 0) return;
    if (
      !(await appConfirm(
        t('admOpsBExt.ms_confirmBatchDelete', { count: selectedMissionIds.length }),
        { tone: 'danger' }
      ))
    ) {
      return;
    }

    setIsBatchProcessing(true);
    try {
      const res = await missionService.batchDelete(selectedMissionIds, false);
      if (res.success) {
        showNotification('success', res.message || t('admOpsBExt.ms_batchDeleteOk', { count: selectedMissionIds.length }));
        setSelectedMissionIds([]);
        loadMissions();
      } else {
        if (res.message && res.message.includes('force=true')) {
          if (
            await appConfirm(
              t('admOpsBExt.ms_confirmBatchForceDelete', { msg: res.message }),
              { tone: 'danger' }
            )
          ) {
            const forceRes = await missionService.batchDelete(selectedMissionIds, true);
            if (forceRes.success) {
              showNotification('success', forceRes.message || t('admOpsBExt.ms_batchForceDeleteOk'));
              setSelectedMissionIds([]);
              loadMissions();
            } else {
              showNotification('error', forceRes.message || t('admOpsBExt.ms_errForceDelete'));
            }
          }
        } else {
          showNotification('error', res.message || t('admOpsBExt.ms_errBatchDelete'));
        }
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errBatchDeleteNet'));
    } finally {
      setIsBatchProcessing(false);
    }
  };

  // --- Handlers: Submissions Review ---
  const handleApprove = async (subId: string) => {
    setIsLoading(true);
    try {
      const res = await missionService.reviewSubmission(subId, 'APPROVE');
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_approveOk', { reward: res.rewardDelivered || '' }));
        loadSubmissions();
        loadMissions();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errApprove'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleConfirmReject = async () => {
    if (!rejectingSubId) return;
    setIsLoading(true);
    try {
      const res = await missionService.reviewSubmission(rejectingSubId, 'REJECT', rejectionReason);
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_rejectOk'));
        setRejectingSubId(null);
        setRejectionReason('');
        loadSubmissions();
        loadMissions();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errReject'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleBatchApprove = async () => {
    if (!(await appConfirm(t('admOpsBExt.ms_confirmBatchApprove')))) return;
    setIsLoading(true);
    try {
      const res = await missionService.batchApprove(undefined, filterMissionId);
      if (res.success) {
        showNotification('success', res.message || t('admOpsBExt.ms_batchApproveOk', { count: res.successCount }));
        loadSubmissions();
        loadMissions();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errBatchApprove'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  // --- Handlers: Reward Pool ---
  const handleImportCodes = async () => {
    if (!selectedPoolMissionId) {
      showNotification('error', t('admOpsBExt.ms_errSelectMission'));
      return;
    }
    if (!rawCodesInput.trim()) {
      showNotification('error', t('admOpsBExt.ms_errPasteCodes'));
      return;
    }
    setIsLoading(true);
    try {
      const res = await missionService.importRewardCodes(selectedPoolMissionId, rawCodesInput.trim());
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_importPoolOk', { count: res.count }));
        setRawCodesInput('');
        loadPoolCodes(selectedPoolMissionId);
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errImportPool'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  // --- Handlers: AI Keys ---
  const handleCreateAiKey = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newKeyName.trim()) {
      showNotification('error', t('admOpsBExt.ms_errKeyNameRequired'));
      return;
    }
    setIsLoading(true);
    try {
      const res = await missionService.createAiKey(newKeyName.trim(), newKeyScope);
      if (res.success && res.rawKey) {
        setGeneratedRawKey(res.rawKey);
        setNewKeyName('');
        showNotification('success', t('admOpsBExt.ms_keyCreatedOk'));
        loadAiKeysAndLogs();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errCreateKey'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleToggleAiKey = async (id: string, currentStatus: number) => {
    setIsLoading(true);
    try {
      const res = await missionService.toggleAiKey(id, currentStatus === 0);
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_keyToggledOk'));
        loadAiKeysAndLogs();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errUpdate'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteAiKey = async (id: string) => {
    if (!(await appConfirm(t('admOpsBExt.ms_confirmDeleteKey'), { tone: 'danger' }))) return;
    setIsLoading(true);
    try {
      const res = await missionService.deleteAiKey(id);
      if (res.success) {
        showNotification('success', t('admOpsBExt.ms_keyDeletedOk'));
        loadAiKeysAndLogs();
      } else {
        showNotification('error', res.message || t('admOpsBExt.ms_errDeleteKey'));
      }
    } catch (err: any) {
      showNotification('error', err?.message || t('admOpsBExt.ms_errNetwork'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {!platformWalletEnabled && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <span>{t('pw.adminMissionWarn')}</span>
        </div>
      )}
      {/* Notifications Toast */}
      {notification && (
        <div
          className={`fixed top-4 right-4 z-50 p-4 rounded-2xl shadow-xl flex items-center gap-3 text-sm font-semibold animate-fade-in ${
            notification.type === 'success'
              ? 'bg-emerald-500/90 text-white backdrop-blur border border-emerald-400/40'
              : 'bg-rose-500/90 text-white backdrop-blur border border-rose-400/40'
          }`}
        >
          {notification.type === 'success' ? <CheckCircle2 className="w-5 h-5 shrink-0" /> : <AlertTriangle className="w-5 h-5 shrink-0" />}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Header & Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-border/80 pb-3">
        <div>
          <div className="flex items-center gap-2">
            <span className="p-1.5 rounded-xl bg-primary/20 text-primary-light">
              <Sparkles className="w-4 h-4" />
            </span>
            <h1 className="text-lg sm:text-xl font-bold font-display text-foreground">
              {t('admOpsBExt.ms_pageTitle')}
            </h1>
          </div>
          <p className="text-[11px] text-muted-foreground mt-0.5">
            {t('admOpsBExt.ms_pageDesc')}
          </p>
        </div>

        {/* Tab Navigation */}
        <div className="flex items-center gap-1 bg-muted/60 p-1 rounded-xl border border-border/80 overflow-x-auto scrollbar-none">
          <button
            onClick={() => setActiveTab('missions')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'missions' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsBExt.ms_tabMissions', { count: missions.length })}
          </button>

          <button
            onClick={() => setActiveTab('submissions')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'submissions' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsBExt.ms_tabSubmissions')}
          </button>

          <button
            onClick={() => setActiveTab('pools')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'pools' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsBExt.ms_tabPools')}
          </button>

          <button
            onClick={() => setActiveTab('ai_keys')}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
              activeTab === 'ai_keys' ? 'bg-primary text-white shadow-sm' : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            {t('admOpsBExt.ms_tabAiKeys')}
          </button>
        </div>
      </div>

      {/* ========================================================= */}
      {/* TAB 1: MISSIONS LIST (CRUD & BATCH ACTIONS)              */}
      {/* ========================================================= */}
      {activeTab === 'missions' && (
        <div className="space-y-3">
          {/* Top Control Bar: Filters, Search, Actions */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs text-muted-foreground">
                {t('admOpsBExt.ms_totalLabel')} <strong className="text-foreground">{formatNumber(missions.length)}</strong>
              </span>
              <span className="text-border">|</span>
              <div className="flex items-center gap-1 bg-muted/50 p-0.5 rounded-lg border border-border/60 text-[11px]">
                <button
                  onClick={() => setMissionFilterStatus('ALL')}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors cursor-pointer ${
                    missionFilterStatus === 'ALL' ? 'bg-background text-foreground shadow-xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t('admOpsBExt.ms_filterAll', { count: missions.length })}
                </button>
                <button
                  onClick={() => setMissionFilterStatus('ACTIVE')}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
                    missionFilterStatus === 'ACTIVE' ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 shadow-xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                  {t('admOpsBExt.ms_filterActive', { count: missions.filter((m) => m.status === 'ACTIVE').length })}
                </button>
                <button
                  onClick={() => setMissionFilterStatus('CLOSED')}
                  className={`px-2 py-0.5 rounded-md font-semibold transition-colors flex items-center gap-1 cursor-pointer ${
                    missionFilterStatus === 'CLOSED' ? 'bg-slate-200 text-slate-800 dark:bg-slate-700/50 dark:text-slate-300 shadow-xs' : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-slate-500" />
                  {t('admOpsBExt.ms_filterClosed', { count: missions.filter((m) => m.status !== 'ACTIVE').length })}
                </button>
              </div>

              {/* Quick Search */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground pointer-events-none" />
                <input
                  type="text"
                  placeholder={t('admOpsBExt.ms_searchPlaceholder')}
                  value={missionSearch}
                  onChange={(e) => setMissionSearch(e.target.value)}
                  className="pl-8 pr-2.5 py-1 text-xs bg-muted/40 border border-border/80 rounded-lg text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary w-36 sm:w-44"
                />
              </div>
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={loadMissions}
                disabled={isLoading}
                className="p-1.5 rounded-lg border border-border/80 bg-card hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                title={t('admOpsBExt.ms_reloadTitle')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>

              <button
                onClick={handleOpenCreateMission}
                className="cg-btn cg-btn--primary flex items-center gap-1.5 text-xs font-bold px-3 py-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>{t('admOpsBExt.ms_btnCreate')}</span>
              </button>
            </div>
          </div>

          {/* Batch Actions Bar (Shown when 1 or more items selected) */}
          {selectedMissionIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 p-2 px-3.5 bg-primary/10 border border-primary/30 rounded-xl animate-fade-in text-xs font-semibold">
              <div className="flex items-center gap-2">
                <span className="w-2 h-2 rounded-full bg-primary animate-pulse" />
                <span>
                  {t('admOpsBExt.ms_selectedPrefix')} <strong className="text-primary font-bold">{selectedMissionIds.length}</strong> {t('admOpsBExt.ms_selectedSuffix', { total: filteredMissions.length })}
                </span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  onClick={() => handleBatchUpdateStatus('ACTIVE')}
                  disabled={isBatchProcessing}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-bold flex items-center gap-1 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                  title={t('admOpsBExt.ms_batchOpenTitle')}
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.ms_batchOpenBtn')}</span>
                </button>
                <button
                  onClick={() => handleBatchUpdateStatus('CLOSED')}
                  disabled={isBatchProcessing}
                  className="px-2.5 py-1 rounded-lg bg-slate-700 hover:bg-slate-600 text-slate-100 font-bold flex items-center gap-1 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                  title={t('admOpsBExt.ms_batchCloseTitle')}
                >
                  <EyeOff className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.ms_batchCloseBtn')}</span>
                </button>
                <button
                  onClick={handleBatchDeleteMissions}
                  disabled={isBatchProcessing}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 text-white font-bold flex items-center gap-1 transition-colors shadow-xs disabled:opacity-50 cursor-pointer"
                  title={t('admOpsBExt.ms_batchDeleteTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.ms_batchDeleteBtn', { count: selectedMissionIds.length })}</span>
                </button>
                <button
                  onClick={() => setSelectedMissionIds([])}
                  disabled={isBatchProcessing}
                  className="px-2 py-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground text-xs cursor-pointer"
                >
                  {t('admOpsBExt.ms_deselectBtn')}
                </button>
              </div>
            </div>
          )}

          {/* Single-Viewport Compact Missions Table */}
          <div className="overflow-hidden rounded-2xl border border-border/80 bg-card shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs table-fixed">
                <thead className="bg-muted/50 border-b border-border/80 text-muted-foreground font-semibold">
                  <tr>
                    <th className="w-[4%] text-center py-2.5 px-2">
                      <input
                        type="checkbox"
                        checked={isAllMissionsSelected}
                        ref={(input) => {
                          if (input) input.indeterminate = isSomeMissionsSelected;
                        }}
                        onChange={handleToggleSelectAllMissions}
                        className="w-4 h-4 rounded border-border/80 text-primary focus:ring-primary/40 cursor-pointer accent-primary"
                        title={t('admOpsBExt.ms_selectAllTitle')}
                      />
                    </th>
                    <th className="w-[34%] py-2.5 px-3">{t('admOpsBExt.ms_colMissionChannel')}</th>
                    <th className="w-[14%] py-2.5 px-3">{t('admOpsBExt.ms_colReward')}</th>
                    <th className="w-[20%] py-2.5 px-3">{t('admOpsBExt.ms_colProgressQuota')}</th>
                    <th className="w-[18%] py-2.5 px-3 text-center">{t('admOpsBExt.ms_colToggleWeb')}</th>
                    <th className="w-[10%] py-2.5 pr-3 pl-1 text-right">{t('admOpsBExt.ms_colActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredMissions.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground">
                        {missions.length === 0
                          ? t('admOpsBExt.ms_emptyMissions')
                          : t('admOpsBExt.ms_emptyFilteredMissions')}
                      </td>
                    </tr>
                  ) : (
                    filteredMissions.map((m) => {
                      const stats = m.stats;
                      const viewsCount = stats?.views ?? m.views ?? 0;
                      const participantsCount = stats?.participants_count ?? m.participants_count ?? 0;
                      const totalSubmissions = stats?.submissions_count ?? stats?.total_submissions ?? 0;
                      const approvedSubmissions = stats?.approved_count ?? stats?.approved_submissions ?? 0;
                      const rejectedSubmissions = stats?.rejected_count ?? stats?.rejected_submissions ?? 0;
                      const rewardsDelivered = m.completed_count || 0;
                      const remainingQuota = stats?.quota_remaining ?? Math.max(0, (m.quota || 0) - rewardsDelivered);
                      const isSelected = selectedMissionIds.includes(m.id);
                      const isToggling = togglingMissionId === m.id;

                      return (
                        <tr
                          key={m.id}
                          className={`hover:bg-muted/20 transition-colors ${
                            isSelected ? 'bg-primary/5' : ''
                          }`}
                        >
                          {/* 1. Checkbox */}
                          <td className="w-[4%] text-center py-2.5 px-2">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => handleToggleSelectMission(m.id)}
                              className="w-4 h-4 rounded border-border/80 text-primary focus:ring-primary/40 cursor-pointer accent-primary"
                            />
                          </td>

                          {/* 2. Mission & Target Channel */}
                          <td className="w-[34%] py-2.5 px-3 overflow-hidden">
                            <div className="space-y-1">
                              <span
                                className="font-bold text-foreground text-xs sm:text-sm block truncate"
                                title={m.title}
                              >
                                {m.title}
                              </span>
                              <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground flex-wrap">
                                <span className="px-1.5 py-0.5 rounded bg-muted/80 text-[9px] uppercase font-mono tracking-tight text-slate-700 dark:text-slate-300">
                                  {m.task_type}
                                </span>
                                {m.target_channel_url && (
                                  <a
                                    href={m.target_channel_url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-primary hover:underline inline-flex items-center gap-1 max-w-[160px] truncate font-medium"
                                    title={m.target_channel_url}
                                  >
                                    <span className="truncate">{m.target_channel_name || t('admOpsBExt.ms_targetChannelDefault')}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </a>
                                )}
                                <span className="text-slate-600 dark:text-slate-400 font-medium">
                                  {m.review_mode === 'AI_AUTO'
                                    ? t('admOpsBExt.ms_modeAiAuto')
                                    : m.review_mode === 'AI_ASSISTED'
                                    ? t('admOpsBExt.ms_modeAiAssisted')
                                    : t('admOpsBExt.ms_modeManual')}
                                </span>
                              </div>
                            </div>
                          </td>

                          {/* 3. Rewards */}
                          <td className="w-[14%] py-2.5 px-3 whitespace-nowrap overflow-hidden">
                            {m.reward_type === 'CODE' ? (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-400 font-semibold text-[10px]">
                                  <Gift className="w-3 h-3 shrink-0" />
                                  {t('admOpsBExt.ms_rewardCodeBadge')}
                                </span>
                                <span className="text-[10px] text-muted-foreground block mt-0.5 font-mono">
                                  {t('admOpsBExt.ms_poolStock')} <strong className="text-amber-700 dark:text-amber-300 font-bold">{m.available_codes_count ?? stats?.available_codes ?? 0}</strong> {t('admOpsBExt.ms_codesUnit')}
                                </span>
                              </div>
                            ) : (
                              <div>
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 font-semibold text-[10px]">
                                  <Wallet className="w-3 h-3 shrink-0" />
                                  +{formatCurrency(Number(m.reward_value) || 0)}
                                </span>
                                <span className="text-[10px] text-muted-foreground block mt-0.5">{t('admOpsBExt.ms_walletBalanceLabel')}</span>
                              </div>
                            )}
                          </td>

                          {/* 4. Progress & Quota */}
                          <td className="w-[20%] py-2.5 px-3 overflow-hidden">
                            <div className="space-y-1 text-[11px]">
                              <div className="flex items-center gap-1.5 text-[10px] text-slate-700 dark:text-slate-300 font-medium flex-wrap">
                                <span className="inline-flex items-center gap-0.5" title={t('admOpsBExt.ms_statViewsTitle')}>
                                  <Eye className="w-3 h-3 text-cyan-600 dark:text-cyan-400" />
                                  <strong>{viewsCount}</strong>
                                </span>
                                <span>•</span>
                                <span className="inline-flex items-center gap-0.5" title={t('admOpsBExt.ms_statParticipantsTitle')}>
                                  <Users className="w-3 h-3 text-indigo-600 dark:text-indigo-400" />
                                  <strong>{participantsCount}</strong>
                                </span>
                                <span>•</span>
                                <span className="inline-flex items-center gap-0.5" title={t('admOpsBExt.ms_statSubmissionsTitle')}>
                                  <FileText className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                                  <strong>{totalSubmissions}</strong>
                                </span>
                                <span>•</span>
                                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-semibold" title={t('admOpsBExt.ms_statApprovedTitle')}><Check className="w-3 h-3" aria-hidden="true" />{approvedSubmissions}</span>
                                <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 font-semibold" title={t('admOpsBExt.ms_statRejectedTitle')}><X className="w-3 h-3" aria-hidden="true" />{rejectedSubmissions}</span>
                              </div>

                              <div className="flex items-center justify-between text-[10px] font-mono">
                                <span className="text-muted-foreground">Quota: {rewardsDelivered}/{m.quota}</span>
                                <span className="text-primary font-bold">{t('admOpsBExt.ms_quotaRemaining', { count: remainingQuota })}</span>
                              </div>
                              <div className="w-full h-1.5 rounded-full bg-muted/60 overflow-hidden">
                                <div
                                  className="h-full bg-primary transition-all duration-300"
                                  style={{
                                    width: `${Math.min(100, Math.round((rewardsDelivered / (m.quota || 1)) * 100))}%`,
                                  }}
                                />
                              </div>
                            </div>
                          </td>

                          {/* 5. Status: Closed / Open (Storefront visibility) Toggle */}
                          <td className="w-[18%] py-2.5 px-3 text-center whitespace-nowrap">
                            <div className="flex flex-col items-center justify-center">
                              <button
                                onClick={() => handleToggleMissionStatus(m)}
                                disabled={isToggling}
                                className={`group inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-[11px] font-bold transition-all shadow-xs active:scale-95 cursor-pointer disabled:opacity-50 ${
                                  m.status === 'ACTIVE'
                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/40 hover:bg-emerald-500/30'
                                    : 'bg-slate-200 text-slate-700 border border-slate-300 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-400 dark:border-slate-700 dark:hover:bg-slate-700 dark:hover:text-slate-200'
                                }`}
                                title={
                                  m.status === 'ACTIVE'
                                    ? t('admOpsBExt.ms_toggleCloseTitle')
                                    : t('admOpsBExt.ms_toggleOpenTitle')
                                }
                              >
                                {isToggling ? (
                                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                ) : m.status === 'ACTIVE' ? (
                                  <>
                                    <span className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                                    <Eye className="w-3.5 h-3.5" />
                                    <span>{t('admOpsBExt.ms_statusOpen')}</span>
                                  </>
                                ) : (
                                  <>
                                    <span className="w-2 h-2 rounded-full bg-slate-500" />
                                    <EyeOff className="w-3.5 h-3.5" />
                                    <span>{t('admOpsBExt.ms_statusClosed')}</span>
                                  </>
                                )}
                              </button>
                              <span className="text-[10px] text-muted-foreground mt-0.5">
                                {m.status === 'ACTIVE' ? t('admOpsBExt.ms_visibleOnWeb') : t('admOpsBExt.ms_hiddenFromWeb')}
                              </span>
                            </div>
                          </td>

                          {/* 6. Actions */}
                          <td className="w-[10%] py-2.5 pr-3 pl-1 text-right whitespace-nowrap">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => {
                                  setEditingMission(m);
                                  setIsMissionModalOpen(true);
                                }}
                                className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                                title={t('admOpsBExt.ms_editMissionTitle')}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleDeleteMission(m.id)}
                                className="p-1.5 rounded-lg hover:bg-rose-500/20 text-muted-foreground hover:text-rose-600 dark:hover:text-rose-400 transition-colors cursor-pointer"
                                title={t('admOpsBExt.ms_deleteMissionTitle')}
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
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 2: SUBMISSIONS REVIEW QUEUE                           */}
      {/* ========================================================= */}
      {activeTab === 'submissions' && (
        <div className="space-y-4">
          {/* Filters & Actions */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap">
              <select
                value={filterMissionId}
                onChange={(e) => setFilterMissionId(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-card border border-border/80 text-xs text-foreground focus:outline-none"
              >
                <option value="all">{t('admOpsBExt.ms_optAllMissions')}</option>
                {missions.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.title}
                  </option>
                ))}
              </select>

              <select
                value={filterStatus}
                onChange={(e) => setFilterStatus(e.target.value)}
                className="px-3 py-1.5 rounded-xl bg-card border border-border/80 text-xs text-foreground focus:outline-none"
              >
                <option value="all">{t('admOpsBExt.ms_optAllStatuses')}</option>
                <option value="PENDING">{t('admOpsBExt.ms_optPending')}</option>
                <option value="NEEDS_HUMAN">{t('admOpsBExt.ms_optNeedsHuman')}</option>
                <option value="APPROVED">{t('admOpsBExt.ms_optApproved')}</option>
                <option value="REJECTED">{t('admOpsBExt.ms_optRejected')}</option>
              </select>

              <button
                onClick={loadSubmissions}
                className="p-2 rounded-xl bg-card border border-border/80 hover:bg-muted text-muted-foreground hover:text-foreground"
                title={t('admOpsBExt.ms_refreshTitle')}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
              </button>
            </div>

            <button
              onClick={handleBatchApprove}
              className="cg-btn cg-btn--small bg-primary hover:bg-primary-hover text-white flex items-center gap-1.5 self-start sm:self-auto"
            >
              <Zap className="w-3.5 h-3.5" />
              <span>{t('admOpsBExt.ms_btnBatchApprove')}</span>
            </button>
          </div>

          {/* Submissions Table */}
          <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground font-semibold">
                <tr>
                  <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colSubmitterTime')}</th>
                  <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colMission')}</th>
                  <th className="w-[22%] p-3.5">{t('admOpsBExt.ms_colProofLink')}</th>
                  <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colAiRec')}</th>
                  <th className="w-[14%] p-3.5">{t('admOpsBExt.ms_colStatusReward')}</th>
                  <th className="w-[10%] p-3.5 text-right">{t('admOpsBExt.ms_colActionShort')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {submissions.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="p-8 text-center text-muted-foreground">
                      {t('admOpsBExt.ms_emptySubmissions')}
                    </td>
                  </tr>
                ) : (
                  submissions.map((sub) => (
                    <tr key={sub.id} className="hover:bg-muted/20 transition-colors">
                      <td className="p-3.5 overflow-hidden">
                        <strong className="text-foreground block truncate" title={sub.user_name || t('admOpsBExt.ms_memberFallback')}>{sub.user_name || t('admOpsBExt.ms_memberFallback')}</strong>
                        <span className="text-[11px] text-muted-foreground block truncate" title={sub.user_email}>{sub.user_email}</span>
                        <span className="text-[10px] text-slate-600 dark:text-slate-500 font-mono block truncate">
                          {new Date(sub.created_at).toLocaleString(localeTag)}
                        </span>
                      </td>

                      <td className="p-3.5 overflow-hidden">
                        <span className="font-semibold text-foreground block truncate" title={sub.mission_title || sub.mission_id}>
                          {sub.mission_title || sub.mission_id}
                        </span>
                        <span className="text-[10px] text-muted-foreground block truncate">
                          {t('admOpsBExt.ms_resubmitCount', { count: sub.resubmission_count })}
                        </span>
                      </td>

                      <td className="p-3.5 overflow-hidden">
                        <a
                          href={sub.proof_link}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-primary hover:underline font-mono inline-flex items-center gap-1 max-w-full"
                          title={sub.proof_link}
                        >
                          <span className="truncate">{sub.proof_link}</span>
                          <ExternalLink className="w-3 h-3 shrink-0" />
                        </a>
                        {sub.proof_note && (
                          <span className="text-[11px] text-muted-foreground block mt-0.5 truncate" title={sub.proof_note}>
                            {t('admOpsBExt.ms_notePrefix', { note: sub.proof_note })}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 overflow-hidden">
                        {sub.ai_recommendation ? (
                          <div className="space-y-1">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold inline-block ${
                                sub.ai_recommendation === 'APPROVE'
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30'
                                  : sub.ai_recommendation === 'REJECT'
                                  ? 'bg-rose-500/20 text-rose-700 dark:text-rose-400 border border-rose-500/30'
                                  : 'bg-amber-500/20 text-amber-700 dark:text-amber-400 border border-amber-500/30'
                              }`}
                            >
                              {sub.ai_recommendation === 'APPROVE'
                                ? t('admOpsBExt.ms_aiRecApprove')
                                : sub.ai_recommendation === 'REJECT'
                                ? t('admOpsBExt.ms_aiRecReject')
                                : t('admOpsBExt.ms_aiRecHuman')}
                            </span>
                            {sub.ai_reason && (
                              <p className="text-[11px] text-slate-700 dark:text-slate-300 line-clamp-2 leading-tight" title={sub.ai_reason}>
                                {sub.ai_reason}
                              </p>
                            )}
                          </div>
                        ) : (
                          <span className="text-muted-foreground text-[11px]">{t('admOpsBExt.ms_notScanned')}</span>
                        )}
                      </td>

                      <td className="p-3.5 overflow-hidden">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold block w-fit ${
                            sub.status === 'APPROVED'
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                              : sub.status === 'REJECTED'
                              ? 'bg-rose-500/20 text-rose-400'
                              : 'bg-amber-500/20 text-amber-400'
                          }`}
                        >
                          {sub.status === 'APPROVED'
                            ? t('admOpsBExt.ms_subApproved')
                            : sub.status === 'REJECTED'
                            ? t('admOpsBExt.ms_subRejected')
                            : t('admOpsBExt.ms_subPending')}
                        </span>
                        {sub.reward_delivered && (
                          <span className="text-[11px] text-emerald-400 font-mono font-bold block mt-1">
                            {sub.reward_delivered}
                          </span>
                        )}
                      </td>

                      <td className="p-3.5 text-right whitespace-nowrap space-x-1">
                        {sub.status === 'PENDING' ? (
                          <>
                            <button
                              onClick={() => handleApprove(sub.id)}
                              className="px-2.5 py-1 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-400 font-bold text-xs transition-colors"
                            >
                              {t('admOpsBExt.ms_btnApprove')}
                            </button>
                            <button
                              onClick={() => {
                                setRejectingSubId(sub.id);
                                setRejectionReason(t('admOpsBExt.ms_defaultRejectReason'));
                              }}
                              className="px-2.5 py-1 rounded-lg bg-rose-500/20 hover:bg-rose-500/30 text-rose-400 font-bold text-xs transition-colors"
                            >
                              {t('admOpsBExt.ms_btnReject')}
                            </button>
                          </>
                        ) : (
                          <span className="text-[11px] text-muted-foreground">
                            {sub.reviewed_by ? t('admOpsBExt.ms_reviewedBy', { actor: sub.reviewed_by }) : t('admOpsBExt.ms_processed')}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 3: REWARD CODE POOLS                                  */}
      {/* ========================================================= */}
      {activeTab === 'pools' && (
        <div className="space-y-6">
          {/* Select Mission */}
          <div className="p-4 rounded-2xl bg-card border border-border/80 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <label className="text-xs font-bold text-foreground">{t('admOpsBExt.ms_poolSelectLabel')}</label>
              <select
                value={selectedPoolMissionId}
                onChange={(e) => setSelectedPoolMissionId(e.target.value)}
                className="w-full sm:w-80 px-3 py-2 rounded-xl bg-muted/60 border border-border/80 text-xs text-foreground focus:outline-none"
              >
                {missions
                  .filter((m) => m.reward_type === 'CODE')
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.title}
                    </option>
                  ))}
              </select>
            </div>

            {poolStats && (
              <div className="flex items-center gap-3">
                <div className="text-center px-4 py-2 rounded-xl bg-muted/40 border border-border/60">
                  <span className="text-[10px] text-muted-foreground block">{t('admOpsBExt.ms_poolTotal')}</span>
                  <strong className="text-sm font-mono text-foreground">{poolStats.total}</strong>
                </div>
                <div className="text-center px-4 py-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <span className="text-[10px] text-emerald-400 block">{t('admOpsBExt.ms_poolAvailable')}</span>
                  <strong className="text-sm font-mono text-emerald-400">{poolStats.available}</strong>
                </div>
                <div className="text-center px-4 py-2 rounded-xl bg-muted/40 border border-border/60">
                  <span className="text-[10px] text-muted-foreground block">{t('admOpsBExt.ms_poolClaimed')}</span>
                  <strong className="text-sm font-mono text-foreground">{poolStats.claimed}</strong>
                </div>
              </div>
            )}
          </div>

          {/* Import Codes Form */}
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-3">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <Plus className="w-4 h-4 text-primary" />
              {t('admOpsBExt.ms_poolImportHeading')}
            </h3>
            <textarea
              rows={4}
              placeholder="CODE-AAA-111&#10;CODE-BBB-222&#10;CODE-CCC-333"
              value={rawCodesInput}
              onChange={(e) => setRawCodesInput(e.target.value)}
              className="w-full p-3 rounded-xl bg-muted/40 border border-border/80 text-xs font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/40"
            />
            <button
              onClick={handleImportCodes}
              disabled={isLoading || !rawCodesInput.trim()}
              className="cg-btn cg-btn--primary text-xs font-bold"
            >
              {t('admOpsBExt.ms_poolImportBtn')}
            </button>
          </div>

          {/* List of Codes in Pool */}
          <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground font-semibold">
                <tr>
                  <th className="w-[38%] p-3.5">{t('admOpsBExt.ms_colCode')}</th>
                  <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colStatus')}</th>
                  <th className="w-[30%] p-3.5">{t('admOpsBExt.ms_colClaimedBy')}</th>
                  <th className="w-[14%] p-3.5 text-right">{t('admOpsBExt.ms_colActionShort')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {poolCodes.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-6 text-center text-muted-foreground">
                      {t('admOpsBExt.ms_emptyPool')}
                    </td>
                  </tr>
                ) : (
                  poolCodes.map((c) => (
                    <tr key={c.id} className="hover:bg-muted/20">
                      <td className="p-3.5 font-mono font-bold text-foreground select-all truncate" title={c.code_content}>
                        {c.code_content}
                      </td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            c.status === 'AVAILABLE'
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                              : 'bg-muted text-muted-foreground'
                          }`}
                        >
                          {c.status === 'AVAILABLE' ? t('admOpsBExt.ms_poolAvailable') : t('admOpsBExt.ms_poolClaimed')}
                        </span>
                      </td>
                      <td className="p-3.5 text-muted-foreground overflow-hidden">
                        {c.claimed_by_user_id ? (
                          <div>
                            <span className="text-foreground block truncate" title={c.claimed_by_user_id}>{c.claimed_by_user_id}</span>
                            <span className="text-[10px] block truncate">{c.claimed_at}</span>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="p-3.5 text-right">
                        {c.status === 'AVAILABLE' && (
                          <button
                            type="button"
                            onClick={async () => {
                              if (await appConfirm(t('admOpsBExt.ms_confirmDeletePoolCode'), { tone: 'danger' })) {
                                await missionService.deleteRewardCode(c.id);
                                loadPoolCodes(selectedPoolMissionId);
                              }
                            }}
                            className="text-rose-600 dark:text-rose-400 hover:underline text-[11px] cursor-pointer"
                          >
                            {t('admOpsBExt.ms_btnDelete')}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* TAB 4: AI KEYS & AUDIT LOGS                               */}
      {/* ========================================================= */}
      {activeTab === 'ai_keys' && (
        <div className="space-y-6">
          {/* Generated Raw Key Popup Alert */}
          {generatedRawKey && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 space-y-2 animate-fade-in">
              <div className="flex items-center gap-2 font-bold text-sm">
                <Key className="w-4 h-4" />
                <span>{t('admOpsBExt.ms_keyBannerTitle')}</span>
              </div>
              <p className="text-xs text-amber-700 dark:text-amber-200/80">
                {t('admOpsBExt.ms_keyBannerDesc')}
              </p>
              <div className="flex items-center gap-2 max-w-xl">
                <input
                  type="text"
                  readOnly
                  value={generatedRawKey}
                  className="w-full px-3 py-2 rounded-xl bg-amber-50 dark:bg-black/40 border border-amber-500/40 text-amber-900 dark:text-amber-200 font-mono text-xs select-all focus:outline-none"
                />
                <button
                  onClick={async () => {
                    await navigator.clipboard.writeText(generatedRawKey);
                    setIsCopiedKey(true);
                    setTimeout(() => setIsCopiedKey(false), 2000);
                  }}
                  className="cg-btn cg-btn--small bg-amber-500 text-neutral-950 font-bold shrink-0 flex items-center gap-1"
                >
                  {isCopiedKey ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{isCopiedKey ? t('admOpsBExt.ms_copied') : t('admOpsBExt.ms_copy')}</span>
                </button>
              </div>
            </div>
          )}

          {/* Create AI Key Card */}
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-3">
            <div>
              <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
                <Key className="w-4 h-4 text-primary" />
                <span>{t('admOpsBExt.ms_keyCardTitle')}</span>
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                {t('admOpsBExt.ms_keyCardDesc')}
              </p>
            </div>
            <form onSubmit={handleCreateAiKey} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2 max-w-2xl">
              <input
                type="text"
                placeholder={t('admOpsBExt.ms_keyNamePlaceholder')}
                value={newKeyName}
                onChange={(e) => setNewKeyName(e.target.value)}
                className="flex-1 px-3.5 py-2 rounded-xl bg-muted/40 border border-border/80 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none"
              />
              <select
                value={newKeyScope}
                onChange={(e) => setNewKeyScope(e.target.value as 'FULL' | 'REVIEW_ONLY')}
                className="px-3 py-2 rounded-xl bg-muted/60 border border-border/80 text-xs font-semibold text-foreground focus:outline-none cursor-pointer"
              >
                <option value="FULL">{t('admOpsBExt.ms_scopeFullOpt')}</option>
                <option value="REVIEW_ONLY">{t('admOpsBExt.ms_scopeReviewOpt')}</option>
              </select>
              <button
                type="submit"
                disabled={isLoading || !newKeyName.trim()}
                className="cg-btn cg-btn--primary text-xs font-bold shrink-0 cursor-pointer"
              >
                {t('admOpsBExt.ms_btnCreateKey')}
              </button>
            </form>
          </div>

          {/* AI Keys List */}
          <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card">
            <table className="w-full table-fixed text-left text-xs">
              <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground font-semibold">
                <tr>
                  <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colKeyName')}</th>
                  <th className="w-[16%] p-3.5">{t('admOpsBExt.ms_colKeyPrefix')}</th>
                  <th className="w-[14%] p-3.5">{t('admOpsBExt.ms_colKeyScope')}</th>
                  <th className="w-[12%] p-3.5">{t('admOpsBExt.ms_colStatus')}</th>
                  <th className="w-[16%] p-3.5">{t('admOpsBExt.ms_colKeyLastUsed')}</th>
                  <th className="w-[14%] p-3.5">{t('admOpsBExt.ms_colKeyCreated')}</th>
                  <th className="w-[10%] p-3.5 text-right">{t('admOpsBExt.ms_colActionShort')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {aiKeys.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="p-6 text-center text-muted-foreground">
                      {t('admOpsBExt.ms_emptyKeys')}
                    </td>
                  </tr>
                ) : (
                  aiKeys.map((k) => (
                    <tr key={k.id} className="hover:bg-muted/20">
                      <td className="p-3.5 font-bold text-foreground truncate" title={k.key_name}>{k.key_name}</td>
                      <td className="p-3.5 font-mono text-primary-light truncate" title={k.key_prefix}>{k.key_prefix}</td>
                      <td className="p-3.5">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            k.scope === 'REVIEW_ONLY'
                              ? 'bg-blue-500/20 text-blue-700 dark:text-blue-400 border border-blue-500/30'
                              : 'bg-purple-500/20 text-purple-700 dark:text-purple-300 border border-purple-500/30'
                          }`}
                        >
                          {k.scope === 'REVIEW_ONLY' ? t('admOpsBExt.ms_scopeReviewBadge') : t('admOpsBExt.ms_scopeFullBadge')}
                        </span>
                      </td>
                      <td className="p-3.5">
                        <button
                          type="button"
                          onClick={() => handleToggleAiKey(k.id, k.is_active)}
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold cursor-pointer ${
                            k.is_active === 1
                              ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                              : 'bg-rose-500/20 text-rose-700 dark:text-rose-400'
                          }`}
                        >
                          {k.is_active === 1 ? t('admOpsBExt.ms_keyActive') : t('admOpsBExt.ms_keyDisabled')}
                        </button>
                      </td>
                      <td className="p-3.5 text-muted-foreground truncate">
                        {k.last_used_at ? new Date(k.last_used_at).toLocaleString(localeTag) : t('admOpsBExt.ms_neverUsed')}
                      </td>
                      <td className="p-3.5 text-muted-foreground truncate">
                        {new Date(k.created_at).toLocaleDateString(localeTag)}
                      </td>
                      <td className="p-3.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleDeleteAiKey(k.id)}
                          className="text-rose-600 dark:text-rose-400 hover:underline text-[11px] cursor-pointer"
                        >
                          {t('admOpsBExt.ms_btnDelete')}
                        </button>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* API Reference Card */}
          <div className="p-5 rounded-2xl bg-slate-900/80 border border-purple-500/30 space-y-3 text-slate-200">
            <div className="flex items-center justify-between">
              <h4 className="text-xs font-bold text-purple-300 uppercase tracking-wider flex items-center gap-2">
                <Zap className="w-3.5 h-3.5 text-purple-400" />
                <span>{t('admOpsBExt.ms_apiDocTitle')}</span>
              </h4>
              <span className="text-[10px] px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 font-mono">
                Base URL: /api/missions
              </span>
            </div>
            <p className="text-xs text-slate-300 leading-relaxed">
              {t('admOpsBExt.ms_apiDocDescBefore')} <code className="bg-black/40 px-1.5 py-0.5 rounded text-purple-300 font-mono">X-Api-Key: &lt;API_KEY&gt;</code> {t('admOpsBExt.ms_apiDocOr')} <code className="bg-black/40 px-1.5 py-0.5 rounded text-purple-300 font-mono">Authorization: Bearer &lt;API_KEY&gt;</code>.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
              <div className="p-3 rounded-xl bg-black/40 border border-slate-800 text-[11px] font-mono space-y-1">
                <span className="text-emerald-400 font-bold block">{t('admOpsBExt.ms_apiDocStep1')}</span>
                <p className="text-slate-400">GET /api/missions?status=ALL</p>
                <span className="text-emerald-400 font-bold block pt-1">{t('admOpsBExt.ms_apiDocStep2')}</span>
                <p className="text-slate-400">POST /api/missions &#123; title, quota, reward_type... &#125;</p>
              </div>
              <div className="p-3 rounded-xl bg-black/40 border border-slate-800 text-[11px] font-mono space-y-1">
                <span className="text-purple-400 font-bold block">{t('admOpsBExt.ms_apiDocStep3')}</span>
                <p className="text-slate-400">GET /api/missions/submissions?status=PENDING</p>
                <p className="text-slate-400">POST /api/missions/submissions &#123; action: "APPROVE", submission_id &#125;</p>
                <span className="text-purple-400 font-bold block pt-1">{t('admOpsBExt.ms_apiDocStep4')}</span>
                <p className="text-slate-400">POST /api/missions/pools &#123; mission_id, codes: [...] &#125;</p>
              </div>
            </div>
          </div>

          {/* Audit Logs */}
          <div className="space-y-3 pt-4">
            <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
              <FileText className="w-4 h-4 text-primary" />
              {t('admOpsBExt.ms_auditTitle')}
            </h3>
            <div className="overflow-x-auto rounded-2xl border border-border/80 bg-card max-h-96">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground font-semibold sticky top-0">
                  <tr>
                    <th className="w-[18%] p-3.5">{t('admOpsBExt.ms_colAuditTime')}</th>
                    <th className="w-[20%] p-3.5">{t('admOpsBExt.ms_colMission')}</th>
                    <th className="w-[16%] p-3.5">{t('admOpsBExt.ms_colAuditAction')}</th>
                    <th className="w-[16%] p-3.5">{t('admOpsBExt.ms_colAuditActor')}</th>
                    <th className="w-[30%] p-3.5">{t('admOpsBExt.ms_colAuditDetails')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-6 text-center text-muted-foreground">
                        {t('admOpsBExt.ms_emptyAudit')}
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/20">
                        <td className="p-3.5 truncate text-muted-foreground font-mono text-[11px]" title={new Date(log.created_at).toLocaleString(localeTag)}>
                          {new Date(log.created_at).toLocaleString(localeTag)}
                        </td>
                        <td className="p-3.5 font-semibold text-foreground truncate" title={log.mission_title || log.mission_id}>{log.mission_title || log.mission_id}</td>
                        <td className="p-3.5 truncate">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-foreground">
                            {log.action}
                          </span>
                        </td>
                        <td className="p-3.5 font-mono text-primary-light truncate" title={log.actor}>{log.actor}</td>
                        <td className="p-3.5 text-muted-foreground truncate" title={log.details}>{log.details}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: CREATE / EDIT MISSION                              */}
      {/* ========================================================= */}
      {isMissionModalOpen && editingMission && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div
            className="w-full max-w-2xl bg-card border border-border/80 rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-6 py-4 border-b border-border/80 flex items-center justify-between bg-muted/30">
              <h3 className="font-bold text-base text-foreground">
                {editingMission.id ? t('admOpsBExt.ms_modalEditTitle') : t('admOpsBExt.ms_modalCreateTitle')}
              </h3>
              <button
                onClick={() => setIsMissionModalOpen(false)}
                className="p-1 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground"
                aria-label={t('common.close')}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveMission} className="p-6 overflow-y-auto space-y-4 flex-1 text-xs">
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">
                  {t('admOpsBExt.ms_fieldTitle')} <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('admOpsBExt.ms_fieldTitlePlaceholder')}
                  value={editingMission.title || ''}
                  onChange={(e) => setEditingMission({ ...editingMission, title: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldDesc')}</label>
                <textarea
                  rows={2}
                  placeholder={t('admOpsBExt.ms_fieldDescPlaceholder')}
                  value={editingMission.description || ''}
                  onChange={(e) => setEditingMission({ ...editingMission, description: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldChannelName')}</label>
                  <input
                    type="text"
                    placeholder={t('admOpsBExt.ms_fieldChannelNamePlaceholder')}
                    value={editingMission.target_channel_name || ''}
                    onChange={(e) => setEditingMission({ ...editingMission, target_channel_name: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldChannelUrl')}</label>
                  <input
                    type="url"
                    placeholder="https://facebook.com/groups/..."
                    value={editingMission.target_channel_url || ''}
                    onChange={(e) => setEditingMission({ ...editingMission, target_channel_url: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                  />
                </div>
              </div>

              {/* Reward Type & Value */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-muted/30 border border-border/60">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldRewardType')}</label>
                  <select
                    value={editingMission.reward_type || 'CODE'}
                    onChange={(e) => setEditingMission({ ...editingMission, reward_type: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none font-semibold"
                  >
                    <option value="CODE">{t('admOpsBExt.ms_optRewardCode')}</option>
                    <option value="WALLET_BALANCE" disabled={!platformWalletEnabled}>
                      {t('admOpsBExt.ms_optRewardWallet')}{!platformWalletEnabled ? ` (${t('pw.statusOff')})` : ''}
                    </option>
                  </select>
                  {!platformWalletEnabled && (
                    <p className="mt-1 text-[10px] font-medium text-amber-600 dark:text-amber-300">
                      {t('pw.adminMissionWarn')}
                    </p>
                  )}
                </div>

                {editingMission.reward_type === 'WALLET_BALANCE' ? (
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldRewardVnd')}</label>
                    <input
                      type="number"
                      min={1000}
                      step={1000}
                      value={editingMission.reward_value || 10000}
                      onChange={(e) => setEditingMission({ ...editingMission, reward_value: Number(e.target.value) })}
                      className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none"
                    />
                  </div>
                ) : (
                  <div>
                    <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldCodeMechanism')}</label>
                    <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-300">
                      {t('admOpsBExt.ms_codeMechanismNote')}
                    </div>
                  </div>
                )}
              </div>

              {/* Schedule start & end time */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-muted/30 border border-border/60">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldStartTime')}</label>
                  <input
                    type="datetime-local"
                    value={editingMission.start_time ? editingMission.start_time.substring(0, 16) : ''}
                    onChange={(e) => setEditingMission({ ...editingMission, start_time: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none text-xs"
                  />
                  <span className="text-[11px] text-muted-foreground block pt-1">
                    {t('admOpsBExt.ms_fieldStartHint')}
                  </span>
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldEndTime')}</label>
                  <input
                    type="datetime-local"
                    value={editingMission.end_time ? editingMission.end_time.substring(0, 16) : ''}
                    onChange={(e) => setEditingMission({ ...editingMission, end_time: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none text-xs"
                  />
                  <span className="text-[11px] text-muted-foreground block pt-1">
                    {t('admOpsBExt.ms_fieldEndHint')}
                  </span>
                </div>
              </div>

              {/* Quota & Review Mode */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldQuota')}</label>
                  <input
                    type="number"
                    min={1}
                    value={editingMission.quota || 10}
                    onChange={(e) => setEditingMission({ ...editingMission, quota: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldReviewMode')}</label>
                  <select
                    value={editingMission.review_mode || 'AI_AUTO'}
                    onChange={(e) => setEditingMission({ ...editingMission, review_mode: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none font-semibold"
                  >
                    <option value="AI_AUTO">{t('admOpsBExt.ms_optReviewAiAuto')}</option>
                    <option value="AI_ASSISTED">{t('admOpsBExt.ms_optReviewAiAssisted')}</option>
                    <option value="MANUAL">{t('admOpsBExt.ms_optReviewManual')}</option>
                  </select>
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_colStatus')}</label>
                  <select
                    value={editingMission.status || 'ACTIVE'}
                    onChange={(e) => setEditingMission({ ...editingMission, status: e.target.value as any })}
                    className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none font-semibold"
                  >
                    <option value="ACTIVE">{t('admOpsBExt.ms_optStatusActive')}</option>
                    <option value="CLOSED">{t('admOpsBExt.ms_optStatusClosed')}</option>
                    <option value="PAUSED">{t('admOpsBExt.ms_optStatusPaused')}</option>
                    <option value="ENDED">{t('admOpsBExt.ms_optStatusEnded')}</option>
                    <option value="DRAFT">{t('admOpsBExt.ms_optStatusDraft')}</option>
                  </select>
                </div>
              </div>

              {/* Content Requirements & AI Prompt Guidelines */}
              <div>
                <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldContentReq')}</label>
                <textarea
                  rows={2}
                  placeholder={t('admOpsBExt.ms_fieldContentReqPlaceholder')}
                  value={editingMission.content_requirements || ''}
                  onChange={(e) => setEditingMission({ ...editingMission, content_requirements: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                />
              </div>

              <div>
                <label className="block font-semibold text-muted-foreground mb-1">
                  {t('admOpsBExt.ms_fieldAiGuidelines')}
                </label>
                <textarea
                  rows={2}
                  placeholder={t('admOpsBExt.ms_fieldAiGuidelinesPlaceholder')}
                  value={editingMission.ai_prompt_guidelines || ''}
                  onChange={(e) => setEditingMission({ ...editingMission, ai_prompt_guidelines: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl bg-muted/40 border border-border/80 text-foreground focus:outline-none"
                />
              </div>

              {/* Anti Cheat & Restrictions */}
              <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 p-3.5 rounded-2xl bg-muted/30 border border-border/60">
                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldAllowedDomains')}</label>
                  <input
                    type="text"
                    value={editingMission.allowed_domains || 'facebook.com,fb.com,fb.watch'}
                    onChange={(e) => setEditingMission({ ...editingMission, allowed_domains: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none font-mono"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldMaxResub')}</label>
                  <input
                    type="number"
                    min={0}
                    max={10}
                    value={editingMission.max_resubmissions ?? 2}
                    onChange={(e) => setEditingMission({ ...editingMission, max_resubmissions: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldCooldown')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editingMission.resubmission_cooldown_seconds ?? 60}
                    onChange={(e) => setEditingMission({ ...editingMission, resubmission_cooldown_seconds: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block font-semibold text-muted-foreground mb-1">{t('admOpsBExt.ms_fieldAccountAge')}</label>
                  <input
                    type="number"
                    min={0}
                    value={editingMission.min_account_age_days ?? 0}
                    onChange={(e) => setEditingMission({ ...editingMission, min_account_age_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl bg-card border border-border/80 text-foreground focus:outline-none"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setIsMissionModalOpen(false)}
                  className="px-4 py-2 rounded-xl bg-muted text-foreground hover:bg-muted/80 font-bold"
                >
                  {t('admOpsBExt.ms_btnCancel')}
                </button>
                <button
                  type="submit"
                  disabled={isLoading}
                  className="cg-btn cg-btn--primary font-bold"
                >
                  {editingMission.id ? t('admOpsBExt.ms_btnSaveChanges') : t('admOpsBExt.ms_btnCreateSubmit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL: REJECT SUBMISSION                                  */}
      {/* ========================================================= */}
      {rejectingSubId && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div
            className="w-full max-w-md bg-card border border-border/80 rounded-3xl p-6 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-bold text-base text-foreground flex items-center gap-2">
              <XCircle className="w-5 h-5 text-rose-400" />
              {t('admOpsBExt.ms_rejectModalTitle')}
            </h3>

            <p className="text-xs text-muted-foreground leading-relaxed">
              {t('admOpsBExt.ms_rejectModalDesc')}
            </p>

            <div className="space-y-1.5">
              {[
                t('admOpsBExt.ms_quickReject1'),
                t('admOpsBExt.ms_quickReject2'),
                t('admOpsBExt.ms_quickReject3'),
                t('admOpsBExt.ms_quickReject4'),
              ].map((quickReason, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setRejectionReason(quickReason)}
                  className="w-full text-left p-2 rounded-lg bg-muted/40 hover:bg-muted text-[11px] text-foreground border border-border/60 transition-colors"
                >
                  {quickReason}
                </button>
              ))}
            </div>

            <textarea
              rows={3}
              value={rejectionReason}
              onChange={(e) => setRejectionReason(e.target.value)}
              placeholder={t('admOpsBExt.ms_rejectReasonPlaceholder')}
              className="w-full p-3 rounded-xl bg-muted/40 border border-border/80 text-xs text-foreground focus:outline-none"
            />

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setRejectingSubId(null)}
                className="px-4 py-2 rounded-xl bg-muted text-foreground font-bold text-xs"
              >
                {t('admOpsBExt.ms_btnCancel')}
              </button>
              <button
                type="button"
                onClick={handleConfirmReject}
                className="px-4 py-2 rounded-xl bg-rose-500 hover:bg-rose-600 text-white font-bold text-xs shadow-sm"
              >
                {t('admOpsBExt.ms_btnConfirmReject')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
