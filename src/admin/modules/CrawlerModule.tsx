import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import { appConfirm, appPrompt } from '../../utils/appDialog';
import {
  CheckCircle2,
  XCircle,
  Clock,
  Sparkles,
  RefreshCw,
  Search,
  Filter,
  Check,
  X,
  ExternalLink,
  Plus,
  Trash2,
  RotateCcw,
  Edit,
  ShieldCheck,
  AlertTriangle,
  FileText,
  Copy,
  Globe,
  MessageSquare,
  Sliders,
  CheckCheck,
  ChevronRight,
  ChevronLeft,
  HelpCircle,
  Zap,
  Smartphone,
  CheckSquare,
  Square,
  Star,
  Code,
  Terminal,
  LayoutList,
  LayoutGrid,
  Calendar,
} from 'lucide-react';
import { adminDataService } from '../services/adminDataService';
import { GameAdminRecord, PendingCrawlerGame, CrawlerAutoPublishConfig, CrawlerApiConfig, CrawlerApiLogEntry } from '../types/adminTypes';
import { smartVietnameseMatch } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import defaultSources from '../../data/crawler_sources.json';
import canonicalBackup from '../../data/canonical_backup_state.json';
import type { CrawlerSource } from '../../types/game';
import {
  type PendingCrawlerCode,
  type CrawlerLog,
  JUNK_WORDS_SET,
  isJunkCrawlerCode,
  getCrawlerSourceInfo,
  cleanGameTitle,
  formatReleaseDateDisplay,
  buildCrawlerApiSnippet,
} from './crawler/crawlerHelpers';
import { CrawlerHeaderAndSnapshots } from './crawler/CrawlerHeaderAndSnapshots';
import { CrawlerSecondaryTabs } from './crawler/CrawlerSecondaryTabs';
import { CrawlerApiConsoleSection } from './crawler/CrawlerApiConsoleSection';
import { CrawlerModals } from './crawler/CrawlerModals';
export { JUNK_WORDS_SET, cleanGameTitle, formatReleaseDateDisplay };

interface CrawlerModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}


export const CrawlerModule: React.FC<CrawlerModuleProps> = ({ onShowToast }) => {
  const { t, language, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [activeTab, setActiveTab] = useState<'pending' | 'games_pending' | 'sources' | 'logs' | 'scoring' | 'api' | 'trash'>('pending');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingCodes, setPendingCodes] = useState<PendingCrawlerCode[]>([]);
  const [pendingGames, setPendingGames] = useState<PendingCrawlerGame[]>([]);
  const [selectedGameIds, setSelectedGameIds] = useState<string[]>([]);
  const [gameSearchInput, setGameSearchInput] = useState('');
  const [gameSearchQuery, setGameSearchQuery] = useState('');
  const [gamePublisherFilter, setGamePublisherFilter] = useState('ALL');
  const [gamePage, setGamePage] = useState(1);
  const [gameViewMode, setGameViewMode] = useState<'list' | 'grid'>('list');
  const [gamePageSize, setGamePageSize] = useState<number>(20);
  const gamesContainerRef = useRef<HTMLDivElement>(null);
  const [isScanningGooglePlay, setIsScanningGooglePlay] = useState(false);
  const [isScanningCodeMoi, setIsScanningCodeMoi] = useState(false);
  const [isAutoPublishing, setIsAutoPublishing] = useState(false);

  // State Thêm Game Chờ Duyệt Thủ Công
  const [isAddPendingGameOpen, setIsAddPendingGameOpen] = useState(false);
  const [newGameName, setNewGameName] = useState('');
  const [newGameDeveloper, setNewGameDeveloper] = useState('');
  const [newGameCategory, setNewGameCategory] = useState('');
  const [newGamePlatform, setNewGamePlatform] = useState('');
  const [newGameIconUrl, setNewGameIconUrl] = useState('');
  const [newGameInstructions, setNewGameInstructions] = useState('');
  const [newGameCodes, setNewGameCodes] = useState('');
  const [isSubmittingGame, setIsSubmittingGame] = useState(false);
  // Trash / History State
  const [deletedRecords, setDeletedRecords] = useState<any[]>([]);
  const [deletedTotal, setDeletedTotal] = useState(0);
  const [tombstonesCount, setTombstonesCount] = useState(0);
  const [deletedTypeFilter, setDeletedTypeFilter] = useState<'ALL' | 'pending_game' | 'game' | 'upcoming_game' | 'news' | 'giveaway' | 'mission'>('ALL');
  const [deletedSearch, setDeletedSearch] = useState('');
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [isRestoringId, setIsRestoringId] = useState<string | null>(null);

  const fetchDeletedHistory = async () => {
    setIsLoadingHistory(true);
    try {
      const typeParam = deletedTypeFilter === 'ALL' ? '' : '&type=' + deletedTypeFilter;
      const res = await fetch('/api/admin/history?limit=100&include_restored=true' + typeParam, {
        headers: getSyncHeaders(),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success) {
          setDeletedRecords(json.records || []);
          setDeletedTotal(json.total || 0);
          setTombstonesCount(json.tombstonesCount || 0);
        }
      }
    } catch (e: any) {
      console.warn('[CrawlerModule] Failed to load deletion history:', e);
    } finally {
      setIsLoadingHistory(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'trash') {
      fetchDeletedHistory();
    }
  }, [activeTab, deletedTypeFilter]);

  const handleRestoreRecord = async (record: any) => {
    if (!(await appConfirm(t('admOpsAExt.cr_confirmRestoreRecord', { name: record.title || record.record_slug || record.record_id })))) {
      return;
    }
    setIsRestoringId(record.id);
    try {
      const res = await fetch('/api/admin/history', {
        method: 'POST',
        headers: {
          ...getSyncHeaders(),
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          action: 'restore',
          id: record.id,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRestoreSuccessTitle'),
          data.message || t('admOpsAExt.cr_toastRestoreSuccessMsg', { name: record.title || record.record_id }),
          'success'
        );
        fetchDeletedHistory();
        loadData();
      } else {
        onShowToast(
          t('admOpsAExt.cr_toastRestoreFailTitle'),
          data.error || data.message || t('admOpsAExt.cr_toastRestoreFailMsg'),
          'error'
        );
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsRestoringId(null);
    }
  };

  const [autoPublishConfig, setAutoPublishConfig] = useState<CrawlerAutoPublishConfig>({
    enabled: true,
    autoPublishWhenHasCodes: true,
    whitelistPublishers: ['VNG', 'Garena', 'SohaGame', 'Funtap', 'Gamota', 'Gosu', 'VTC', 'Dzogame', 'Appota', 'VGP', 'Kplay', 'AceGame', 'VPlay', 'Capcom', 'Habby'],
    minInstalls: 50000,
    minRating: 4.0,
    autoDownloadIcons: true,
    autoAddCrawlerSource: true,
  });

  // State Cổng API & Webhook (Muse Bot)
  const [crawlerApiConfig, setCrawlerApiConfig] = useState<CrawlerApiConfig>({
    enabled: true,
    apiKey: '',
    botName: 'Muse Master Bot',
    autoPublish: true,
  });
  const [showApiKey, setShowApiKey] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [copiedSnippet, setCopiedSnippet] = useState<string | null>(null);
  const [apiSnippetLang, setApiSnippetLang] = useState<'python' | 'curl' | 'nodejs'>('python');

  // Test Console State
  const [testGameInput, setTestGameInput] = useState(() => t('admOpsAExt.cr_testDefaultGame'));
  const [testInstructionsInput, setTestInstructionsInput] = useState(() => t('admOpsAExt.cr_testDefaultInstructions'));
  const [testRedeemUrlInput, setTestRedeemUrlInput] = useState('');
  const [testCodesInput, setTestCodesInput] = useState('MONGTHIENKIEM\nVIP666\nVIP888\nVIP999\nTIEULONGNU\nHUTRUC');
  const [testRewardsInput, setTestRewardsInput] = useState(() => t('admOpsAExt.cr_testDefaultRewards'));
  const [testBotNameInput, setTestBotNameInput] = useState('Muse Crawler Bot');
  const [isExecutingApiTest, setIsExecutingApiTest] = useState(false);
  const [apiTestResponse, setApiTestResponse] = useState<any | null>(null);
  const [apiTestError, setApiTestError] = useState<string | null>(null);

  // Ingest Logs State
  const [crawlerApiLogs, setCrawlerApiLogs] = useState<CrawlerApiLogEntry[]>([]);
  const [isLoadingApiLogs, setIsLoadingApiLogs] = useState(false);
  const [sources, setSources] = useState<CrawlerSource[]>([]);
  const [logs, setLogs] = useState<CrawlerLog[]>([]);
  const [games, setGames] = useState<GameAdminRecord[]>([]);

  // Trạng Thái Đồng Bộ & Snapshot Resiliency
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [syncStatus, setSyncStatus] = useState<{
    status: 'HEALTHY' | 'MISMATCH' | 'OFFLINE';
    alert: boolean;
    d1Counts: { games: number; pendingGames: number; pendingCodes: number; upcomingGames: number };
    authoritativeBaseline: { games: number; pendingGames: number; pendingCodes: number; upcomingGames: number };
    timestamp: string;
  } | null>(null);
  const [isCheckingSync, setIsCheckingSync] = useState(false);
  const [snapshots, setSnapshots] = useState<Array<{
    id: string;
    timestamp: string;
    note?: string;
    gamesCount?: number;
    pendingGamesCount?: number;
    pendingCodesCount?: number;
    upcomingGamesCount?: number;
  }>>([]);
  const [isShowSnapshotsModal, setIsShowSnapshotsModal] = useState(false);
  useModalEscape(isShowSnapshotsModal, () => setIsShowSnapshotsModal(false));
  const [isCreatingSnapshot, setIsCreatingSnapshot] = useState(false);
  const [isRestoringSnapshot, setIsRestoringSnapshot] = useState(false);

  // Giám Sát Hạn Mức Đọc D1 (Cloudflare Free Tier 5M rows/ngày)
  const [d1QuotaInfo, setD1QuotaInfo] = useState<{
    dailyLimit: number;
    readsToday: number;
    percentUsed: number;
    status: 'HEALTHY' | 'WARNING_70' | 'CRITICAL_90';
    alert70: boolean;
    alert90: boolean;
    resetsAt: string;
  }>({
    dailyLimit: 5000000,
    readsToday: 380000,
    percentUsed: 7.6,
    status: 'HEALTHY',
    alert70: false,
    alert90: false,
    resetsAt: '07:00:00 VN (00:00 UTC)',
  });

  // Search & Filters (Pending Codes)
  const [searchQuery, setSearchQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<'ALL' | 'TIER_2' | 'TIER_3' | 'TIER_4'>('ALL');
  const [pendingSourceFilter, setPendingSourceFilter] = useState<string>('ALL');
  const [isProcessingSourceAction, setIsProcessingSourceAction] = useState(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingPerPage, setPendingPerPage] = useState(20);

  // Source Search, Filter & Pagination (Scale up to 1,000+ sources)
  const [sourceSearch, setSourceSearch] = useState('');
  const [sourceTypeFilter, setSourceTypeFilter] = useState<'ALL' | 'reputable_web' | 'official_fb' | 'community_discord' | 'official_site'>('ALL');
  const [sourceStatusFilter, setSourceStatusFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');
  const [sourcePage, setSourcePage] = useState(1);
  const sourcesPerPage = 18;

  // Modal States
  const [isAddSourceOpen, setIsAddSourceOpen] = useState(false);
  const [editingCode, setEditingCode] = useState<PendingCrawlerCode | null>(null);
  const [deletingSourceId, setDeletingSourceId] = useState<string | null>(null);

  // Form State for New Source
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceType, setNewSourceType] = useState<'reputable_web' | 'official_fb' | 'community_discord' | 'official_site'>('reputable_web');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceGameSlug, setNewSourceGameSlug] = useState('');
  const [newSourceDesc, setNewSourceDesc] = useState('');

  // Form State for Edit & Approve Code
  const [editCodeValue, setEditCodeValue] = useState('');
  const [editGameSlug, setEditGameSlug] = useState('');
  const [editRewards, setEditRewards] = useState('');
  const [editExpiresAt, setEditExpiresAt] = useState('');

  // Quick Fanpage Post Ingest States
  const [isQuickIngestOpen, setIsQuickIngestOpen] = useState(false);
  const [quickIngestGameSlug, setQuickIngestGameSlug] = useState('');
  const [quickIngestText, setQuickIngestText] = useState('');
  const [quickExtractedCodes, setQuickExtractedCodes] = useState<Array<{
    code: string;
    rewards: string;
    expiresAt: string;
    isDuplicate: boolean;
    score: number;
    tier: number;
  }>>([]);
  const [isAnalyzingQuick, setIsAnalyzingQuick] = useState(false);
  const [isSubmittingQuick, setIsSubmittingQuick] = useState(false);

  const getSyncHeaders = () => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      localStorage.getItem('pine_admin_token') ||
      sessionStorage.getItem('pine_admin_token') ||
      '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (syncKey) headers['X-Sync-Key'] = syncKey;
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const hasSyncCredentials = () => {
    const h = getSyncHeaders();
    return Boolean(h['Authorization'] || h['X-Sync-Key']);
  };

  const isCodemoi = (s: CrawlerSource) => {
    if (!s) return false;
    const url = (s.url || '').toLowerCase();
    const name = (s.name || '').toLowerCase();
    const desc = (s.description || '').toLowerCase();
    const id = (s.id || '').toLowerCase();
    if (url.includes('codemoi.net/game-moi') || id.includes('codemoi_game_moi')) return false;
    return url.includes('codemoi.net') || name.includes('codemoi') || desc.includes('codemoi.net') || id.includes('codemoi');
  };

  const applyCanonicalFallback = () => {
    if (canonicalBackup.crawlerPendingGames && canonicalBackup.crawlerPendingGames.length > 0) {
      setPendingGames(canonicalBackup.crawlerPendingGames as PendingCrawlerGame[]);
    }
    if (canonicalBackup.crawlerPendingCodes && canonicalBackup.crawlerPendingCodes.length > 0) {
      setPendingCodes(canonicalBackup.crawlerPendingCodes as PendingCrawlerCode[]);
    }
    if (canonicalBackup.crawlerApiConfig) {
      setCrawlerApiConfig(canonicalBackup.crawlerApiConfig as CrawlerApiConfig);
    }
    const cleanDefaults = (defaultSources as CrawlerSource[]).filter((s: CrawlerSource) => !isCodemoi(s));
    setSources(cleanDefaults);
  };

  const fetchSyncStatus = async () => {
    if (!hasSyncCredentials()) return;
    setIsCheckingSync(true);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'get_sync_status' }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.syncStatus) {
          setSyncStatus(json.syncStatus);
          return;
        }
      }
      setSyncStatus({
        status: isOfflineFallback ? 'OFFLINE' : 'HEALTHY',
        alert: isOfflineFallback,
        d1Counts: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        authoritativeBaseline: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        timestamp: new Date().toISOString(),
      });
    } catch {
      clearTimeout(timer);
      setSyncStatus({
        status: 'OFFLINE',
        alert: isOfflineFallback,
        d1Counts: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        authoritativeBaseline: {
          games: games.length,
          pendingGames: pendingGames.length,
          pendingCodes: pendingCodes.length,
          upcomingGames: 7,
        },
        timestamp: new Date().toISOString(),
      });
    } finally {
      setIsCheckingSync(false);
    }
  };

  const fetchSnapshots = async () => {
    if (!hasSyncCredentials()) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'list_snapshots' }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && Array.isArray(json.snapshots)) {
          setSnapshots(json.snapshots);
        }
      }
    } catch {}
  };

  const fetchD1QuotaStatus = async () => {
    if (!hasSyncCredentials()) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ action: 'get_d1_quota_status' }),
      });
      if (res.ok) {
        const json = await res.json();
        if (json.success && json.quota) {
          setD1QuotaInfo(json.quota);
        }
      }
    } catch {}
  };

  const handleCreateSnapshot = async () => {
    setIsCreatingSnapshot(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'create_snapshot',
          reason: t('admOpsAExt.cr_snapshotDefaultReason'),
          creator: 'Admin',
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('admOpsAExt.cr_toastSnapshotCreated'), '', 'success');
        fetchSnapshots();
        fetchSyncStatus();
      } else {
        onShowToast(t('admOpsAExt.cr_toastSnapshotCreateErr', { error: data.error || t('admOpsAExt.cr_statusFailed') }), '', 'error');
      }
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSnapshotNetErr'), '', 'error');
    } finally {
      setIsCreatingSnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (snapshotId: string) => {
    if (!(await appConfirm(t('admOpsAExt.cr_confirmRestoreSnapshot', { id: snapshotId })))) return;
    setIsRestoringSnapshot(true);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'restore_snapshot',
          snapshotId,
        }),
      });
      const data = await res.json();
      if (data.success) {
        onShowToast(t('admOpsAExt.cr_toastSnapshotRestored'), '', 'success');
        await loadData();
        await fetchSyncStatus();
      } else {
        onShowToast(t('admOpsAExt.cr_toastSnapshotRestoreErr', { error: data.error || t('admOpsAExt.cr_statusFailed') }), '', 'error');
      }
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSnapshotRestoreNetErr'), '', 'error');
    } finally {
      setIsRestoringSnapshot(false);
    }
  };

  const loadData = async () => {
    setIsLoading(true);
    let fallbackTriggered = false;
    try {
      // 1. Load games from admin data service
      const localGames = adminDataService.getGames();
      if (localGames && localGames.length > 0) {
        setGames(localGames);
      }

      // 2. Fetch authoritative crawler data from D1 server with timeout
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const res = await fetch('/api/sync?fresh=true', {
        headers: getSyncHeaders(),
        cache: 'no-store',
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        if (data && data.success) {
          if (Array.isArray(data.games) && data.games.length > 0) {
            setGames(data.games);
          }
          if (Array.isArray(data.crawlerPendingCodes)) {
            setPendingCodes(data.crawlerPendingCodes);
          } else if (canonicalBackup.crawlerPendingCodes) {
            setPendingCodes(canonicalBackup.crawlerPendingCodes as PendingCrawlerCode[]);
            fallbackTriggered = true;
          }

          if (Array.isArray(data.crawlerPendingGames)) {
            setPendingGames(data.crawlerPendingGames);
            adminDataService.setPendingGames(data.crawlerPendingGames);
          } else {
            const adminPending = adminDataService.getPendingGames();
            if (Array.isArray(adminPending)) {
              setPendingGames(adminPending);
            }
          }

          if (data.crawlerAutoPublishGamesConfig) {
            setAutoPublishConfig(data.crawlerAutoPublishGamesConfig);
          } else {
            setAutoPublishConfig(adminDataService.getAutoPublishGamesConfig());
          }

          if (Array.isArray(data.crawlerSources) && data.crawlerSources.length > 0) {
            const cleanSources = data.crawlerSources.filter((s: CrawlerSource) => !isCodemoi(s));
            const existingUrls = new Set(cleanSources.map((s: CrawlerSource) => (s.url || '').toLowerCase().replace(/\/+$/, '')));
            const missingDefaults = (defaultSources as CrawlerSource[]).filter((ds: CrawlerSource) => {
              if (isCodemoi(ds)) return false;
              const normUrl = (ds.url || '').toLowerCase().replace(/\/+$/, '');
              return !existingUrls.has(normUrl);
            });
            const mergedSources = missingDefaults.length > 0 ? [...cleanSources, ...missingDefaults] : cleanSources;
            setSources(mergedSources);
            if (missingDefaults.length > 0) {
              fetch('/api/sync', {
                method: 'POST',
                headers: getSyncHeaders(),
                body: JSON.stringify({ crawlerSources: mergedSources }),
              }).catch(() => {});
            }
          } else {
            const cleanDefaults = (defaultSources as CrawlerSource[]).filter((s) => !isCodemoi(s));
            setSources(cleanDefaults);
          }

          if (Array.isArray(data.crawlerLogs) && data.crawlerLogs.length > 0) {
            setLogs(data.crawlerLogs);
          }

          if (data.crawlerApiConfig && data.crawlerApiConfig.apiKey) {
            setCrawlerApiConfig(data.crawlerApiConfig);
          } else if (canonicalBackup.crawlerApiConfig) {
            setCrawlerApiConfig(canonicalBackup.crawlerApiConfig as CrawlerApiConfig);
          } else {
            setCrawlerApiConfig(adminDataService.getCrawlerApiConfig());
          }

          if (Array.isArray(data.crawlerApiLogs)) {
            setCrawlerApiLogs(data.crawlerApiLogs);
          } else {
            setCrawlerApiLogs(adminDataService.getCrawlerApiLogs());
          }
        } else {
          fallbackTriggered = true;
          applyCanonicalFallback();
        }
      } else {
        fallbackTriggered = true;
        applyCanonicalFallback();
      }
    } catch (e: any) {
      console.warn('[CrawlerModule] Failed to load D1 data, using fallback', e);
      fallbackTriggered = true;
      applyCanonicalFallback();
    } finally {
      setIsOfflineFallback(fallbackTriggered);
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadData();
    fetchSyncStatus();
    fetchSnapshots();
    fetchD1QuotaStatus();

    const handleSourcesUpdate = () => {
      loadData();
      fetchSyncStatus();
      fetchD1QuotaStatus();
    };

    window.addEventListener('pine_crawler_sources_updated', handleSourcesUpdate);
    window.addEventListener('pine_admin_data_updated', handleSourcesUpdate);
    return () => {
      window.removeEventListener('pine_crawler_sources_updated', handleSourcesUpdate);
      window.removeEventListener('pine_admin_data_updated', handleSourcesUpdate);
    };
  }, []);

  // Available Pending Sources with Code Counts
  const availablePendingSources = useMemo(() => {
    const map = new Map<string, { key: string; label: string; count: number }>();
    const otherLabel = t('admOpsAExt.common_other');
    for (const item of pendingCodes) {
      const info = getCrawlerSourceInfo(item, otherLabel);
      const existing = map.get(info.key);
      if (existing) {
        existing.count += 1;
      } else {
        map.set(info.key, { key: info.key, label: info.label, count: 1 });
      }
    }
    return Array.from(map.values()).sort((a, b) => b.count - a.count);
  }, [pendingCodes, t]);

  // Filtered Pending Codes
  const filteredCodes = useMemo(() => {
    const otherLabel = t('admOpsAExt.common_other');
    return pendingCodes.filter((item) => {
      // Source filter
      if (pendingSourceFilter !== 'ALL') {
        const info = getCrawlerSourceInfo(item, otherLabel);
        if (info.key !== pendingSourceFilter) return false;
      }

      // Tier filter
      if (tierFilter === 'TIER_2' && item.tier !== 2) return false;
      if (tierFilter === 'TIER_3' && item.tier !== 3) return false;
      if (tierFilter === 'TIER_4' && item.tier !== 4) return false;

      // Search query
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        const matchCode = item.code.toLowerCase().includes(q);
        const matchGame = item.gameName.toLowerCase().includes(q);
        const matchRewards = (item.rewards || '').toLowerCase().includes(q);
        return matchCode || matchGame || matchRewards;
      }
      return true;
    });
  }, [pendingCodes, pendingSourceFilter, tierFilter, searchQuery]);

  useEffect(() => {
    setPendingPage(1);
  }, [searchQuery, tierFilter, pendingSourceFilter]);

  const totalPendingPages = Math.max(1, Math.ceil(filteredCodes.length / pendingPerPage));
  const paginatedCodes = useMemo(() => {
    const start = (pendingPage - 1) * pendingPerPage;
    return filteredCodes.slice(start, start + pendingPerPage);
  }, [filteredCodes, pendingPage, pendingPerPage]);

  // Filtered & Paginated Sources (Scale gracefully to 1,000+ sources)
  const filteredSources = useMemo(() => {
    return sources.filter((s) => {
      if (sourceTypeFilter !== 'ALL' && s.type !== sourceTypeFilter) return false;
      if (sourceStatusFilter === 'ENABLED' && !s.isEnabled) return false;
      if (sourceStatusFilter === 'DISABLED' && s.isEnabled) return false;
      if (sourceSearch.trim()) {
        const matchedGame = games.find((g) => g.slug === s.targetGameSlug);
        return smartVietnameseMatch(
          [s.name, s.url, s.description, matchedGame?.name, s.targetGameSlug],
          sourceSearch
        );
      }
      return true;
    });
  }, [sources, sourceTypeFilter, sourceStatusFilter, sourceSearch, games]);

  useEffect(() => {
    setSourcePage(1);
  }, [sourceSearch, sourceTypeFilter, sourceStatusFilter]);

  const totalSourcePages = Math.max(1, Math.ceil(filteredSources.length / sourcesPerPage));
  const paginatedSources = useMemo(() => {
    const start = (sourcePage - 1) * sourcesPerPage;
    return filteredSources.slice(start, start + sourcesPerPage);
  }, [filteredSources, sourcePage, sourcesPerPage]);

  const handleToggleAllFilteredSources = async (enable: boolean) => {
    const targetIds = new Set(filteredSources.map((s) => s.id));
    const updated = sources.map((s) => (targetIds.has(s.id) ? { ...s, isEnabled: enable } : s));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(
        t('admOpsAExt.cr_toastBulkSrcTitle'),
        enable
          ? t('admOpsAExt.cr_toastBulkSrcEnabled', { count: targetIds.size })
          : t('admOpsAExt.cr_toastBulkSrcDisabled', { count: targetIds.size }),
        'success'
      );
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), t('admOpsAExt.cr_toastSaveErrMsg'), 'error');
    }
  };

  const handleDeleteAllFilteredSources = async () => {
    if (filteredSources.length === 0) return;
    if (!(await appConfirm(t('admOpsAExt.cr_confirmDeleteFilteredSources', { count: filteredSources.length }), { tone: 'danger' }))) return;
    const targetIds = new Set(filteredSources.map((s) => s.id));
    const updated = sources.filter((s) => !targetIds.has(s.id));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(
        t('admOpsAExt.cr_toastDelSrcTitle'),
        t('admOpsAExt.cr_toastDelFilteredSrcMsg', { count: targetIds.size }),
        'info'
      );
    } catch {
      onShowToast(t('admOpsAExt.cr_toastDelSrcErrTitle'), t('admOpsAExt.cr_toastDelFilteredSrcErr'), 'error');
    }
  };

  // Statistics
  const stats = useMemo(() => {
    const totalPending = pendingCodes.length;
    const tier2Count = pendingCodes.filter((c) => c.tier === 2).length;
    const tier3Count = pendingCodes.filter((c) => c.tier === 3).length;
    const tier4Count = pendingCodes.filter((c) => c.tier === 4).length;
    const activeSources = sources.filter((s) => s.isEnabled).length;
    const latestLog = logs && logs.length > 0 ? logs[0] : (canonicalBackup.crawlerStats ? {
      id: 'canonical-stat',
      timestamp: canonicalBackup.crawlerStats.lastScanTime,
      sourcesCount: canonicalBackup.crawlerStats.sourcesCount || 82,
      codesScanned: canonicalBackup.crawlerStats.codesScanned || 22,
      duplicatesCount: canonicalBackup.crawlerStats.duplicatesCount || 0,
      autoApprovedCount: canonicalBackup.crawlerStats.autoApprovedCount || 560,
      pendingAddedCount: canonicalBackup.crawlerStats.pendingAddedCount || 63,
      summary: canonicalBackup.crawlerStats.lastScanResult || t('admOpsAExt.cr_defaultScanSummary', { count: 82 }),
    } : null);
    const totalAutoApproved = logs.reduce((acc, l) => acc + (l.autoApprovedCount || 0), 0);
    const totalDuplicatesAvoided = logs.reduce((acc, l) => acc + (l.duplicatesCount || 0), 0);
    return {
      totalPending,
      tier2Count,
      tier3Count,
      tier4Count,
      activeSources,
      totalSources: sources.length,
      latestLog,
      totalAutoApproved,
      totalDuplicatesAvoided,
    };
  }, [pendingCodes, sources, logs]);

  const isMismatch = useMemo(() => {
    // Chỉ kích hoạt khi offline fallback bị lỗi hoặc server báo alert
    if (isOfflineFallback) return true;
    if (syncStatus && syncStatus.alert) return true;
    return false;
  }, [isOfflineFallback, syncStatus]);

  // 1-Click Approve
  const handleApprove = async (id: string) => {
    const codeItem = pendingCodes.find((p) => p.id === id);
    if (!codeItem) return;

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'approve_crawler_code',
          pendingId: id,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveSuccessTitle'),
          t('admOpsAExt.cr_toastApproveSuccessMsg', { code: codeItem.code, game: codeItem.gameName }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => p.id !== id));
        setSelectedIds((prev) => prev.filter((i) => i !== id));
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveErrTitle'), result?.error || t('admOpsAExt.cr_toastApproveErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Reject / Delete
  const handleReject = async (id: string) => {
    const codeItem = pendingCodes.find((p) => p.id === id);
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'reject_crawler_code',
          pendingId: id,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRejectTitle'),
          t('admOpsAExt.cr_toastRejectMsg', { code: codeItem?.code || '' }),
          'info'
        );
        setPendingCodes((prev) => prev.filter((p) => p.id !== id));
        setSelectedIds((prev) => prev.filter((i) => i !== id));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Approve
  const handleBulkApprove = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_approve_crawler_codes',
          pendingIds: selectedIds,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastBulkApproveTitle'),
          t('admOpsAExt.cr_toastBulkApproveMsg', { count: result.approvedCount }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !selectedIds.includes(p.id)));
        setSelectedIds([]);
      } else {
        onShowToast(t('admOpsAExt.common_error'), result?.error || t('admOpsAExt.cr_toastBulkActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Reject
  const handleBulkReject = async () => {
    if (selectedIds.length === 0) return;
    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: selectedIds,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(t('admOpsAExt.cr_toastRejectTitle'), t('admOpsAExt.cr_toastBulkRejectMsg', { count: selectedIds.length }), 'info');
        setPendingCodes((prev) => prev.filter((p) => !selectedIds.includes(p.id)));
        setSelectedIds([]);
      } else {
        onShowToast(t('admOpsAExt.common_error'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // 1-Click Approve All By Source
  const handleApproveAllBySource = async (customSourceKey?: string) => {
    const targetKey = customSourceKey || pendingSourceFilter;
    if (!targetKey || targetKey === 'ALL') return;

    const otherLabel = t('admOpsAExt.common_other');
    const targetCodes = pendingCodes.filter((c) => getCrawlerSourceInfo(c, otherLabel).key === targetKey);
    if (targetCodes.length === 0) return;

    const targetSourceInfo = availablePendingSources.find((s) => s.key === targetKey);
    const sourceName = targetSourceInfo ? targetSourceInfo.label : targetKey;

    const confirmed = await appConfirm(
      t('admOpsAExt.cr_confirmApproveBySource', { count: targetCodes.length, source: sourceName })
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = targetCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_approve_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveBySrcTitle'),
          t('admOpsAExt.cr_toastApproveBySrcMsg', { count: result.approvedCount || ids.length, source: sourceName }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveBySrcErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // 1-Click Reject All By Source
  const handleRejectAllBySource = async (customSourceKey?: string) => {
    const targetKey = customSourceKey || pendingSourceFilter;
    if (!targetKey || targetKey === 'ALL') return;

    const otherLabel = t('admOpsAExt.common_other');
    const targetCodes = pendingCodes.filter((c) => getCrawlerSourceInfo(c, otherLabel).key === targetKey);
    if (targetCodes.length === 0) return;

    const targetSourceInfo = availablePendingSources.find((s) => s.key === targetKey);
    const sourceName = targetSourceInfo ? targetSourceInfo.label : targetKey;

    const confirmed = await appConfirm(
      t('admOpsAExt.cr_confirmRejectBySource', { count: targetCodes.length, source: sourceName }),
      { tone: 'danger' }
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = targetCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastRejectBySrcTitle'),
          t('admOpsAExt.cr_toastRejectBySrcMsg', { count: ids.length, source: sourceName }),
          'info'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectBySrcErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // 1-Click Clean All Junk Codes
  const handleCleanAllJunkCodes = async () => {
    const junkCodes = pendingCodes.filter(isJunkCrawlerCode);
    if (junkCodes.length === 0) {
      onShowToast(t('admOpsAExt.cr_toastNoJunkTitle'), t('admOpsAExt.cr_toastNoJunkMsg'), 'success');
      return;
    }

    const confirmed = await appConfirm(
      t('admOpsAExt.cr_confirmCleanJunk', { count: junkCodes.length }),
      { tone: 'danger' }
    );
    if (!confirmed) return;

    setIsProcessingSourceAction(true);
    try {
      const ids = junkCodes.map((c) => c.id);
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'batch_reject_crawler_codes',
          pendingIds: ids,
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastCleanJunkTitle'),
          t('admOpsAExt.cr_toastCleanJunkMsg', { count: ids.length }),
          'success'
        );
        setPendingCodes((prev) => prev.filter((p) => !ids.includes(p.id)));
        setSelectedIds((prev) => prev.filter((id) => !ids.includes(id)));
      } else {
        onShowToast(t('admOpsAExt.cr_toastCleanJunkErrTitle'), result?.error || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsProcessingSourceAction(false);
    }
  };

  // Filtered Google Play & CodeMoi Pending Games with Vietnamese Accent Search
  const filteredPendingGames = useMemo(() => {
    return pendingGames.filter((game) => {
      const isCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
      if (gamePublisherFilter === 'CodeMoi') {
        if (!isCodeMoi) return false;
      } else if (gamePublisherFilter === 'GooglePlay') {
        if (isCodeMoi) return false;
      } else if (gamePublisherFilter !== 'ALL') {
        const dev = (game.developer || '').toLowerCase();
        if (!dev.includes(gamePublisherFilter.toLowerCase())) return false;
      }
      if (gameSearchQuery.trim()) {
        return smartVietnameseMatch(
          [game.name, game.developer, game.packageId, game.slug, game.description || ''],
          gameSearchQuery
        );
      }
      return true;
    });
  }, [pendingGames, gamePublisherFilter, gameSearchQuery]);

  const totalGamePages = Math.max(1, Math.ceil(filteredPendingGames.length / gamePageSize));

  const paginatedPendingGames = useMemo(() => {
    if (gamePageSize >= 9999) return filteredPendingGames;
    const start = (gamePage - 1) * gamePageSize;
    return filteredPendingGames.slice(start, start + gamePageSize);
  }, [filteredPendingGames, gamePage, gamePageSize]);

  // Reset page when filter or search changes
  useEffect(() => {
    setGamePage(1);
  }, [gameSearchQuery, gamePublisherFilter]);

  const handleApplyGameSearch = () => {
    setGameSearchQuery(gameSearchInput.trim());
    setGamePage(1);
  };

  const handleClearGameSearch = () => {
    setGameSearchInput('');
    setGameSearchQuery('');
    setGamePage(1);
  };

  const generatePageNumbers = (current: number, total: number): (number | string)[] => {
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: (number | string)[] = [];
    if (current <= 3) {
      pages.push(1, 2, 3, 4, '...', total);
    } else if (current >= total - 2) {
      pages.push(1, '...', total - 3, total - 2, total - 1, total);
    } else {
      pages.push(1, '...', current - 1, current, current + 1, '...', total);
    }
    return pages;
  };

  // Toggle Auto-Publish 100% Mode
  const handleToggleAutoPublish = async () => {
    const nextConfig = {
      ...autoPublishConfig,
      enabled: !autoPublishConfig.enabled,
    };
    setAutoPublishConfig(nextConfig);
    const success = await adminDataService.saveAutoPublishGamesConfig(nextConfig);
    if (success) {
      onShowToast(
        nextConfig.enabled ? t('admOpsAExt.cr_toastAutoPubOnTitle') : t('admOpsAExt.cr_toastAutoPubOffTitle'),
        nextConfig.enabled ? t('admOpsAExt.cr_toastAutoPubOnMsg') : t('admOpsAExt.cr_toastAutoPubOffMsg'),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.cr_toastSaveConfigErrTitle'), t('admOpsAExt.cr_toastSaveConfigErrMsg'), 'error');
    }
  };

  // Toggle Auto-Publish When Game Has Codes
  const handleToggleAutoPublishWhenHasCodes = async () => {
    const nextConfig = {
      ...autoPublishConfig,
      autoPublishWhenHasCodes: autoPublishConfig.autoPublishWhenHasCodes === false,
    };
    setAutoPublishConfig(nextConfig);
    const success = await adminDataService.saveAutoPublishGamesConfig(nextConfig);
    if (success) {
      onShowToast(
        nextConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_toastAutoPubCodeOnTitle') : t('admOpsAExt.cr_toastAutoPubCodeOffTitle'),
        nextConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_toastAutoPubCodeOnMsg') : t('admOpsAExt.cr_toastAutoPubCodeOffMsg'),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.cr_toastSaveConfigErrTitle'), t('admOpsAExt.cr_toastSaveConfigErrMsg'), 'error');
    }
  };

  // 1-Click Approve Game
  const handleApproveGame = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    try {
      const result = await adminDataService.approvePendingGame(gameId, targetGame);
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastApproveGameTitle'),
          result.message || t('admOpsAExt.cr_toastApproveGameMsg', { name: targetGame.name }),
          'success'
        );
        setPendingGames((prev) => prev.filter((g) => g.id !== gameId && g.slug !== gameId));
        setSelectedGameIds((prev) => prev.filter((id) => id !== gameId));
        setGames(adminDataService.getGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastApproveGameErrTitle'), result.message || t('admOpsAExt.cr_toastApproveGameErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // 1-Click Reject / Dismiss Game
  const handleRejectGame = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    try {
      const result = await adminDataService.rejectPendingGame(gameId);
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastRejectGameTitle'), t('admOpsAExt.cr_toastRejectGameMsg', { name: targetGame.name }), 'info');
        setPendingGames((prev) => prev.filter((g) => g.id !== gameId && g.slug !== gameId));
        setSelectedGameIds((prev) => prev.filter((id) => id !== gameId));
      } else {
        onShowToast(t('admOpsAExt.cr_toastRejectGameErrTitle'), result.message || t('admOpsAExt.cr_toastRejectGameErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Edit Game Logo
  const handleEditGameLogo = async (gameId: string) => {
    const targetGame = pendingGames.find((g) => g.id === gameId || g.slug === gameId);
    if (!targetGame) return;

    const newUrl = await appPrompt(
      t('admOpsAExt.cr_promptEditLogoUrl', { name: targetGame.name }),
      targetGame.iconUrl || ''
    );
    if (!newUrl || !newUrl.trim() || newUrl.trim() === targetGame.iconUrl) return;

    try {
      const res = await adminDataService.updatePendingGameLogo(gameId, newUrl.trim());
      if (res.success) {
        onShowToast(t('admOpsAExt.cr_toastUpdateLogoTitle'), t('admOpsAExt.cr_toastUpdateLogoMsg', { name: targetGame.name }), 'success');
        setPendingGames((prev) =>
          prev.map((g) => (g.id === gameId || g.slug === gameId ? { ...g, iconUrl: newUrl.trim() } : g))
        );
      } else {
        onShowToast(t('admOpsAExt.cr_toastUpdateLogoErrTitle'), res.message || t('admOpsAExt.cr_toastUpdateLogoErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Thêm Game Mới Vào Hàng Chờ Duyệt Thủ Công
  const handleCreatePendingGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newGameName.trim()) {
      onShowToast(t('admOpsAExt.cr_toastMissingInfoTitle'), t('admOpsAExt.cr_toastMissingGameNameMsg'), 'error');
      return;
    }
    setIsSubmittingGame(true);
    try {
      const parsedCodesList = newGameCodes
        .split(/[\n,]+/)
        .map((c) => c.trim().toUpperCase())
        .filter((c) => c.length >= 2);

      const res = await adminDataService.addPendingGame({
        name: newGameName.trim(),
        developer: newGameDeveloper.trim() || undefined,
        category: newGameCategory.trim() || undefined,
        platform: newGamePlatform.trim() || undefined,
        iconUrl: newGameIconUrl.trim() || undefined,
        instructions: newGameInstructions.trim() || undefined,
        codes: parsedCodesList,
      });

      if (res.success) {
        onShowToast(t('admOpsAExt.cr_toastAddGameTitle'), res.message || t('admOpsAExt.cr_toastAddGameMsg', { name: newGameName }), 'success');
        setIsAddPendingGameOpen(false);
        setNewGameName('');
        setNewGameIconUrl('');
        setNewGameInstructions('');
        setNewGameCodes('');
        setPendingGames(adminDataService.getPendingGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastAddGameErrTitle'), res.message || t('admOpsAExt.cr_toastAddGameErrMsg'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), err?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsSubmittingGame(false);
    }
  };
  const handleBulkApproveGames = async () => {
    if (selectedGameIds.length === 0) return;
    try {
      const result = await adminDataService.batchApprovePendingGames(selectedGameIds);
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastBulkApproveTitle'),
          result.message || t('admOpsAExt.cr_toastBulkApproveGamesMsg', { count: selectedGameIds.length }),
          'success'
        );
        const set = new Set(selectedGameIds);
        setPendingGames((prev) => prev.filter((g) => !set.has(g.id) && !set.has(g.slug)));
        setSelectedGameIds([]);
        setGames(adminDataService.getGames());
      } else {
        onShowToast(t('admOpsAExt.cr_toastBulkApproveErrTitle'), result.message || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Bulk Reject Games
  const handleBulkRejectGames = async () => {
    if (selectedGameIds.length === 0) return;
    if (!(await appConfirm(t('admOpsAExt.cr_confirmBulkRejectGames', { count: selectedGameIds.length }), { tone: 'danger' }))) return;

    try {
      const result = await adminDataService.batchRejectPendingGames(selectedGameIds);
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastBulkRejectGamesTitle'), t('admOpsAExt.cr_toastBulkRejectGamesMsg', { count: selectedGameIds.length }), 'info');
        const set = new Set(selectedGameIds);
        setPendingGames((prev) => prev.filter((g) => !set.has(g.id) && !set.has(g.slug)));
        setSelectedGameIds([]);
      } else {
        onShowToast(t('admOpsAExt.cr_toastBulkRejectGamesErrTitle'), result.message || t('admOpsAExt.cr_toastActionFailed'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    }
  };

  // Trigger Google Play Scanner
  const handleTriggerGooglePlayScan = async () => {
    setIsScanningGooglePlay(true);
    onShowToast(t('admOpsAExt.cr_toastGpScanStartTitle'), t('admOpsAExt.cr_toastGpScanStartMsg'), 'info');
    try {
      const result = await adminDataService.scanGooglePlayNewGames();
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastGpScanDoneTitle'), result.message || t('admOpsAExt.cr_toastGpScanDoneMsg'), 'success');
        // Tự động rà soát và đăng ngay game có code
        await adminDataService.autoPublishGamesWithCodes().catch(() => {});
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastScanNoticeTitle'), result.message || t('admOpsAExt.cr_toastGpScanFailMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastGpScanErrTitle'), e?.message || t('admOpsAExt.cr_toastGpScanFailMsg'), 'error');
    } finally {
      setIsScanningGooglePlay(false);
    }
  };

  // Trigger CodeMoi Game Scanner
  const handleTriggerCodeMoiScan = async () => {
    setIsScanningCodeMoi(true);
    onShowToast(t('admOpsAExt.cr_toastCmScanStartTitle'), t('admOpsAExt.cr_toastCmScanStartMsg'), 'info');
    try {
      const result = await adminDataService.scanCodemoiNewGames();
      if (result.success) {
        onShowToast(t('admOpsAExt.cr_toastCmScanDoneTitle'), result.message || t('admOpsAExt.cr_toastCmScanDoneMsg'), 'success');
        // Tự động rà soát và đăng ngay game có code
        await adminDataService.autoPublishGamesWithCodes().catch(() => {});
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastScanNoticeTitle'), result.message || t('admOpsAExt.cr_toastCmScanFailMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastCmScanErrTitle'), e?.message || t('admOpsAExt.cr_toastCmScanErrMsg'), 'error');
    } finally {
      setIsScanningCodeMoi(false);
    }
  };

  // Tự động đăng toàn bộ game có code trong hàng chờ duyệt
  const handleAutoPublishGamesWithCodes = async () => {
    setIsAutoPublishing(true);
    onShowToast(t('admOpsAExt.cr_toastAutoPubStartTitle'), t('admOpsAExt.cr_toastAutoPubStartMsg'), 'info');
    try {
      const result = await adminDataService.autoPublishGamesWithCodes();
      if (result.success) {
        onShowToast(
          t('admOpsAExt.cr_toastAutoPubDoneTitle'),
          result.message || t('admOpsAExt.cr_toastAutoPubDoneMsg'),
          'success'
        );
        await loadData();
      } else {
        onShowToast(t('admOpsAExt.cr_toastNoticeTitle'), result.message || t('admOpsAExt.cr_toastAutoPubNoneMsg'), 'info');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastAutoPubErrTitle'), e?.message || t('admOpsAExt.cr_toastConnErrorMsg'), 'error');
    } finally {
      setIsAutoPublishing(false);
    }
  };

  // Open Edit Modal
  const handleOpenEdit = (item: PendingCrawlerCode) => {
    setEditingCode(item);
    setEditCodeValue(item.code);
    setEditGameSlug(item.gameSlug);
    setEditRewards(item.rewards);
    setEditExpiresAt(item.expiresAt || '');
  };

  // Submit Edit & Approve
  const handleSubmitEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingCode) return;

    const matchedGame = games.find((g) => g.slug === editGameSlug);

    try {
      const res = await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({
          action: 'approve_crawler_code',
          pendingId: editingCode.id,
          editedCode: {
            code: editCodeValue.trim().toUpperCase(),
            gameSlug: editGameSlug,
            gameId: matchedGame?.id || editGameSlug,
            gameName: matchedGame?.name || editingCode.gameName,
            rewards: editRewards,
            expiresAt: editExpiresAt,
          },
        }),
      });

      const result = await res.json();
      if (result && result.success) {
        onShowToast(t('admOpsAExt.cr_toastSaveApproveTitle'), t('admOpsAExt.cr_toastSaveApproveMsg', { code: editCodeValue }), 'success');
        setPendingCodes((prev) => prev.filter((p) => p.id !== editingCode.id));
        setEditingCode(null);
      } else {
        onShowToast(t('admOpsAExt.cr_toastUpdateErrTitle'), result?.error || t('admOpsAExt.cr_toastSaveCodeErrMsg'), 'error');
      }
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastConnErrorTitle'), e?.message, 'error');
    }
  };

  // Toggle Source On/Off
  const handleToggleSource = async (sourceId: string) => {
    const updated = sources.map((s) => (s.id === sourceId ? { ...s, isEnabled: !s.isEnabled } : s));
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastSrcStatusTitle'), t('admOpsAExt.cr_toastSrcStatusMsg'), 'success');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), t('admOpsAExt.cr_toastSrcStatusErrMsg'), 'error');
    }
  };

  // Add New Source
  const handleAddSource = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSourceName.trim() || !newSourceUrl.trim()) return;

    const newSource: CrawlerSource = {
      id: `src_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newSourceName.trim(),
      type: newSourceType,
      url: newSourceUrl.trim(),
      targetGameSlug: newSourceGameSlug || undefined,
      description: newSourceDesc.trim() || undefined,
      isEnabled: true,
    };

    const updated = [newSource, ...sources];
    setSources(updated);

    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastAddSrcTitle'), t('admOpsAExt.cr_toastAddSrcMsg', { name: newSource.name }), 'success');
      setIsAddSourceOpen(false);
      setNewSourceName('');
      setNewSourceUrl('');
      setNewSourceGameSlug('');
      setNewSourceDesc('');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastAddSrcErrTitle'), t('admOpsAExt.cr_toastAddSrcErrMsg'), 'error');
    }
  };

  // Delete Source
  const handleDeleteSource = async (sourceId: string) => {
    const updated = sources.filter((s) => s.id !== sourceId);
    setSources(updated);
    try {
      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerSources: updated }),
      });
      onShowToast(t('admOpsAExt.cr_toastDelSrcTitle'), t('admOpsAExt.cr_toastDelSrcMsg'), 'info');
      setDeletingSourceId(null);
    } catch {
      onShowToast(t('admOpsAExt.cr_toastDelSrcErrTitle'), t('admOpsAExt.cr_toastDelSrcErrMsg'), 'error');
    }
  };

  const copyToClipboard = (text: string) => {
    navigator.clipboard.writeText(text);
    onShowToast(t('admOpsAExt.cr_toastCopiedCode'), text, 'info');
  };

  // STOP_WORDS cho công cụ trích xuất nhanh
  const STOP_WORDS = useMemo(() => new Set([
    'FANPAGE', 'FACEBOOK', 'ONLINE', 'UPDATE', 'ANDROID', 'IPHONE',
    'GOOGLE', 'YOUTUBE', 'DISCORD', 'SERVER', 'GROUP', 'EVENT',
    'JOYGAMES', 'GARENA', 'VTCMOBILE', 'VNGGAMES', 'FUNTAP', 'SOHAGAME',
    'GIFTCODE', 'DOWNLOAD', 'HOTLINE', 'ADMIN', 'CHOINGAY', 'DANGNHAP',
    'CODEGAME', 'STORE', 'PAPATECH', 'WINDOW', 'CHPLAY', 'APPSTORE',
    'STATUS', 'SCRIPT', 'VERSION', 'THEO', 'TRONG', 'TRUNG', 'TAROT',
    'MEME', 'MMORPG', 'GAME', 'CODE', 'NHAN', 'TANG', 'DANG', 'CHON',
    'NGAY', 'THANG', 'NAM', 'HOAC', 'THOI', 'GIAN', 'TRANG', 'CHU',
    'THONG', 'TIN', 'DANH', 'SACH', 'HUONG', 'DAN', 'NHAP', 'DUNG',
    'CHIA', 'SE', 'BINH', 'LUAN', 'CONG', 'DONG', 'QUAN', 'TRI'
  ]), []);

  // Phân tích bài đăng Fanpage
  const handleAnalyzeQuickPost = () => {
    if (!quickIngestText.trim()) {
      onShowToast(t('admOpsAExt.cr_toastQuickEmptyTitle'), t('admOpsAExt.cr_toastQuickEmptyMsg'), 'error');
      return;
    }

    setIsAnalyzingQuick(true);
    try {
      const clean = quickIngestText.trim();
      const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);
      const gameLabel = matchedGame?.name || t('admOpsAExt.cr_quickNewbieFallback');

      const results: Array<{
        code: string;
        rewards: string;
        expiresAt: string;
        isDuplicate: boolean;
        score: number;
        tier: number;
      }> = [];
      const seen = new Set<string>();

      const isValidCode = (c: string) => {
        if (!c || c.length < 4 || c.length > 24) return false;
        if (!/^[A-Z0-9_-]+$/.test(c)) return false;
        if (!/[A-Z]/.test(c)) return false;
        if (STOP_WORDS.has(c)) return false;
        return true;
      };

      // 1. Keyword regex
      const keywordRegex = /(?:code|giftcode|mã quà tặng|nhập ngay|mã code|nhận ngay|quà tặng|mã quà|tặng bạn|nhập mã|code tuần|code mới)[:\s*]+([A-Za-z0-9_-]{4,24})\b/gi;
      let match;
      while ((match = keywordRegex.exec(clean)) !== null) {
        const raw = match[1].trim().toUpperCase();
        if (isValidCode(raw) && !seen.has(raw)) {
          seen.add(raw);
          results.push({
            code: raw,
            rewards: t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
            expiresAt: '',
            isDuplicate: false,
            score: 95,
            tier: 1,
          });
        }
      }

      // 2. Bullet regex
      const bulletRegex = /(?:^|[\n\r])[•\-*+]\s*([A-Za-z0-9_-]{5,24})(?:\s*[:–-]\s*([^\n\r]+))?/gm;
      while ((match = bulletRegex.exec(clean)) !== null) {
        const raw = match[1].trim().toUpperCase();
        const rawReward = match[2]?.trim() || '';
        if (isValidCode(raw) && !seen.has(raw)) {
          seen.add(raw);
          results.push({
            code: raw,
            rewards: rawReward || t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
            expiresAt: '',
            isDuplicate: false,
            score: 90,
            tier: 1,
          });
        }
      }

      // 3. Standalone code regex
      const isCodeContext = /giftcode|mã quà|phát code|tặng code|nhập code|code sự kiện|tri ân|mừng update|nhập giftcode/i.test(clean);
      if (isCodeContext) {
        const standaloneRegex = /\b([A-Z0-9]{5,20})\b/g;
        while ((match = standaloneRegex.exec(clean)) !== null) {
          const raw = match[1].trim();
          const hasLetter = /[A-Z]/.test(raw);
          const hasNumber = /\d/.test(raw);
          const hasCodePrefix = /^(VIP|SVIP|GIFT|CODE|TANTHU)/i.test(raw);
          if (isValidCode(raw) && (hasLetter && (hasNumber || hasCodePrefix)) && !seen.has(raw)) {
            seen.add(raw);
            results.push({
              code: raw,
              rewards: t('admOpsAExt.cr_quickFanpageReward', { game: gameLabel }).trim(),
              expiresAt: '',
              isDuplicate: false,
              score: 85,
              tier: 2,
            });
          }
        }
      }

      setQuickExtractedCodes(results);
      if (results.length > 0) {
        onShowToast(t('admOpsAExt.cr_toastQuickExtractTitle'), t('admOpsAExt.cr_toastQuickExtractMsg', { count: results.length }), 'success');
      } else {
        onShowToast(t('admOpsAExt.cr_toastQuickNoCodeTitle'), t('admOpsAExt.cr_toastQuickNoCodeMsg'), 'info');
      }
    } finally {
      setIsAnalyzingQuick(false);
    }
  };

  // Phê duyệt và đăng thẳng lên web
  const handleApproveAllQuickCodes = async () => {
    if (quickExtractedCodes.length === 0) return;
    if (!quickIngestGameSlug) {
      onShowToast(t('admOpsAExt.cr_toastNoGameTitle'), t('admOpsAExt.cr_toastNoGameApproveMsg'), 'error');
      return;
    }

    setIsSubmittingQuick(true);
    const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);

    try {
      let approvedCount = 0;
      for (const item of quickExtractedCodes) {
        const res = await fetch('/api/sync', {
          method: 'POST',
          headers: getSyncHeaders(),
          body: JSON.stringify({
            action: 'approve_crawler_code',
            pendingCode: {
              code: item.code,
              gameId: matchedGame?.id || quickIngestGameSlug,
              gameSlug: quickIngestGameSlug,
              gameName: matchedGame?.name || quickIngestGameSlug,
              rewards: item.rewards,
              expiresAt: item.expiresAt,
              sourceType: 'official_fb',
              score: item.score,
              tier: item.tier,
            },
          }),
        });
        if (res.ok) approvedCount++;
      }

      onShowToast(
        t('admOpsAExt.cr_toastQuickPublishedTitle'),
        t('admOpsAExt.cr_toastQuickPublishedMsg', { count: approvedCount, game: matchedGame?.name || quickIngestGameSlug }),
        'success'
      );
      setIsQuickIngestOpen(false);
      setQuickExtractedCodes([]);
      setQuickIngestText('');
      loadData();
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastQuickSubmitErrTitle'), e?.message || t('admOpsAExt.cr_toastQuickSubmitErrMsg'), 'error');
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  // Đưa vào hàng chờ duyệt
  const handleSaveQuickCodesToPending = async () => {
    if (quickExtractedCodes.length === 0) return;
    if (!quickIngestGameSlug) {
      onShowToast(t('admOpsAExt.cr_toastNoGameTitle'), t('admOpsAExt.cr_toastNoGamePendingMsg'), 'error');
      return;
    }

    setIsSubmittingQuick(true);
    const matchedGame = games.find((g) => g.slug === quickIngestGameSlug || g.id === quickIngestGameSlug);

    try {
      const newPendings: PendingCrawlerCode[] = quickExtractedCodes.map((item) => ({
        id: `cpc_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        gameId: matchedGame?.id || quickIngestGameSlug,
        gameSlug: quickIngestGameSlug,
        gameName: matchedGame?.name || quickIngestGameSlug,
        code: item.code,
        rewards: item.rewards,
        sourceType: 'official_fb',
        score: item.score,
        tier: item.tier,
        tierLabel: item.tier === 1 ? t('admOpsAExt.cr_quickTier1Label') : t('admOpsAExt.cr_quickTier2Label'),
        reasons: [t('admOpsAExt.cr_quickExtractReason')],
        status: 'PENDING',
        expiresAt: item.expiresAt,
        createdAt: new Date().toISOString(),
      }));

      const updated = [...newPendings, ...pendingCodes];
      setPendingCodes(updated);

      await fetch('/api/sync', {
        method: 'POST',
        headers: getSyncHeaders(),
        body: JSON.stringify({ crawlerPendingCodes: updated }),
      });

      onShowToast(t('admOpsAExt.cr_toastQuickSavedPendingTitle'), t('admOpsAExt.cr_toastQuickSavedPendingMsg', { count: newPendings.length }), 'info');
      setIsQuickIngestOpen(false);
      setQuickExtractedCodes([]);
      setQuickIngestText('');
    } catch (e: any) {
      onShowToast(t('admOpsAExt.cr_toastSaveErrTitle'), e?.message, 'error');
    } finally {
      setIsSubmittingQuick(false);
    }
  };

  // Quét thử nhanh nguồn
  const handleQuickTestScrape = (src: CrawlerSource) => {
    onShowToast(
      t('admOpsAExt.cr_toastTestSrcTitle'),
      t('admOpsAExt.cr_toastTestSrcMsg', { name: src.name, type: src.type }),
      'info'
    );
  };

  const getSourceIcon = (type: string) => {
    switch (type) {
      case 'official_fb':
        return (
          <svg className="w-4 h-4 text-blue-500 fill-current" viewBox="0 0 24 24">
            <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
          </svg>
        );
      case 'community_discord':
        return <MessageSquare className="w-4 h-4 text-indigo-400" />;
      case 'official_site':
        return <ShieldCheck className="w-4 h-4 text-emerald-500" />;
      case 'reputable_web':
      default:
        return <Globe className="w-4 h-4 text-amber-500" />;
    }
  };

  const getTierBadge = (tier: number, score: number) => {
    if (tier === 1) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier1Tooltip', { score })}
        >
          <Sparkles className="w-3 h-3 text-emerald-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 1, score })}
        </span>
      );
    }
    if (tier === 2) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-500/15 text-sky-400 border border-sky-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier2Tooltip', { score })}
        >
          <CheckCircle2 className="w-3 h-3 text-sky-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 2, score })}
        </span>
      );
    }
    if (tier === 3) {
      return (
        <span
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 shrink-0 whitespace-nowrap"
          title={t('admOpsAExt.cr_tier3Tooltip', { score })}
        >
          <AlertTriangle className="w-3 h-3 text-amber-400" />
          {t('admOpsAExt.cr_tierBadgeShort', { tier: 3, score })}
        </span>
      );
    }
    return (
      <span
        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-rose-500/15 text-rose-400 border border-rose-500/30 shrink-0 whitespace-nowrap"
        title={t('admOpsAExt.cr_tier4Tooltip', { score })}
      >
        <XCircle className="w-3 h-3 text-rose-400" />
        {t('admOpsAExt.cr_tierBadgeShort', { tier: 4, score })}
      </span>
    );
  };


  // --- HANDLERS CHO CỔNG API & MUSE BOT ---
  const handleCopyText = (text: string, type: 'url' | 'key' | 'python' | 'curl' | 'nodejs') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      if (type === 'url') {
        setCopiedUrl(true);
        setTimeout(() => setCopiedUrl(false), 2000);
      } else if (type === 'key') {
        setCopiedKey(true);
        setTimeout(() => setCopiedKey(false), 2000);
      } else {
        setCopiedSnippet(type);
        setTimeout(() => setCopiedSnippet(null), 2000);
      }
      onShowToast(t('admOpsAExt.cr_toastCopiedClipboard'), '', 'success');
    }
  };

  const handleSaveApiConfig = async (updated: Partial<CrawlerApiConfig>) => {
    const nextConfig = { ...crawlerApiConfig, ...updated };
    setCrawlerApiConfig(nextConfig);
    const ok = await adminDataService.saveCrawlerApiConfig(nextConfig);
    if (ok) {
      onShowToast(t('admOpsAExt.cr_toastApiConfigSaved'), '', 'success');
    } else {
      onShowToast(t('admOpsAExt.cr_toastApiConfigErr'), '', 'error');
    }
  };

  const handleRegenerateApiKey = async () => {
    if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
      onShowToast(t('admOpsAExt.cr_toastWebCryptoErr'), '', 'error');
      return;
    }
    const randBytes = new Uint8Array(8);
    crypto.getRandomValues(randBytes);
    const randomHex = Array.from(randBytes).map((b) => b.toString(16).padStart(2, '0')).join('');
    const newKey = `pine_muse_${randomHex}`;
    await handleSaveApiConfig({ apiKey: newKey });
    onShowToast(t('admOpsAExt.cr_toastApiKeyCreated', { key: newKey }), '', 'success');
  };

  const handleExecuteApiTest = async () => {
    if (!testGameInput.trim()) {
      onShowToast(t('admOpsAExt.cr_toastApiTestNoGame'), '', 'error');
      return;
    }
    const rawLines = testCodesInput
      .split(/[\r\n,;]+/)
      .map((c) => c.trim().toUpperCase().replace(/^#/, ''))
      .filter(Boolean);

    const hasInstructions = Boolean(testInstructionsInput.trim() || testRedeemUrlInput.trim());

    if (rawLines.length === 0 && !hasInstructions) {
      onShowToast(t('admOpsAExt.cr_toastApiTestNoPayload'), '', 'error');
      return;
    }

    setIsExecutingApiTest(true);
    setApiTestError(null);
    setApiTestResponse(null);

    try {
      const payload: any = {
        gameName: testGameInput.trim(),
        source: testBotNameInput.trim() || 'Muse Admin Test Console',
      };

      if (rawLines.length > 0) {
        payload.codes = rawLines;
        payload.rewards = testRewardsInput.trim() || t('admOpsAExt.cr_testDefaultRewards');
      }

      if (testInstructionsInput.trim()) {
        payload.instructions = testInstructionsInput.trim();
      }

      if (testRedeemUrlInput.trim()) {
        payload.redeemUrl = testRedeemUrlInput.trim();
      }

      const res = await fetch('/api/crawler/ingest-codes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${crawlerApiConfig.apiKey || ''}`,
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      setApiTestResponse(data);

      if (data && data.success) {
        const msg = data.message || t('admOpsAExt.cr_toastApiTestSuccess', { count: data.totalAdded || 0 });
        onShowToast(msg, '', 'success');
        loadData();
      } else {
        setApiTestError(data?.error || t('admOpsAExt.cr_apiTestFailDefault'));
        onShowToast(data?.error || t('admOpsAExt.cr_toastApiTestFail'), '', 'error');
      }
    } catch (err: any) {
      const errMsg = err?.message || t('admOpsAExt.cr_apiTestConnErr');
      setApiTestError(errMsg);
      onShowToast(errMsg, '', 'error');
    } finally {
      setIsExecutingApiTest(false);
    }
  };

  const handleRefreshApiLogs = async () => {
    setIsLoadingApiLogs(true);
    try {
      const liveLogs = await adminDataService.fetchLiveCrawlerApiLogs();
      setCrawlerApiLogs(liveLogs);
      onShowToast(t('admOpsAExt.cr_toastApiLogsRefreshed'), '', 'success');
    } catch {
      onShowToast(t('admOpsAExt.cr_toastApiLogsRefreshErr'), '', 'error');
    } finally {
      setIsLoadingApiLogs(false);
    }
  };

  const getApiSnippet = (lang: 'python' | 'curl' | 'nodejs') =>
    buildCrawlerApiSnippet({ lang, apiKey: crawlerApiConfig.apiKey, t });

  return (
    <div className="space-y-6">
      <CrawlerHeaderAndSnapshots ctx={{ d1QuotaInfo, fetchSnapshots, fetchSyncStatus, formatNumber, games, handleCreateSnapshot, handleRestoreSnapshot, isCheckingSync, isCreatingSnapshot, isLoading, isMismatch, isOfflineFallback, isRestoringSnapshot, isShowSnapshotsModal, loadData, localeTag, pendingCodes, pendingGames, setIsAddSourceOpen, setIsQuickIngestOpen, setIsShowSnapshotsModal, snapshots, stats, syncStatus, t }} />

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-800 pb-2">
        <button
          onClick={() => setActiveTab('pending')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'pending'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Clock className="w-4 h-4" />
          {t('admOpsAExt.cr_tabPendingCodes')}
          {stats.totalPending > 0 && (
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-500 text-slate-950">
              {stats.totalPending}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('games_pending')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'games_pending'
              ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-md shadow-emerald-600/20 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Smartphone className="w-4 h-4 text-emerald-400" />
          <span>{t('admOpsAExt.cr_tabPendingGames')}</span>
          {pendingGames.length > 0 ? (
            <span className="px-2 py-0.5 rounded-full text-xs font-bold bg-emerald-500 text-slate-950 animate-pulse">
              {pendingGames.length}
            </span>
          ) : (
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-medium bg-slate-800 text-slate-400">
              0
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('sources')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'sources'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Sliders className="w-4 h-4" />
          {t('admOpsAExt.cr_tabSources', { count: sources.length })}
        </button>

        <button
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'logs'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <FileText className="w-4 h-4" />
          {t('admOpsAExt.cr_tabLogs', { count: logs.length })}
        </button>

        <button
          onClick={() => setActiveTab('scoring')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all ${
            activeTab === 'scoring'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <HelpCircle className="w-4 h-4" />
          {t('admOpsAExt.cr_tabScoring')}
        </button>


        <button
          onClick={() => setActiveTab('trash')}
          className={'px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ' + (
            activeTab === 'trash'
              ? 'bg-gradient-to-r from-rose-600 to-red-600 text-white shadow-md shadow-rose-600/25 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          )}
        >
          <Trash2 className="w-4 h-4 text-rose-400" />
          <span>{t('admOpsAExt.cr_tabTrash')}</span>
          {tombstonesCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-300 border border-rose-500/30">
              {tombstonesCount}
            </span>
          )}
        </button>

        <button
          onClick={() => setActiveTab('api')}
          className={`px-4 py-2.5 rounded-xl font-medium text-sm flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'api'
              ? 'bg-gradient-to-r from-purple-600 via-indigo-600 to-blue-600 text-white shadow-md shadow-purple-600/25 font-semibold'
              : 'text-slate-400 hover:text-white hover:bg-slate-800/60'
          }`}
        >
          <Code className="w-4 h-4 text-purple-400" />
          <span>{t('admOpsAExt.cr_tabApi')}</span>
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
            REST v1
          </span>
        </button>
      </div>

      {/* TAB 1: PENDING CODES MODERATION */}
      {activeTab === 'pending' && (
        <div className="space-y-3">
          {/* Action & Filter Toolbar */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 sm:p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <div className="relative flex-1 min-w-[220px] max-w-md">
                <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('admOpsAExt.cr_pendingSearchPlaceholder')}
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-indigo-500 placeholder-slate-500"
                />
              </div>

              {/* Source Filter Dropdown */}
              <select
                value={pendingSourceFilter}
                onChange={(e) => setPendingSourceFilter(e.target.value)}
                className={`border rounded-xl px-3 py-1.5 text-xs sm:text-sm focus:outline-none cursor-pointer transition-colors ${
                  pendingSourceFilter !== 'ALL'
                    ? 'bg-indigo-950/80 border-indigo-500 text-indigo-200 font-semibold shadow-sm shadow-indigo-500/20'
                    : 'bg-slate-950 border-slate-800 text-slate-200 focus:border-indigo-500'
                }`}
                title={t('admOpsAExt.cr_pendingSrcFilterTitle')}
              >
                <option value="ALL">{t('admOpsAExt.cr_pendingAllSources', { count: pendingCodes.length })}</option>
                {availablePendingSources.map((s) => (
                  <option key={s.key} value={s.key}>
                    {s.label} ({t('admOpsAExt.cr_codesUnit', { count: s.count })})
                  </option>
                ))}
              </select>

              {/* Tier Filter Dropdown */}
              <select
                value={tierFilter}
                onChange={(e) => setTierFilter(e.target.value as any)}
                className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-indigo-500 cursor-pointer"
              >
                <option value="ALL">{t('admOpsAExt.cr_pendingAllTiers', { count: pendingCodes.length })}</option>
                <option value="TIER_2">{t('admOpsAExt.cr_pendingTier2Opt', { count: stats.tier2Count })}</option>
                <option value="TIER_3">{t('admOpsAExt.cr_pendingTier3Opt', { count: stats.tier3Count })}</option>
                <option value="TIER_4">{t('admOpsAExt.cr_pendingTier4Opt', { count: stats.tier4Count })}</option>
              </select>

              {/* Nút Dọn Mã Rác Thông Minh */}
              {pendingCodes.some(isJunkCrawlerCode) && (
                <button
                  type="button"
                  disabled={isProcessingSourceAction}
                  onClick={handleCleanAllJunkCodes}
                  className="px-3 py-1.5 rounded-xl border border-rose-500/40 bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 hover:text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer disabled:opacity-40"
                  title={t('admOpsAExt.cr_btnCleanJunkTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5 text-rose-400" />
                  <span>{t('admOpsAExt.cr_btnCleanJunk', { count: pendingCodes.filter(isJunkCrawlerCode).length })}</span>
                </button>
              )}

              <span className="text-xs text-slate-400 hidden xl:inline-block">
                {t('admOpsAExt.cr_matchedCodesCount', { filtered: filteredCodes.length, total: pendingCodes.length })}
              </span>
            </div>

            {/* Bulk Action Controls */}
            {selectedIds.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 bg-indigo-950/50 border border-indigo-500/30 px-3 py-1.5 rounded-xl">
                <span className="text-xs text-indigo-300 font-medium">
                  {t('admOpsAExt.cr_selectedCodesCount', { count: selectedIds.length })}
                </span>
                {selectedIds.length < filteredCodes.length && (
                  <button
                    onClick={() => setSelectedIds(filteredCodes.map((c) => c.id))}
                    className="text-[11px] text-indigo-400 hover:text-indigo-200 underline font-medium cursor-pointer"
                  >
                    {t('admOpsAExt.cr_btnSelectAllCount', { count: filteredCodes.length })}
                  </button>
                )}
                <button
                  onClick={() => setSelectedIds([])}
                  className="text-[11px] text-slate-400 hover:text-white cursor-pointer px-1"
                >
                  {t('admOpsAExt.cr_btnDeselect')}
                </button>
                <button
                  onClick={handleBulkApprove}
                  className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  {t('admOpsAExt.cr_btnBulkApprove')}
                </button>
                <button
                  onClick={handleBulkReject}
                  className="px-2.5 py-1 rounded-lg bg-rose-600/80 hover:bg-rose-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  {t('admOpsAExt.cr_btnBulkReject')}
                </button>
              </div>
            )}
          </div>

          {/* Active Source Filter Banner with 1-Click Approve/Reject All By Source */}
          {pendingSourceFilter !== 'ALL' && (
            <div className="bg-gradient-to-r from-indigo-950/90 via-slate-900 to-indigo-950/90 border border-indigo-500/40 rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 shadow-lg shadow-indigo-950/30">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-lg bg-indigo-600/20 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0">
                  <Filter className="w-4 h-4" />
                </div>
                <div>
                  <div className="text-xs text-slate-400">{t('admOpsAExt.cr_filteringBySource')}</div>
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <span>
                      {availablePendingSources.find((s) => s.key === pendingSourceFilter)?.label || pendingSourceFilter}
                    </span>
                    <span className="px-2 py-0.5 rounded-full text-xs font-semibold bg-indigo-500/20 text-indigo-300 border border-indigo-500/30">
                      {t('admOpsAExt.cr_codesUnit', { count: filteredCodes.length })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  disabled={isProcessingSourceAction || filteredCodes.length === 0}
                  onClick={() => handleApproveAllBySource()}
                  className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-emerald-950/40 active:scale-95 transition-all cursor-pointer"
                  title={t('admOpsAExt.cr_btnApproveAllSrcTitle')}
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_btnApproveAllSrc', { count: filteredCodes.length })}</span>
                </button>
                <button
                  type="button"
                  disabled={isProcessingSourceAction || filteredCodes.length === 0}
                  onClick={() => handleRejectAllBySource()}
                  className="px-3 py-1.5 rounded-lg bg-rose-600/80 hover:bg-rose-500 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-rose-950/40 active:scale-95 transition-all cursor-pointer"
                  title={t('admOpsAExt.cr_btnRejectAllSrcTitle')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_btnRejectAllSrc', { count: filteredCodes.length })}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setPendingSourceFilter('ALL')}
                  className="px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium transition-all cursor-pointer"
                >
                  {t('admOpsAExt.cr_btnClearFilter')}
                </button>
              </div>
            </div>
          )}

          {/* Table of Pending Codes */}
          {filteredCodes.length === 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-12 text-center">
              <div className="w-16 h-16 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-400 flex items-center justify-center mx-auto mb-4">
                <CheckCircle2 className="w-8 h-8" />
              </div>
              <h3 className="text-lg font-semibold text-white">{t('admOpsAExt.cr_emptyQueueTitle')}</h3>
              <p className="text-slate-400 text-sm max-w-md mx-auto mt-1">
                {t('admOpsAExt.cr_emptyQueueDesc')}
              </p>
            </div>
          ) : (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-xl">
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950 text-slate-400 text-[11px] uppercase font-semibold border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-2 w-[4%] text-center">
                        <input
                          type="checkbox"
                          checked={
                            paginatedCodes.length > 0 &&
                            paginatedCodes.every((c) => selectedIds.includes(c.id))
                          }
                          onChange={(e) => {
                            const pageIds = paginatedCodes.map((c) => c.id);
                            if (e.target.checked) {
                              setSelectedIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                            } else {
                              setSelectedIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                            }
                          }}
                          className="rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                      </th>
                      <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_thScore')}</th>
                      <th className="py-2.5 px-2 w-[16%]">{t('admOpsAExt.cr_thCode')}</th>
                      <th className="py-2.5 px-2 w-[17%]">{t('admOpsAExt.cr_thGame')}</th>
                      <th className="py-2.5 px-2 w-[18%]">{t('admOpsAExt.cr_thRewards')}</th>
                      <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_thSource')}</th>
                      <th className="py-2.5 px-2 w-[17%] text-right">
                        {t('admOpsAExt.common_actions')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60">
                    {paginatedCodes.map((item) => {
                      const matchedGame = games.find(
                        (g) => g.slug === item.gameSlug || g.id === item.gameId || (g.name && g.name.toLowerCase() === item.gameName?.toLowerCase())
                      );
                      return (
                        <tr key={item.id} className="group hover:bg-slate-800/40 transition-colors">
                          <td className="py-2.5 px-3 text-center">
                            <input
                              type="checkbox"
                              checked={selectedIds.includes(item.id)}
                              onChange={(e) => {
                                if (e.target.checked) setSelectedIds((prev) => [...prev, item.id]);
                                else setSelectedIds((prev) => prev.filter((id) => id !== item.id));
                              }}
                              className="rounded border-slate-700 bg-slate-900 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                            />
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="space-y-0.5">
                              {getTierBadge(item.tier, item.score)}
                              {item.isConflicted && (
                                <div>
                                  <span className="inline-block text-[9px] bg-amber-500/20 text-amber-300 border border-amber-500/30 px-1.5 py-0.5 rounded font-medium" title={item.conflictNote || t('admOpsAExt.cr_badgeConflictTitle')}>
                                    {t('admOpsAExt.cr_badgeConflict')}
                                  </span>
                                </div>
                              )}
                              {item.isStaleSource && (
                                <div>
                                  <span className="inline-block text-[9px] bg-slate-800 text-slate-400 border border-slate-700 px-1.5 py-0.5 rounded font-medium">
                                    {t('admOpsAExt.cr_badgeStale')}
                                  </span>
                                </div>
                              )}
                              {Boolean(item.crossCheckCount && item.crossCheckCount >= 2) && (
                                <div>
                                  <span className="inline-block text-[9px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 px-1.5 py-0.5 rounded font-medium" title={item.crossCheckSources?.join(', ')}>
                                    {t('admOpsAExt.cr_badgeCrossCheck', { count: item.crossCheckCount })}
                                  </span>
                                </div>
                              )}
                              {isJunkCrawlerCode(item) && (
                                <div>
                                  <span className="inline-block text-[9px] bg-rose-500/20 text-rose-300 border border-rose-500/30 px-1.5 py-0.5 rounded font-medium">
                                    {t('admOpsAExt.cr_badgeSuspectedJunk')}
                                  </span>
                                </div>
                              )}
                              <div className="text-[10px] text-slate-400 truncate max-w-[120px]" title={(item.scoreReasons || item.reasons)?.join(', ')}>
                                {(item.scoreReasons || item.reasons)?.[0] || t('admOpsAExt.cr_reasonNeedCheck')}
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className="font-mono font-bold text-amber-300 text-xs sm:text-sm bg-amber-950/40 px-2 py-0.5 rounded border border-amber-500/20 truncate select-all"
                                title={item.code}
                              >
                                {item.code}
                              </span>
                              <button
                                onClick={() => copyToClipboard(item.code)}
                                className="text-slate-500 hover:text-slate-200 p-1 rounded hover:bg-slate-800/60 transition-colors shrink-0 cursor-pointer"
                                title={t('admOpsAExt.cr_btnCopyCodeTitle')}
                              >
                                <Copy className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="flex items-center gap-2 min-w-0" title={item.gameName}>
                              {matchedGame?.icon_url ? (
                                <img
                                  src={matchedGame.icon_url}
                                  alt={item.gameName}
                                  className="w-6 h-6 rounded-md object-cover shrink-0 border border-slate-700 bg-slate-800"
                                  onError={(e) => {
                                    (e.currentTarget as HTMLElement).style.display = 'none';
                                  }}
                                />
                              ) : (
                                <div className="w-6 h-6 rounded-md bg-indigo-950/60 border border-indigo-500/30 text-indigo-400 flex items-center justify-center shrink-0 text-[10px] font-bold">
                                  {(item.gameName || 'G').charAt(0).toUpperCase()}
                                </div>
                              )}
                              <span className="text-xs font-medium text-slate-200 truncate">
                                {item.gameName}
                              </span>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="min-w-0">
                              <div className="text-xs text-slate-300 truncate" title={item.rewards || t('admOpsAExt.cr_rewardNotUpdated')}>
                                {item.rewards || t('admOpsAExt.cr_rewardDefault')}
                              </div>
                              <div className="text-[10px] text-slate-500 mt-0.5 flex items-center gap-1 font-mono">
                                <Clock className="w-2.5 h-2.5 text-slate-500" />
                                <span>{t('admOpsAExt.cr_expPrefix', { date: item.expiresAt || t('admOpsAExt.cr_expUnknown') })}</span>
                              </div>
                            </div>
                          </td>
                          <td className="py-2.5 px-3">
                            {(() => {
                              const sourceInfo = getCrawlerSourceInfo(item, t('admOpsAExt.common_other'));
                              const isCurrentFilter = pendingSourceFilter === sourceInfo.key;
                              return (
                                <div className="flex flex-col gap-0.5 min-w-0">
                                  <div className="flex items-center gap-1 text-xs text-slate-400 min-w-0">
                                    <div className="shrink-0">{getSourceIcon(item.sourceType)}</div>
                                    <button
                                      type="button"
                                      onClick={() => setPendingSourceFilter(isCurrentFilter ? 'ALL' : sourceInfo.key)}
                                      className={`truncate text-[11px] text-left transition-colors cursor-pointer ${
                                        isCurrentFilter
                                          ? 'text-indigo-300 font-bold underline'
                                          : 'hover:text-indigo-300 hover:underline'
                                      }`}
                                      title={isCurrentFilter ? t('admOpsAExt.cr_clickClearFilter') : t('admOpsAExt.cr_clickFilterBySrc', { label: sourceInfo.label })}
                                    >
                                      {item.sourceName || sourceInfo.label}
                                    </button>
                                    {item.sourceUrl && (
                                      <a
                                        href={item.sourceUrl}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="text-slate-500 hover:text-indigo-400 shrink-0 p-0.5"
                                        title={t('admOpsAExt.cr_openSourceTitle')}
                                      >
                                        <ExternalLink className="w-3 h-3" />
                                      </a>
                                    )}
                                  </div>
                                  {item.extractionMethod && (
                                    <div>
                                      <span className="text-[9px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 border border-slate-700 font-mono">
                                        {item.extractionMethod === 'official_post' ? t('admOpsAExt.cr_extOfficial') : item.extractionMethod === 'table_list' ? t('admOpsAExt.cr_extTable') : t('admOpsAExt.cr_extContext')}
                                      </span>
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                          </td>
                          <td className="py-2.5 px-2 text-right">
                            <div className="flex items-center justify-end gap-1">
                              <button
                                onClick={() => handleApprove(item.id)}
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1 transition-all shadow-md shadow-emerald-950/40 active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnApproveOneTapTitle')}
                              >
                                <Check className="w-3 h-3" />
                                <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                              </button>
                              <button
                                onClick={() => handleOpenEdit(item)}
                                className="p-1.5 rounded-lg bg-indigo-600/20 hover:bg-indigo-600 text-indigo-300 hover:text-white border border-indigo-500/30 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnEditApproveTitle')}
                              >
                                <Edit className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => handleReject(item.id)}
                                className="p-1.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                                title={t('admOpsAExt.cr_btnRejectCodeTitle')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>

              {/* Phân Trang Cho Hàng Chờ Duyệt */}
              <div className="bg-slate-950 border-t border-slate-800 px-4 py-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                <div className="text-xs text-slate-400 flex items-center gap-2">
                  <span>
                    {t('admOpsAExt.cr_showingCodesRange', {
                      from: (pendingPage - 1) * pendingPerPage + 1,
                      to: Math.min(pendingPage * pendingPerPage, filteredCodes.length),
                      total: filteredCodes.length,
                    })}
                  </span>
                  <select
                    value={pendingPerPage}
                    onChange={(e) => {
                      setPendingPerPage(Number(e.target.value));
                      setPendingPage(1);
                    }}
                    className="bg-slate-900 border border-slate-800 rounded-lg px-2 py-1 text-xs text-slate-300 focus:outline-none focus:border-indigo-500 cursor-pointer"
                  >
                    <option value={15}>{t('admOpsAExt.cr_codesPerPage', { count: 15 })}</option>
                    <option value={20}>{t('admOpsAExt.cr_codesPerPage', { count: 20 })}</option>
                    <option value={50}>{t('admOpsAExt.cr_codesPerPage', { count: 50 })}</option>
                    <option value={100}>{t('admOpsAExt.cr_codesPerPage', { count: 100 })}</option>
                  </select>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    onClick={() => setPendingPage(1)}
                    disabled={pendingPage === 1}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors"
                  >
                    {t('admOpsAExt.cr_pageFirst')}
                  </button>
                  <button
                    onClick={() => setPendingPage((p) => Math.max(1, p - 1))}
                    disabled={pendingPage === 1}
                    className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors"
                    title={t('admOpsAExt.cr_pagePrev')}
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <span className="text-xs text-slate-300 px-2 font-mono">
                    {t('admOpsAExt.cr_pageOf', { page: pendingPage, total: totalPendingPages })}
                  </span>

                  <button
                    onClick={() => setPendingPage((p) => Math.min(totalPendingPages, p + 1))}
                    disabled={pendingPage === totalPendingPages}
                    className="p-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors"
                    title={t('admOpsAExt.cr_pageNext')}
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                  <button
                    onClick={() => setPendingPage(totalPendingPages)}
                    disabled={pendingPage === totalPendingPages}
                    className="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors"
                  >
                    {t('admOpsAExt.cr_pageLast')}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}


      <CrawlerSecondaryTabs ctx={{ activeTab, filteredSources, games, getSourceIcon, handleDeleteAllFilteredSources, handleQuickTestScrape, handleToggleAllFilteredSources, handleToggleSource, loadData, localeTag, logs, paginatedSources, setDeletingSourceId, setIsAddSourceOpen, setSourcePage, setSourceSearch, setSourceStatusFilter, setSourceTypeFilter, sourcePage, sourceSearch, sourceStatusFilter, sourceTypeFilter, sources, sourcesPerPage, t, totalSourcePages }} />

      {/* TAB 5: GOOGLE PLAY GAME MODERATION (PHƯƠNG ÁN B) */}
      {activeTab === 'games_pending' && (
        <div ref={gamesContainerRef} className="space-y-4">
          {/* Top Control Bar - Compact, Elegant & Responsive */}
          <div className="bg-slate-900/90 border border-emerald-500/30 rounded-2xl p-3.5 sm:p-4 shadow-lg shadow-emerald-950/10 space-y-3">
            {/* Row 1: Header title + Fast Scan Action Buttons */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-slate-800/80">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0">
                  <Smartphone className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h2 className="text-sm sm:text-base font-bold text-white tracking-tight">
                      {t('admOpsAExt.cr_gpHeaderTitle')}
                    </h2>
                    <span className="px-2 py-0.5 rounded-full text-[10px] sm:text-xs font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                      {t('admOpsAExt.cr_gpPendingBadge', { count: pendingGames.length })}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-400 mt-0.5">
                    {t('admOpsAExt.cr_gpHeaderSub')}
                  </p>
                </div>
              </div>

              {/* Fast Scan Action Buttons Group */}
              <div className="flex items-center gap-2 flex-wrap shrink-0">
                <button
                  type="button"
                  onClick={handleTriggerGooglePlayScan}
                  disabled={isScanningGooglePlay}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnScanGpTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningGooglePlay ? 'animate-spin' : ''}`} />
                  <span>{isScanningGooglePlay ? t('admOpsAExt.cr_gpBtnScanningGp') : t('admOpsAExt.cr_gpBtnScanGp')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerCodeMoiScan}
                  disabled={isScanningCodeMoi}
                  className="px-3 py-1.5 rounded-xl bg-purple-600 hover:bg-purple-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnScanCmTitle')}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningCodeMoi ? 'animate-spin' : ''}`} />
                  <span>{isScanningCodeMoi ? t('admOpsAExt.cr_gpBtnScanningCm') : t('admOpsAExt.cr_gpBtnScanCm')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleAutoPublishGamesWithCodes}
                  disabled={isAutoPublishing || isScanningGooglePlay || isScanningCodeMoi}
                  className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white font-medium text-xs flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer"
                  title={t('admOpsAExt.cr_gpBtnAutoPubTitle')}
                >
                  <Zap className={`w-3.5 h-3.5 ${isAutoPublishing ? 'animate-spin' : 'text-amber-200'}`} />
                  <span>{isAutoPublishing ? t('admOpsAExt.cr_gpBtnPublishing') : t('admOpsAExt.cr_gpBtnAutoPub')}</span>
                </button>
              </div>
            </div>

            {/* Row 2: Search Input with Dedicated Search Button, Publisher Filter & Compact Automation Switches */}
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              {/* Search Box + Button + Filter */}
              <div className="flex flex-wrap items-center gap-2 flex-1">
                <div className="relative flex-1 min-w-[200px] max-w-sm flex items-center">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none" />
                  <input
                    type="text"
                    value={gameSearchInput}
                    onChange={(e) => {
                      setGameSearchInput(e.target.value);
                      if (!e.target.value.trim() && gameSearchQuery) {
                        setGameSearchQuery('');
                        setGamePage(1);
                      }
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        if (e.isComposing || e.keyCode === 229) return;
                        handleApplyGameSearch();
                      }
                    }}
                    placeholder={t('admOpsAExt.cr_gpSearchPlaceholder')}
                    className="w-full bg-slate-950 border border-slate-800 focus:border-emerald-500 rounded-xl pl-9 pr-8 py-1.5 text-xs sm:text-sm text-slate-200 placeholder-slate-500 focus:outline-none transition-colors"
                  />
                  {gameSearchInput && (
                    <button
                      type="button"
                      onClick={handleClearGameSearch}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white p-0.5 cursor-pointer"
                      title={t('admOpsAExt.cr_gpClearSearchTitle')}
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                {/* Dedicated Search Button */}
                <button
                  type="button"
                  onClick={handleApplyGameSearch}
                  className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-medium text-xs sm:text-sm flex items-center gap-1.5 transition-all shadow-sm active:scale-95 cursor-pointer shrink-0"
                  title={t('admOpsAExt.cr_gpBtnSearchTitle')}
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_gpBtnSearch')}</span>
                </button>

                {/* Publisher Filter */}
                <select
                  value={gamePublisherFilter}
                  onChange={(e) => {
                    setGamePublisherFilter(e.target.value);
                    setGamePage(1);
                  }}
                  className="bg-slate-950 border border-slate-800 rounded-xl px-3 py-1.5 text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer"
                >
                  <option value="ALL">{t('admOpsAExt.cr_gpFilterAllPub')}</option>
                  <option value="CodeMoi">{t('admOpsAExt.cr_gpFilterCodeMoi')}</option>
                  <option value="GooglePlay">{t('admOpsAExt.cr_gpFilterGooglePlay')}</option>
                  <option value="VNG">VNG Corporation</option>
                  <option value="Garena">Garena</option>
                  <option value="SohaGame">SohaGame</option>
                  <option value="Funtap">Funtap</option>
                  <option value="Gamota">Gamota</option>
                  <option value="Gosu">GOSU</option>
                  <option value="VTC">VTC Mobile</option>
                  <option value="VPlay">VPlay</option>
                  <option value="JoyGames">JoyGames</option>
                  <option value="Gzone">Gzone</option>
                  <option value="DigiGames">DigiGames</option>
                  <option value="Dzogame">Dzogame</option>
                </select>

                {/* View Mode Toggle: Danh Sách / Lưới Thẻ */}
                <div className="flex items-center bg-slate-950 border border-slate-800 rounded-xl p-0.5 shadow-inner">
                  <button
                    type="button"
                    onClick={() => setGameViewMode('list')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      gameViewMode === 'list'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={t('admOpsAExt.cr_gpViewListTitle')}
                  >
                    <LayoutList className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpViewList')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setGameViewMode('grid')}
                    className={`flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                      gameViewMode === 'grid'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                    title={t('admOpsAExt.cr_gpViewGridTitle')}
                  >
                    <LayoutGrid className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpViewGrid')}</span>
                  </button>
                </div>

                {/* Page Size Selector */}
                <div className="flex items-center gap-1.5 text-xs text-slate-400">
                  <select
                    value={gamePageSize}
                    onChange={(e) => {
                      setGamePageSize(Number(e.target.value));
                      setGamePage(1);
                    }}
                    className="bg-slate-950 border border-slate-800 rounded-xl px-2.5 py-1.5 text-xs text-slate-200 focus:outline-none focus:border-emerald-500 cursor-pointer font-medium"
                    title={t('admOpsAExt.cr_gpPageSizeTitle')}
                  >
                    <option value={20}>{t('admOpsAExt.cr_gpPerPage', { count: 20 })}</option>
                    <option value={50}>{t('admOpsAExt.cr_gpPerPage', { count: 50 })}</option>
                    <option value={100}>{t('admOpsAExt.cr_gpPerPage', { count: 100 })}</option>
                    <option value={9999}>{t('admOpsAExt.cr_gpPerPageAll', { count: filteredPendingGames.length })}</option>
                  </select>
                </div>

                <span className="text-xs text-slate-400 whitespace-nowrap hidden sm:inline">
                  {t('admOpsAExt.cr_gpTotalFiltered', { filtered: filteredPendingGames.length, total: pendingGames.length })}
                </span>
              </div>

              {/* Compact Automation Switches */}
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={handleToggleAutoPublish}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    autoPublishConfig.enabled
                      ? 'bg-emerald-950/60 border-emerald-500/40 text-emerald-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                  title={t('admOpsAExt.cr_gpSwitchAutoPubTitle')}
                >
                  <span className={`w-2 h-2 rounded-full ${autoPublishConfig.enabled ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                  <span>{t('admOpsAExt.cr_gpSwitchAutoPub')}: <strong>{autoPublishConfig.enabled ? t('admOpsAExt.cr_stateOn') : t('admOpsAExt.cr_stateOff')}</strong></span>
                </button>

                <button
                  type="button"
                  onClick={handleToggleAutoPublishWhenHasCodes}
                  className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border text-xs font-medium transition-all cursor-pointer ${
                    autoPublishConfig.autoPublishWhenHasCodes !== false
                      ? 'bg-amber-950/60 border-amber-500/40 text-amber-300'
                      : 'bg-slate-950 border-slate-800 text-slate-400 hover:text-slate-300'
                  }`}
                  title={t('admOpsAExt.cr_gpSwitchHasCodeTitle')}
                >
                  <span className={`w-2 h-2 rounded-full ${autoPublishConfig.autoPublishWhenHasCodes !== false ? 'bg-amber-400' : 'bg-slate-600'}`} />
                  <span>{t('admOpsAExt.cr_gpSwitchHasCode')}: <strong>{autoPublishConfig.autoPublishWhenHasCodes !== false ? t('admOpsAExt.cr_stateOn') : t('admOpsAExt.cr_stateOff')}</strong></span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAddPendingGameOpen(true)}
                  className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-semibold shadow-sm transition-all active:scale-95 cursor-pointer ml-auto"
                  title={t('admOpsAExt.cr_gpBtnAddManualTitle')}
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('admOpsAExt.cr_gpBtnAddManual')}</span>
                </button>
              </div>
            </div>

            {/* Bulk Selection Bar (Ghim cố định khi cuộn để duyệt / bỏ qua hàng loạt tức thì) */}
            {selectedGameIds.length > 0 && (
              <div className="pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2 flex-wrap sticky top-2 z-30 bg-slate-900/95 backdrop-blur-md p-2.5 rounded-xl border border-emerald-500/40 shadow-xl shadow-emerald-950/30">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-emerald-300 font-medium">
                    {t('admOpsAExt.cr_gpSelectedCount', { count: selectedGameIds.length })}
                  </span>
                  <button
                    type="button"
                    onClick={handleBulkApproveGames}
                    className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1 transition-all shadow-sm active:scale-95 cursor-pointer"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.cr_gpBtnBulkApprove')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleBulkRejectGames}
                    className="px-2 py-1 rounded-lg bg-rose-600/30 hover:bg-rose-600/50 text-rose-300 text-xs font-medium flex items-center gap-1 transition-all active:scale-95 cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>{t('admOpsAExt.cr_gpBtnDismiss')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const pageIds = paginatedPendingGames.map((g) => g.id);
                      const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedGameIds.includes(id));
                      if (allSelected) {
                        setSelectedGameIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                      } else {
                        setSelectedGameIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                      }
                    }}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs text-slate-300 font-medium flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    {paginatedPendingGames.length > 0 && paginatedPendingGames.every((g) => selectedGameIds.includes(g.id)) ? (
                      <CheckSquare className="w-3.5 h-3.5 text-emerald-400" />
                    ) : (
                      <Square className="w-3.5 h-3.5" />
                    )}
                    <span>{t('admOpsAExt.cr_gpBtnSelectPage', { count: paginatedPendingGames.length })}</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedGameIds([])}
                  className="text-xs text-slate-400 hover:text-white cursor-pointer"
                >
                  {t('admOpsAExt.cr_gpBtnClearSelection')}
                </button>
              </div>
            )}
          </div>

          {/* Pending Games List & Pagination */}
          {filteredPendingGames.length === 0 && pendingGames.length > 0 ? (
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
              <div className="w-12 h-12 rounded-full bg-slate-800 text-slate-400 flex items-center justify-center mx-auto">
                <Search className="w-6 h-6" />
              </div>
              <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_gpNotFoundTitle')}</h3>
              <p className="text-slate-400 text-xs max-w-sm mx-auto">
                {t('admOpsAExt.cr_gpNotFoundDesc')}
              </p>
              <button
                type="button"
                onClick={handleClearGameSearch}
                className="px-3.5 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-200 font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
                <span>{t('admOpsAExt.cr_gpBtnClearSearch')}</span>
              </button>
            </div>
          ) : paginatedPendingGames.length > 0 ? (
            <div className="space-y-4">
              {/* CHẾ ĐỘ 1: DẠNG DANH SÁCH (BẢNG TRỰC QUAN, RÕ NGÀY PHÁT HÀNH) */}
              {gameViewMode === 'list' ? (
                <div className="bg-slate-900 border border-slate-800 rounded-2xl overflow-hidden shadow-lg">
                  <div className="w-full overflow-x-hidden">
                    <table className="table-fixed w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-800 bg-slate-950/90 text-slate-400 font-semibold uppercase tracking-wider text-[10px]">
                          <th className="py-2.5 px-1.5 w-[4%] text-center">
                            <button
                              type="button"
                              onClick={() => {
                                const pageIds = paginatedPendingGames.map((g) => g.id);
                                const allSelected = pageIds.length > 0 && pageIds.every((id) => selectedGameIds.includes(id));
                                if (allSelected) {
                                  setSelectedGameIds((prev) => prev.filter((id) => !pageIds.includes(id)));
                                } else {
                                  setSelectedGameIds((prev) => Array.from(new Set([...prev, ...pageIds])));
                                }
                              }}
                              className="text-slate-500 hover:text-emerald-400 cursor-pointer"
                              title={t('admOpsAExt.cr_gpToggleSelectPageTitle')}
                            >
                              {paginatedPendingGames.length > 0 && paginatedPendingGames.every((g) => selectedGameIds.includes(g.id)) ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>
                          </th>
                          <th className="py-2.5 px-1 w-[6%] text-center">Logo</th>
                          <th className="py-2.5 px-2 w-[22%]">{t('admOpsAExt.cr_gpThName')}</th>
                          <th className="py-2.5 px-2 w-[13%] text-amber-300">
                            <div className="flex items-center gap-1 font-bold truncate">
                              <Calendar className="w-3 h-3 text-amber-400 shrink-0" />
                              <span className="truncate">{t('admOpsAExt.cr_gpThRelease')}</span>
                            </div>
                          </th>
                          <th className="py-2.5 px-2 w-[14%]">{t('admOpsAExt.cr_gpThPubSrc')}</th>
                          <th className="py-2.5 px-2 w-[12%]">{t('admOpsAExt.cr_gpThGenre')}</th>
                          <th className="py-2.5 px-1.5 w-[9%] text-center">Giftcode</th>
                          <th className="py-2.5 px-2 w-[20%] text-right">
                            {t('admOpsAExt.common_actions')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/60">
                        {paginatedPendingGames.map((game) => {
                          const isSelected = selectedGameIds.includes(game.id);
                          const isFromCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
                          const dateInfo = formatReleaseDateDisplay(game, localeTag, {
                            unknown: t('admOpsAExt.cr_unknown'),
                            officialRelease: t('admOpsAExt.cr_officialRelease'),
                          });

                          return (
                            <tr
                              key={game.id}
                              className={`group/row transition-colors hover:bg-slate-800/40 ${
                                isSelected ? 'bg-emerald-950/20' : ''
                              }`}
                            >
                              {/* Select Checkbox */}
                              <td className="py-3 px-3 text-center align-middle">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSelectedGameIds((prev) =>
                                      isSelected ? prev.filter((id) => id !== game.id) : [...prev, game.id]
                                    );
                                  }}
                                  className="text-slate-500 hover:text-emerald-400 cursor-pointer"
                                >
                                  {isSelected ? (
                                    <CheckSquare className="w-4 h-4 text-emerald-400" />
                                  ) : (
                                    <Square className="w-4 h-4" />
                                  )}
                                </button>
                              </td>

                              {/* Logo with safe fallback & edit overlay */}
                              <td className="py-2.5 px-1.5 text-center align-middle">
                                <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/60 mx-auto relative group/icon shrink-0 shadow-sm">
                                  <img
                                    src={
                                      game.missing_icon || (!game.iconUrl && !game.localIconPath)
                                        ? `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%23f43f5e" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`
                                        : (game.localIconPath && game.localIconPath.startsWith('/')
                                            ? game.localIconPath
                                            : (game.iconUrl || `/game_icons/${game.slug}.webp`))
                                    }
                                    alt={cleanGameTitle(game.name)}
                                    referrerPolicy="no-referrer"
                                    loading="lazy"
                                    className="w-full h-full object-cover"
                                    onError={(e: any) => {
                                      const el = e.currentTarget;
                                      const stage = Number(el.dataset.stage || '0');
                                      if (stage === 0 && game.iconUrl && !game.missing_icon) {
                                        el.dataset.stage = '1';
                                        el.src = `/api/game-icon?slug=${game.slug}&url=${encodeURIComponent(game.iconUrl)}`;
                                        return;
                                      }
                                      if (stage <= 1 && game.iconUrl && game.iconUrl.startsWith('http')) {
                                        el.dataset.stage = '2';
                                        el.src = game.iconUrl;
                                        return;
                                      }
                                      el.src = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%2334d399" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`;
                                    }}
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleEditGameLogo(game.id)}
                                    className="absolute inset-0 bg-black/60 opacity-0 group-hover/icon:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                                    title={t('admOpsAExt.cr_gpChangeLogoTitle')}
                                  >
                                    <Edit className="w-3.5 h-3.5 text-emerald-400" />
                                  </button>
                                </div>
                              </td>

                              {/* Game Title & Links */}
                              <td className="py-2 px-3 align-middle">
                                <div className="flex items-center gap-1.5 flex-wrap">
                                  <span className="font-bold text-white text-xs hover:text-emerald-300 transition-colors leading-snug">
                                    {cleanGameTitle(game.name)}
                                  </span>
                                  {isFromCodeMoi ? (
                                    <a
                                      href={game.sourceUrl || `https://codemoi.net/games/${game.slug}/`}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-slate-400 hover:text-purple-400 inline-flex items-center shrink-0"
                                      title={t('admOpsAExt.cr_gpOpenCodeMoiTitle')}
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  ) : (
                                    <a
                                      href={game.playStoreUrl || (game.packageId ? `https://play.google.com/store/apps/details?id=${game.packageId}` : '#')}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="text-slate-400 hover:text-emerald-400 inline-flex items-center shrink-0"
                                      title={t('admOpsAExt.cr_gpOpenPlayStoreTitle')}
                                    >
                                      <ExternalLink className="w-3.5 h-3.5" />
                                    </a>
                                  )}
                                </div>
                                <div className="text-[10px] text-slate-400 font-mono mt-0.5 flex items-center gap-1.5 flex-wrap">
                                  <span>slug: <strong className="text-slate-300">{game.slug}</strong></span>
                                  {game.packageId && <span className="text-slate-500 truncate max-w-[130px]">• {game.packageId}</span>}
                                </div>
                              </td>

                              {/* NGÀY PHÁT HÀNH — CỰC KỲ RÕ RÀNG */}
                              <td className="py-2 px-3 align-middle">
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex items-center gap-1">
                                    <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                                    <span className="font-bold text-amber-300 text-xs tracking-wide whitespace-nowrap">
                                      {dateInfo.formattedDate}
                                    </span>
                                  </div>
                                  {dateInfo.badgeText && (
                                    <span className="inline-block self-start px-1.5 py-0.2 rounded text-[9px] font-semibold bg-amber-500/20 text-amber-200 border border-amber-500/30 whitespace-nowrap">
                                      {dateInfo.badgeText}
                                    </span>
                                  )}
                                  {dateInfo.crawledDate && (
                                    <span className="text-[9px] text-slate-500 whitespace-nowrap">
                                      {t('admOpsAExt.cr_gpScannedPrefix', { date: dateInfo.crawledDate })}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* NPH & Nguồn */}
                              <td className="py-2 px-3 align-middle">
                                <div className="text-xs text-slate-200 font-semibold truncate max-w-[120px]" title={cleanGameTitle(game.developer || game.publisher)}>
                                  {cleanGameTitle(game.developer || game.publisher) || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}
                                </div>
                                <div className="flex items-center gap-1 mt-0.5 flex-wrap">
                                  {isFromCodeMoi ? (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                      🌐 CodeMoi
                                    </span>
                                  ) : (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                      📱 Google Play
                                    </span>
                                  )}
                                  {(game.missing_icon || (!game.iconUrl && !game.localIconPath)) && (
                                    <span className="px-1.5 py-0.2 rounded text-[9px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                      {t('admOpsAExt.cr_gpMissingIcon')}
                                    </span>
                                  )}
                                </div>
                              </td>

                              {/* Thể loại & Nền tảng */}
                              <td className="py-2 px-3 align-middle text-slate-300">
                                <div className="text-xs font-medium truncate max-w-[110px]" title={game.category || game.platform || t('admOpsAExt.cr_unknown')}>
                                  {game.category || game.platform || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}
                                </div>
                                {!isFromCodeMoi && (
                                  <div className="flex items-center gap-1 text-[10px] text-slate-400 mt-0.5">
                                    <span className="flex items-center text-amber-400 font-semibold gap-0.5">
                                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                      {game.rating || 4.8}
                                    </span>
                                    <span>•</span>
                                    <span>{game.installs || '50.000+'}</span>
                                  </div>
                                )}
                              </td>

                              {/* Giftcode Count */}
                              <td className="py-2 px-3 text-center align-middle">
                                {(game.activeCodesCount || 0) > 0 ? (
                                  <span className="inline-flex px-2 py-0.5 rounded-full text-[11px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 whitespace-nowrap shadow-sm shadow-emerald-950">
                                    🎁 {game.activeCodesCount} code
                                  </span>
                                ) : (
                                  <span className="text-slate-500 text-[10px] italic">{t('admOpsAExt.cr_gpNoCodes')}</span>
                                )}
                              </td>

                              {/* Action Buttons: Rule 9 Single-Screen First */}
                              <td className="py-2 px-2 text-right align-middle">
                                <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                                  <button
                                    type="button"
                                    onClick={() => handleRejectGame(game.id)}
                                    className="px-2 py-1 rounded-lg bg-rose-950/40 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/50 text-[10px] font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-95 shrink-0"
                                    title={t('admOpsAExt.cr_gpDismissTitle')}
                                  >
                                    {t('admOpsAExt.cr_gpBtnDismiss')}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleEditGameLogo(game.id)}
                                    className="p-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-emerald-300 border border-slate-700/60 transition-colors cursor-pointer shrink-0"
                                    title={t('admOpsAExt.cr_gpEditLogoUrlTitle')}
                                  >
                                    <Edit className="w-3 h-3" />
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => handleApproveGame(game.id)}
                                    className={`px-2 py-1 rounded-lg text-white text-[10px] font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                      (game.activeCodesCount || 0) > 0
                                        ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 shadow-amber-950/30 ring-1 ring-amber-400/40'
                                        : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-950/30'
                                    }`}
                                    title={(game.activeCodesCount || 0) > 0 ? t('admOpsAExt.cr_gpPublishNowTitle') : t('admOpsAExt.cr_gpApproveTitle')}
                                  >
                                    {(game.activeCodesCount || 0) > 0 ? (
                                      <>
                                        <Zap className="w-3 h-3 text-amber-200 fill-amber-300" />
                                        <span>{t('admOpsAExt.cr_gpBtnPublishNow')}</span>
                                      </>
                                    ) : (
                                      <>
                                        <CheckCircle2 className="w-3 h-3" />
                                        <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                                      </>
                                    )}
                                  </button>
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                /* CHẾ ĐỘ 2: LƯỚI THẺ (GRID VIEW NÂNG CẤP KÈM BANNER NGÀY PHÁT HÀNH) */
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                  {paginatedPendingGames.map((game) => {
                    const isSelected = selectedGameIds.includes(game.id);
                    const isFromCodeMoi = game.sourceType === 'codemoi' || (game.sourceUrl && game.sourceUrl.includes('codemoi.net'));
                    const dateInfo = formatReleaseDateDisplay(game, localeTag, {
                      unknown: t('admOpsAExt.cr_unknown'),
                      officialRelease: t('admOpsAExt.cr_officialRelease'),
                    });

                    return (
                      <div
                        key={game.id}
                        className={`bg-slate-900 border rounded-2xl p-3.5 sm:p-4 transition-all hover:border-emerald-500/50 flex flex-col justify-between ${
                          isSelected
                            ? 'border-emerald-500/80 bg-emerald-950/10 shadow-lg shadow-emerald-950/20'
                            : 'border-slate-800'
                        }`}
                      >
                        <div>
                          {/* Card Header: Select Checkbox, Game Icon, Name, Developer */}
                          <div className="flex items-start gap-2.5">
                            {/* Select Checkbox */}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedGameIds((prev) =>
                                  isSelected ? prev.filter((id) => id !== game.id) : [...prev, game.id]
                                );
                              }}
                              className="mt-0.5 text-slate-500 hover:text-emerald-400 cursor-pointer"
                            >
                              {isSelected ? (
                                <CheckSquare className="w-4 h-4 text-emerald-400" />
                              ) : (
                                <Square className="w-4 h-4" />
                              )}
                            </button>

                            {/* Game Icon */}
                            <div className="w-13 h-13 rounded-xl overflow-hidden bg-slate-950 border border-slate-700/60 shrink-0 shadow-md relative group/icon">
                              <img
                                src={
                                  game.missing_icon || (!game.iconUrl && !game.localIconPath)
                                    ? `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%23f43f5e" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`
                                    : (game.localIconPath && game.localIconPath.startsWith('/')
                                        ? game.localIconPath
                                        : (game.iconUrl || `/game_icons/${game.slug}.webp`))
                                }
                                alt={cleanGameTitle(game.name)}
                                referrerPolicy="no-referrer"
                                loading="lazy"
                                className="w-full h-full object-cover"
                                onError={(e: any) => {
                                  const el = e.currentTarget;
                                  const stage = Number(el.dataset.stage || '0');
                                  if (stage === 0 && game.iconUrl && !game.missing_icon) {
                                    el.dataset.stage = '1';
                                    el.src = `/api/game-icon?slug=${game.slug}&url=${encodeURIComponent(game.iconUrl)}`;
                                    return;
                                  }
                                  if (stage <= 1 && game.iconUrl && game.iconUrl.startsWith('http')) {
                                    el.dataset.stage = '2';
                                    el.src = game.iconUrl;
                                    return;
                                  }
                                  el.src = `data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="16" fill="%230f172a"/><rect x="2" y="2" width="60" height="60" rx="14" fill="none" stroke="%23334155" stroke-width="2"/><text x="50%" y="54%" font-family="sans-serif" font-size="20" font-weight="bold" fill="%2334d399" text-anchor="middle" dominant-baseline="middle">${encodeURIComponent((cleanGameTitle(game.name) || 'G').slice(0, 2).toUpperCase())}</text></svg>`;
                                }}
                              />
                              <button
                                type="button"
                                onClick={() => handleEditGameLogo(game.id)}
                                className="absolute inset-0 bg-black/60 opacity-0 group-hover/icon:opacity-100 flex items-center justify-center transition-opacity cursor-pointer text-white"
                                title={t('admOpsAExt.cr_gpChangeLogoTitle')}
                              >
                                <Edit className="w-3.5 h-3.5 text-emerald-400" />
                              </button>
                            </div>

                            {/* Title & Developer */}
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <h3 className="font-bold text-white text-sm truncate" title={cleanGameTitle(game.name)}>
                                  {cleanGameTitle(game.name)}
                                </h3>
                                {isFromCodeMoi ? (
                                  <a
                                    href={game.sourceUrl || `https://codemoi.net/games/${game.slug}/`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-400 hover:text-purple-400 shrink-0"
                                    title={t('admOpsAExt.cr_gpOpenCodeMoiTitle')}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                ) : (
                                  <a
                                    href={game.playStoreUrl || (game.packageId ? `https://play.google.com/store/apps/details?id=${game.packageId}` : '#')}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="text-slate-400 hover:text-emerald-400 shrink-0"
                                    title={t('admOpsAExt.cr_gpOpenPlayStoreTitle')}
                                  >
                                    <ExternalLink className="w-3.5 h-3.5" />
                                  </a>
                                )}
                              </div>

                              <div className="text-xs text-slate-400 truncate mt-0.5" title={cleanGameTitle(game.developer)}>
                                {t('admOpsAExt.cr_gpPubPrefix')}: <span className="text-slate-200 font-medium">{cleanGameTitle(game.developer) || <em className="text-slate-500 font-normal">{t('admOpsAExt.cr_unknown')}</em>}</span>
                              </div>

                              <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[11px] text-slate-400">
                                {(game.missing_icon || (!game.iconUrl && !game.localIconPath)) && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-rose-500/20 text-rose-300 border border-rose-500/40">
                                    {t('admOpsAExt.cr_gpMissingIcon')}
                                  </span>
                                )}
                                {isFromCodeMoi ? (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-purple-500/20 text-purple-300 border border-purple-500/30">
                                    🌐 CodeMoi
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                                    📱 Google Play
                                  </span>
                                )}
                                {(game.activeCodesCount || 0) > 0 && (
                                  <span className="px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/20 text-emerald-300 border border-emerald-500/40">
                                    🎁 {game.activeCodesCount} code
                                  </span>
                                )}
                                {!isFromCodeMoi && (
                                  <>
                                    <span className="flex items-center text-amber-400 font-semibold gap-0.5 text-[10px]">
                                      <Star className="w-2.5 h-2.5 fill-amber-400 text-amber-400" />
                                      {game.rating || 4.8}
                                    </span>
                                    <span>•</span>
                                    <span className="text-[10px]">{game.installs || '50.000+'}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          {/* Release Date Prominent Banner on Grid Card */}
                          <div className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-amber-950/40 border border-amber-500/30 text-amber-300 text-xs font-semibold mt-2.5 shadow-sm">
                            <Calendar className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                            <span>{t('admOpsAExt.cr_gpThRelease')}: <strong className="text-white">{dateInfo.formattedDate}</strong></span>
                            {dateInfo.badgeText && (
                              <span className="ml-auto text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/30 font-medium">
                                {dateInfo.badgeText}
                              </span>
                            )}
                          </div>

                          {/* Description */}
                          <p className="text-slate-400 text-xs mt-2.5 line-clamp-2 leading-relaxed">
                            {cleanGameTitle(game.description) || t('admOpsAExt.cr_gpDefaultDesc', { name: cleanGameTitle(game.name) })}
                          </p>
                        </div>

                        {/* Actions Toolbar */}
                        <div className="mt-3.5 pt-2.5 border-t border-slate-800/80 flex items-center justify-between gap-2">
                          <span className="text-[10px] text-slate-500 font-mono truncate max-w-[120px]">
                            {game.crawledAt ? new Date(game.crawledAt).toLocaleDateString(localeTag) : ''}
                          </span>

                          <div className="flex items-center gap-1.5 shrink-0 whitespace-nowrap">
                            <button
                              type="button"
                              onClick={() => handleRejectGame(game.id)}
                              className="px-2.5 py-1 rounded-lg bg-rose-950/40 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-800/50 text-xs font-semibold transition-all cursor-pointer whitespace-nowrap active:scale-95"
                              title={t('admOpsAExt.cr_gpDismissTitle')}
                            >
                              {t('admOpsAExt.cr_gpBtnDismiss')}
                            </button>

                            <button
                              type="button"
                              onClick={() => handleEditGameLogo(game.id)}
                              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-emerald-300 text-xs font-medium transition-colors cursor-pointer flex items-center border border-slate-700/60 shrink-0"
                              title={t('admOpsAExt.cr_gpEditLogoUrlTitle')}
                            >
                              <Edit className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => handleApproveGame(game.id)}
                              className={`px-3 py-1 rounded-xl text-white text-xs font-bold transition-all shadow-md active:scale-95 cursor-pointer flex items-center gap-1 whitespace-nowrap shrink-0 ${
                                (game.activeCodesCount || 0) > 0
                                  ? 'bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 shadow-amber-950/30 ring-1 ring-amber-400/50'
                                  : 'bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 shadow-emerald-950/30'
                              }`}
                            >
                              {(game.activeCodesCount || 0) > 0 ? (
                                <>
                                  <Zap className="w-3.5 h-3.5 text-amber-200 fill-amber-300" />
                                  <span>{t('admOpsAExt.cr_gpBtnPublishNow')}</span>
                                </>
                              ) : (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  <span>{t('admOpsAExt.cr_btnApproveShort')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}

              {/* Pagination Bar */}
              {totalGamePages > 1 && (
                <div className="bg-slate-900 border border-slate-800 rounded-xl p-3 flex flex-col sm:flex-row items-center justify-between gap-3">
                  <span className="text-xs text-slate-400">
                    {t('admOpsAExt.cr_gpPaginationSummary', {
                      from: (gamePage - 1) * gamePageSize + 1,
                      to: Math.min(gamePage * gamePageSize, filteredPendingGames.length),
                      total: filteredPendingGames.length,
                      page: gamePage,
                      totalPages: totalGamePages,
                    })}
                  </span>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage(1);
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === 1}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageFirstTitle')}
                    >
                      {t('admOpsAExt.cr_pageFirst')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage((p) => Math.max(1, p - 1));
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === 1}
                      className="p-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pagePrev')}
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>

                    {/* Page Numbers */}
                    <div className="flex items-center gap-1">
                      {generatePageNumbers(gamePage, totalGamePages).map((p, idx) => {
                        if (p === '...') {
                          return (
                            <span key={`dots-${idx}`} className="text-xs text-slate-500 px-1 select-none">
                              ...
                            </span>
                          );
                        }
                        const pageNum = Number(p);
                        const isActive = pageNum === gamePage;
                        return (
                          <button
                            key={`page-${pageNum}`}
                            type="button"
                            onClick={() => {
                              setGamePage(pageNum);
                              gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                            }}
                            className={`w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition-all cursor-pointer ${
                              isActive
                                ? 'bg-emerald-600 text-white shadow-sm shadow-emerald-500/30'
                                : 'bg-slate-950 hover:bg-slate-800 text-slate-300 border border-slate-800'
                            }`}
                          >
                            {pageNum}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setGamePage((p) => Math.min(totalGamePages, p + 1));
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === totalGamePages}
                      className="p-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageNext')}
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setGamePage(totalGamePages);
                        gamesContainerRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      }}
                      disabled={gamePage === totalGamePages}
                      className="px-2.5 py-1 rounded-lg bg-slate-950 hover:bg-slate-800 disabled:opacity-30 disabled:cursor-not-allowed text-xs text-slate-300 border border-slate-800 transition-colors cursor-pointer"
                      title={t('admOpsAExt.cr_pageLastTitle')}
                    >
                      {t('admOpsAExt.cr_pageLast')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* Empty State */
            <div className="bg-slate-900 border border-slate-800 rounded-2xl p-8 text-center space-y-3">
              <div className="w-14 h-14 rounded-full bg-emerald-500/10 text-emerald-400 flex items-center justify-center mx-auto border border-emerald-500/20">
                <CheckCircle2 className="w-7 h-7" />
              </div>
              <h3 className="text-base font-bold text-white">{t('admOpsAExt.cr_gpEmptyTitle')}</h3>
              <p className="text-slate-400 text-xs sm:text-sm max-w-md mx-auto leading-relaxed">
                {t('admOpsAExt.cr_gpEmptyDesc')}
              </p>
              <div className="pt-2 flex flex-wrap items-center justify-center gap-2.5">
                <button
                  type="button"
                  onClick={handleTriggerCodeMoiScan}
                  disabled={isScanningCodeMoi}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-purple-600 to-pink-600 hover:from-purple-500 hover:to-pink-500 text-white font-semibold text-xs inline-flex items-center gap-2 transition-all shadow-md shadow-purple-600/20 active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningCodeMoi ? 'animate-spin' : ''}`} />
                  <span>{isScanningCodeMoi ? t('admOpsAExt.cr_gpBtnScanningCm') : t('admOpsAExt.cr_gpBtnScanCmNow')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleTriggerGooglePlayScan}
                  disabled={isScanningGooglePlay}
                  className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-semibold text-xs inline-flex items-center gap-2 transition-all shadow-md shadow-emerald-600/20 active:scale-95 cursor-pointer disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isScanningGooglePlay ? 'animate-spin' : ''}`} />
                  <span>{isScanningGooglePlay ? t('admOpsAExt.cr_gpBtnScanningGpFull') : t('admOpsAExt.cr_gpBtnScanGpNow')}</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 6: CỔNG API & WEBHOOK (MUSE BOT INTEGRATION) */}
      {activeTab === 'api' && (
        <div className="space-y-6">
          <CrawlerApiConsoleSection ctx={{ apiSnippetLang, apiTestError, apiTestResponse, copiedKey, copiedSnippet, copiedUrl, crawlerApiConfig, getApiSnippet, handleCopyText, handleExecuteApiTest, handleRegenerateApiKey, handleSaveApiConfig, isExecutingApiTest, onShowToast, setApiSnippetLang, setCrawlerApiConfig, setShowApiKey, setTestBotNameInput, setTestCodesInput, setTestGameInput, setTestInstructionsInput, setTestRedeemUrlInput, setTestRewardsInput, showApiKey, t, testBotNameInput, testCodesInput, testGameInput, testInstructionsInput, testRedeemUrlInput, testRewardsInput }} />

          {/* Recent Ingestion Logs Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <FileText className="w-4 h-4 text-purple-400" />
                <h3 className="text-sm font-bold text-white">{t('admOpsAExt.cr_apiLogsTitle')}</h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-800 text-slate-300">
                  {t('admOpsAExt.cr_apiLogsCount', { count: crawlerApiLogs.length })}
                </span>
              </div>

              <button
                type="button"
                onClick={handleRefreshApiLogs}
                disabled={isLoadingApiLogs}
                className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-slate-700"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingApiLogs ? 'animate-spin text-purple-400' : ''}`} />
                <span>{isLoadingApiLogs ? t('admOpsAExt.cr_loading') : t('admOpsAExt.cr_apiLogsRefreshBtn')}</span>
              </button>
            </div>

            {crawlerApiLogs.length === 0 ? (
              <div className="text-center py-10 bg-slate-950/50 rounded-xl border border-slate-800/80">
                <Terminal className="w-8 h-8 text-slate-600 mx-auto mb-2" />
                <p className="text-xs text-slate-400">{t('admOpsAExt.cr_apiLogsEmptyTitle')}</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  {t('admOpsAExt.cr_apiLogsEmptyDesc')}
                </p>
              </div>
            ) : (
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs">
                  <thead className="bg-slate-950 text-slate-400 border-b border-slate-800 font-medium">
                    <tr>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_apiThTime')}</th>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_apiThBot')}</th>
                      <th className="py-2.5 px-2.5 w-[32%]">{t('admOpsAExt.cr_apiThGameMatch')}</th>
                      <th className="py-2.5 px-2 w-[10%] text-center">{t('admOpsAExt.cr_apiThNewCodes')}</th>
                      <th className="py-2.5 px-2 w-[10%] text-center">{t('admOpsAExt.cr_apiThDup')}</th>
                      <th className="py-2.5 px-2 w-[12%] text-center">{t('admOpsAExt.cr_apiThAutoPub')}</th>
                      <th className="py-2.5 px-2.5 w-[10%] text-right">{t('admOpsAExt.cr_lblStatus')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-mono">
                    {crawlerApiLogs.map((log, idx) => {
                      const timeText = log.timestamp
                        ? new Date(log.timestamp).toLocaleString(localeTag, {
                            hour: '2-digit',
                            minute: '2-digit',
                            day: '2-digit',
                            month: '2-digit',
                          })
                        : t('admOpsAExt.cr_justNow');
                      return (
                      <tr key={log.id || idx} className="hover:bg-slate-850/50 transition-colors">
                        <td className="py-2.5 px-2.5 text-slate-400 truncate" title={timeText}>
                          {timeText}
                        </td>
                        <td className="py-2.5 px-2.5 text-purple-300 font-sans font-semibold truncate" title={log.botName || 'Muse Bot'}>
                          {log.botName || 'Muse Bot'}
                        </td>
                        <td className="py-2.5 px-2.5 font-sans min-w-0">
                          {log.details && log.details.length > 0 ? (
                            <div className="space-y-0.5 min-w-0">
                              {log.details.slice(0, 2).map((d: any, dIdx: number) => (
                                <div key={dIdx} className="text-slate-200 text-xs flex items-center gap-1 min-w-0" title={`${d.input}${d.matched && d.matched !== d.input ? ` → ${d.matched}` : ''}`}>
                                  <span className="truncate">{d.input}</span>
                                  {d.matched && d.matched !== d.input && (
                                    <span className="text-purple-400 text-[11px] truncate">
                                      → {d.matched}
                                    </span>
                                  )}
                                  {d.instructionsUpdated && (
                                    <span className="px-1 py-0.2 rounded text-[9px] bg-purple-500/20 text-purple-300 font-bold border border-purple-500/30 shrink-0">
                                      {t('admOpsAExt.cr_apiBadgeGuideShort')}
                                    </span>
                                  )}
                                </div>
                              ))}
                              {log.details.length > 2 && (
                                <span className="text-[10px] text-slate-500">{t('admOpsAExt.cr_apiMoreGames', { count: log.details.length - 2 })}</span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">{t('admOpsAExt.cr_apiMultipleItems')}</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2 text-center font-bold text-emerald-400">
                          +{log.totalCodesAdded || 0}
                        </td>
                        <td className="py-2.5 px-2 text-center text-slate-400">
                          {log.totalCodesReceived && log.totalCodesAdded !== undefined
                            ? Math.max(0, log.totalCodesReceived - log.totalCodesAdded)
                            : 0}
                        </td>
                        <td className="py-2.5 px-2 text-center truncate">
                          {log.autoPublishedGamesCount && log.autoPublishedGamesCount > 0 ? (
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                              🚀 {log.autoPublishedGamesCount}
                            </span>
                          ) : (
                            <span className="text-slate-600">-</span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-right">
                          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-400 border border-emerald-500/30">
                            SUCCESS
                          </span>
                        </td>
                      </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}


      {/* TAB 7: TOMBSTONE & DELETED RECORDS HISTORY */}
      {activeTab === 'trash' && (
        <div className="space-y-4">
          {/* Header Card */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl p-4 sm:p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Trash2 className="w-5 h-5 text-rose-400" />
                {t('admOpsAExt.cr_trashHeaderTitle')}
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                {t('admOpsAExt.cr_trashHeaderDesc')}
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <div className="px-3 py-1.5 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-300 text-xs font-semibold">
                Tombstones: <span className="font-bold text-rose-400">{tombstonesCount}</span>
              </div>
              <button
                onClick={fetchDeletedHistory}
                disabled={isLoadingHistory}
                className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isLoadingHistory ? 'animate-spin' : ''}`} />
                <span>{t('admOpsAExt.common_refresh')}</span>
              </button>
            </div>
          </div>

          {/* Filter Bar */}
          <div className="bg-slate-900/60 border border-slate-800/80 rounded-xl p-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {(
                [
                  { key: 'ALL', label: t('admOpsAExt.cr_trashTypeAll') },
                  { key: 'pending_game', label: t('admOpsAExt.cr_trashTypePendingGame') },
                  { key: 'game', label: t('admOpsAExt.cr_trashTypeLiveGame') },
                  { key: 'upcoming_game', label: t('admOpsAExt.cr_trashTypeUpcoming') },
                  { key: 'news', label: t('admOpsAExt.cr_trashTypeNews') },
                  { key: 'giveaway', label: 'Giveaway' },
                  { key: 'mission', label: t('admOpsAExt.cr_trashTypeMission') },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  onClick={() => setDeletedTypeFilter(tab.key)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                    deletedTypeFilter === tab.key
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                type="text"
                placeholder={t('admOpsAExt.cr_trashSearchPlaceholder')}
                value={deletedSearch}
                onChange={(e) => setDeletedSearch(e.target.value)}
                className="w-full pl-9 pr-3 py-1.5 bg-slate-950 border border-slate-800 rounded-lg text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-rose-500/50"
              />
            </div>
          </div>

          {/* Table */}
          <div className="bg-slate-900 border border-slate-800 rounded-xl overflow-hidden shadow-sm">
            {isLoadingHistory ? (
              <div className="py-16 text-center text-slate-400 flex flex-col items-center justify-center gap-2">
                <RefreshCw className="w-6 h-6 animate-spin text-rose-500" />
                <span className="text-xs">{t('admOpsAExt.cr_trashLoading')}</span>
              </div>
            ) : deletedRecords.length === 0 ? (
              <div className="py-16 text-center text-slate-500 flex flex-col items-center justify-center gap-2">
                <ShieldCheck className="w-8 h-8 text-slate-600" />
                <span className="text-sm font-medium">{t('admOpsAExt.cr_trashEmptyTitle')}</span>
                <span className="text-xs text-slate-600">{t('admOpsAExt.cr_trashEmptyDesc')}</span>
              </div>
            ) : (
              <div className="w-full overflow-x-hidden">
                <table className="table-fixed w-full text-left text-xs text-slate-300">
                  <thead className="bg-slate-950/80 text-[10px] uppercase tracking-wider text-slate-400 border-b border-slate-800">
                    <tr>
                      <th className="py-2.5 px-2.5 w-[11%]">{t('admOpsAExt.cr_trashThType')}</th>
                      <th className="py-2.5 px-2.5 w-[22%]">{t('admOpsAExt.cr_trashThTitleSlug')}</th>
                      <th className="py-2.5 px-2.5 w-[15%]">{t('admOpsAExt.cr_trashThDeletedAt')}</th>
                      <th className="py-2.5 px-2.5 w-[11%]">{t('admOpsAExt.cr_trashThActor')}</th>
                      <th className="py-2.5 px-2.5 w-[15%]">{t('admOpsAExt.cr_trashThReason')}</th>
                      <th className="py-2.5 px-2.5 w-[13%]">{t('admOpsAExt.cr_lblStatus')}</th>
                      <th className="py-2.5 px-2.5 w-[13%] text-right">{t('admOpsAExt.common_actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 font-sans">
                    {deletedRecords
                      .filter((r) => {
                        if (!deletedSearch.trim()) return true;
                        const q = deletedSearch.toLowerCase();
                        return (
                          (r.title && r.title.toLowerCase().includes(q)) ||
                          (r.record_slug && r.record_slug.toLowerCase().includes(q)) ||
                          (r.record_id && r.record_id.toLowerCase().includes(q))
                        );
                      })
                      .map((record) => {
                        const isRestored = Boolean(record.restored_at);
                        const typeBadgeMap: Record<string, { label: string; color: string }> = {
                          pending_game: { label: t('admOpsAExt.cr_lblPendingGames'), color: 'bg-amber-500/10 text-amber-400 border-amber-500/20' },
                          game: { label: t('admOpsAExt.cr_trashTypeLiveGame'), color: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' },
                          upcoming_game: { label: t('admOpsAExt.cr_trashTypeUpcoming'), color: 'bg-cyan-500/10 text-cyan-400 border-cyan-500/20' },
                          news: { label: t('admOpsAExt.cr_trashTypeNews'), color: 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' },
                          giveaway: { label: 'Giveaway', color: 'bg-purple-500/10 text-purple-400 border-purple-500/20' },
                          mission: { label: t('admOpsAExt.cr_trashTypeMission'), color: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
                        };
                        const badgeInfo = typeBadgeMap[record.record_type] || { label: record.record_type, color: 'bg-slate-800 text-slate-400 border-slate-700' };
                        const deletedAtText = record.deleted_at ? new Date(record.deleted_at).toLocaleString(localeTag) : '—';

                        return (
                          <tr key={record.id} className="hover:bg-slate-800/30 transition-colors">
                            <td className="py-2.5 px-2.5 truncate">
                              <span className={`inline-block max-w-full truncate px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${badgeInfo.color}`} title={badgeInfo.label}>
                                {badgeInfo.label}
                              </span>
                            </td>
                            <td className="py-2.5 px-2.5 min-w-0">
                              <div className="font-semibold text-white truncate" title={record.title || record.record_slug}>
                                {record.title || record.record_slug || record.record_id}
                              </div>
                              <div className="text-[10px] text-slate-400 font-mono truncate" title={record.record_slug || record.record_id}>
                                {record.record_slug || record.record_id}
                              </div>
                            </td>
                            <td className="py-2.5 px-2.5 text-slate-400 truncate" title={deletedAtText}>
                              {deletedAtText}
                            </td>
                            <td className="py-2.5 px-2.5 font-mono text-[11px] text-slate-300 truncate" title={record.deleted_by || 'admin'}>
                              {record.deleted_by || 'admin'}
                            </td>
                            <td className="py-2.5 px-2.5 text-slate-400 truncate" title={record.delete_reason || ''}>
                              {record.delete_reason || '—'}
                            </td>
                            <td className="py-2.5 px-2.5 truncate">
                              {isRestored ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-emerald-400 truncate" title={t('admOpsAExt.cr_trashRestored')}>
                                  <Check className="w-3 h-3 shrink-0" />
                                  <span className="truncate">{t('admOpsAExt.cr_trashRestored')}</span>
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-rose-400 truncate" title={t('admOpsAExt.cr_trashTombstoneActive')}>
                                  <ShieldCheck className="w-3 h-3 shrink-0" />
                                  <span className="truncate">Tombstone</span>
                                </span>
                              )}
                            </td>
                            <td className="py-2.5 px-2.5 text-right">
                              {isRestored ? (
                                <span className="text-[10px] text-slate-500 italic">{t('admOpsAExt.cr_trashRestoredShort')}</span>
                              ) : (
                                <button
                                  onClick={() => handleRestoreRecord(record)}
                                  disabled={isRestoringId === record.id}
                                  className="px-2 py-1 rounded-lg bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-500/30 text-emerald-300 hover:text-emerald-200 text-[11px] font-semibold transition-all inline-flex items-center gap-1 cursor-pointer active:scale-95"
                                >
                                  <RotateCcw className={`w-3 h-3 ${isRestoringId === record.id ? 'animate-spin' : ''}`} />
                                  <span>{isRestoringId === record.id ? t('admOpsAExt.cr_trashRestoringBtn') : t('admOpsAExt.cr_btnRestore')}</span>
                                </button>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      <CrawlerModals ctx={{ deletingSourceId, editCodeValue, editExpiresAt, editGameSlug, editRewards, editingCode, games, handleAddSource, handleAnalyzeQuickPost, handleApproveAllQuickCodes, handleCreatePendingGame, handleDeleteSource, handleSaveQuickCodesToPending, handleSubmitEdit, isAddPendingGameOpen, isAddSourceOpen, isAnalyzingQuick, isQuickIngestOpen, isSubmittingGame, isSubmittingQuick, newGameCategory, newGameCodes, newGameDeveloper, newGameIconUrl, newGameInstructions, newGameName, newGamePlatform, newSourceDesc, newSourceGameSlug, newSourceName, newSourceType, newSourceUrl, quickExtractedCodes, quickIngestGameSlug, quickIngestText, setDeletingSourceId, setEditCodeValue, setEditExpiresAt, setEditGameSlug, setEditRewards, setEditingCode, setIsAddPendingGameOpen, setIsAddSourceOpen, setIsQuickIngestOpen, setNewGameCategory, setNewGameCodes, setNewGameDeveloper, setNewGameIconUrl, setNewGameInstructions, setNewGameName, setNewGamePlatform, setNewSourceDesc, setNewSourceGameSlug, setNewSourceName, setNewSourceType, setNewSourceUrl, setQuickExtractedCodes, setQuickIngestGameSlug, setQuickIngestText, t }} />
    </div>
  );
};
