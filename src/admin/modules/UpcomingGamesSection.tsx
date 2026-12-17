import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Rocket,
  Clock,
  Calendar,
  Gift,
  Key,
  Copy,
  Check,
  RefreshCw,
  Send,
  Terminal,
  Play,
  AlertCircle,
  Sparkles,
  Plus,
  Edit2,
  Trash2,
  ExternalLink,
  Code2,
  ShieldCheck,
  ChevronRight,
  Eye,
  EyeOff,
  Bot,
  Globe,
  Sliders,
  CheckCircle2,
  X,
  Search,
  Filter,
  ArrowUp,
  ArrowDown,
  Star,
  PauseCircle,
  Layers,
  ListOrdered,
  Dices,
  Users,
  TrendingUp,
  Shuffle,
  SlidersHorizontal,
  Hash,
} from 'lucide-react';
import { adminDataService } from '../services/adminDataService';
import { UpcomingGameAdminRecord, UpcomingGameApiLogEntry } from '../types/adminTypes';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { ImageUploadInput } from '../components/ui/ImageUploadInput';
import { getUpcomingGameIconUrl, handleUpcomingImageError } from '../../utils/upcomingGameIconUtils';
import { generateRandomInRange, calculateEffectiveOrder, calculateEffectiveSubscribers } from '../../utils/upcomingGameGrowthUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface UpcomingGamesSectionProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
  onGameLaunched?: () => void;
}

function getCountdownDetails(
  releaseDateStr: string | null | undefined,
  t: (key: string, params?: Record<string, any>) => string
): { text: string; isPast: boolean; color: string; badgeBg: string } {
  if (!releaseDateStr) {
    return { text: t('admOpsAExt.ug_releaseUnknown'), isPast: false, color: 'text-amber-400/90 font-medium', badgeBg: 'bg-amber-950/30 border-amber-500/30 text-amber-700 dark:text-amber-300' };
  }
  const target = new Date(releaseDateStr).getTime();
  if (isNaN(target)) {
    return { text: releaseDateStr, isPast: false, color: 'text-slate-600 dark:text-slate-400', badgeBg: 'bg-slate-100 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700' };
  }
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const now = Date.now();
  const diff = target - now;
  if (diff <= 0) {
    const elapsed = now - target;
    if (elapsed <= ONE_DAY_MS) {
      const remainingMs = ONE_DAY_MS - elapsed;
      const remHours = Math.floor(remainingMs / (1000 * 60 * 60));
      const remMins = Math.floor((remainingMs % (1000 * 60 * 60)) / (1000 * 60));
      return {
        text: t('admOpsAExt.ug_openedTodayBanner', { hours: remHours, mins: remMins }),
        isPast: true,
        color: 'text-emerald-600 dark:text-emerald-400 font-bold',
        badgeBg: 'bg-emerald-950/40 border-emerald-500/40 text-emerald-700 dark:text-emerald-300',
      };
    } else {
      return {
        text: t('admOpsAExt.ug_movedToOfficialStore'),
        isPast: true,
        color: 'text-indigo-600 dark:text-indigo-400 font-bold',
        badgeBg: 'bg-indigo-950/40 border-indigo-500/40 text-indigo-700 dark:text-indigo-300',
      };
    }
  }
  const days = Math.floor(diff / (1000 * 60 * 60 * 24));
  const hours = Math.floor((diff % (1000 * 60 * 60 * 24)) / (1000 * 60 * 60));
  const minutes = Math.floor((diff % (1000 * 60 * 60)) / (1000 * 60));

  if (days > 0) {
    return {
      text: t('admOpsAExt.ug_countdownDaysHours', { days, hours }),
      isPast: false,
      color: 'text-amber-600 dark:text-amber-400 font-semibold',
      badgeBg: 'bg-amber-950/40 border-amber-500/40 text-amber-700 dark:text-amber-300',
    };
  }
  return {
    text: t('admOpsAExt.ug_countdownHoursMins', { hours, mins: minutes }),
    isPast: false,
    color: 'text-rose-600 dark:text-rose-400 font-bold animate-pulse',
    badgeBg: 'bg-rose-950/50 border-rose-500/50 text-rose-700 dark:text-rose-300',
  };
}

export const UpcomingGamesSection: React.FC<UpcomingGamesSectionProps> = ({ onShowToast, onGameLaunched }) => {
  const { t, language, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [upcomingGames, setUpcomingGames] = useState<UpcomingGameAdminRecord[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [activeListTab, setActiveListTab] = useState<'LIVE' | 'PENDING' | 'API'>('LIVE');
  const [liveSubFilter, setLiveSubFilter] = useState<'ALL' | 'TOP6' | 'UPCOMING' | 'LAUNCHED'>('ALL');
  const [isLoading, setIsLoading] = useState(false);

  // API Config & Test Console State
  const [apiSnippetLang, setApiSnippetLang] = useState<'python' | 'curl' | 'js'>('python');
  const [testPayloadJson, setTestPayloadJson] = useState('');
  const [isExecutingApiTest, setIsExecutingApiTest] = useState(false);
  const [apiTestResponse, setApiTestResponse] = useState<any>(null);
  const [apiLogs, setApiLogs] = useState<UpcomingGameApiLogEntry[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);

  // Form Modal State (Add / Edit)
  const [isFormOpen, setIsFormOpen] = useState(false);
  const [editingGame, setEditingGame] = useState<Partial<UpcomingGameAdminRecord> | null>(null);
  const [expectedCodesInput, setExpectedCodesInput] = useState('');

  // Delete Confirm Modal State
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deletingGame, setDeletingGame] = useState<UpcomingGameAdminRecord | null>(null);

  // Live timer tick every 30 seconds for accurate countdowns
  const [, setTick] = useState(0);
  const [isSyncingServer, setIsSyncingServer] = useState(false);

  const crawlerConfig = adminDataService.getCrawlerApiConfig();
  const currentOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://universal-mall-shop.pages.dev';
  const apiEndpointUrl = `${currentOrigin}/api/crawler/ingest-upcoming-games`;
  const displayedApiKey = showApiKey
    ? (crawlerConfig.apiKey || 'YOUR_API_KEY')
    : (crawlerConfig.apiKey && crawlerConfig.apiKey.length > 8 ? `${crawlerConfig.apiKey.slice(0, 8)}••••••••••••` : '••••••••••••••••');

  const loadData = () => {
    setIsLoading(true);
    const list = adminDataService.getUpcomingGames();
    setUpcomingGames(list);
    setApiLogs(adminDataService.getUpcomingGamesLogs());
    setIsLoading(false);
  };

  const handleSyncServerD1 = async () => {
    setIsSyncingServer(true);
    try {
      const serverList = await adminDataService.fetchUpcomingGamesFromServer();
      setUpcomingGames(serverList);
      onShowToast(
        t('admOpsAExt.ug_toastSyncD1Title'),
        t('admOpsAExt.ug_toastSyncD1Desc', { count: serverList.length }),
        'success'
      );
    } catch {
      onShowToast(t('admOpsAExt.ug_toastSyncErrorTitle'), t('admOpsAExt.ug_toastSyncD1ErrorDesc'), 'error');
    } finally {
      setIsSyncingServer(false);
    }
  };

  useEffect(() => {
    loadData();
    // Proactively pull latest list from Server D1
    adminDataService.fetchUpcomingGamesFromServer().then((list) => {
      if (list && list.length > 0) setUpcomingGames(list);
    }).catch(() => {});

    const timer = setInterval(() => {
      setTick((t) => t + 1);
    }, 30000);

    const handleSync = () => {
      loadData();
    };

    window.addEventListener('pine_admin_data_updated', handleSync);
    window.addEventListener('storage', handleSync);

    return () => {
      clearInterval(timer);
      window.removeEventListener('pine_admin_data_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  // Initialize sample test payload for Pine Assistant & Muse Bot
  useEffect(() => {
    const rawKey = crawlerConfig.apiKey || 'YOUR_API_KEY';
    const keyToDisplay = showApiKey ? rawKey : (rawKey.length > 8 ? `${rawKey.slice(0, 8)}••••••••••••` : '••••••••••••••••');
    const sample = {
      apiKey: keyToDisplay,
      botName: t('admOpsAExt.ug_pineAssistant'),
      action: 'ingest',
      games: [
        {
          name: 'Strinova VN',
          slug: 'strinova-vn',
          publisher: 'Gzone',
          releaseDate: '2026-10-23T10:00:00+07:00',
          category: t('admOpsAExt.ug_sampleCategoryShooter'),
          platform: 'PC, Android, iOS',
          iconUrl: '/game_icons/strinova-vn.webp',
          bannerUrl: 'https://images.unsplash.com/photo-1542751371-adc38448a05e?auto=format&fit=crop&w=1200&q=80',
          description: t('admOpsAExt.ug_sampleDescStrinova'),
          preRegUrl: 'https://strinova.vplay.vn',
          expectedCodes: ['STRINOVAOB', 'STRINOVAVN', 'VIP999'],
          status: 'PENDING',
          displayOrder: 1,
        },
      ],
    };
    setTestPayloadJson(JSON.stringify(sample, null, 2));
  }, [crawlerConfig.apiKey, showApiKey, t]);

  const handleCopyText = (text: string, type: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(type);
    onShowToast(t('admOpsAExt.common_copiedTitle'), text, 'info');
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleOpenCreateModal = () => {
    const now = new Date();
    now.setDate(now.getDate() + 3);
    const dateStr = now.toISOString().slice(0, 10);
    const defaultDatetime = `${dateStr}T10:00`;

    // Next display order: Lọc bỏ các giá trị placeholder >= 900 để thứ tự tăng tự nhiên (1, 2, 3...)
    const rankedGames = upcomingGames.filter((g) => (g.displayOrder || 0) < 900);
    const maxOrder = rankedGames.length > 0 ? Math.max(0, ...rankedGames.map((g) => g.displayOrder || 0)) : 0;
    const nextOrder = maxOrder + 1;

    setEditingGame({
      name: '',
      slug: '',
      publisher: '',
      category: t('admOpsAExt.ug_defaultCategoryRpg'),
      platform: 'Android, iOS',
      releaseDate: defaultDatetime,
      iconUrl: '',
      bannerUrl: '',
      description: '',
      preRegUrl: '',
      status: 'UPCOMING',
      displayOrder: nextOrder,
      orderGrowthEnabled: false,
      orderGrowthRate: 0,
      orderMinRange: 1,
      orderMaxRange: Math.max(20, nextOrder + 5),
      subscribersCount: 1200,
      subscribersGrowthEnabled: false,
      subscribersGrowthRatePerHour: 5,
      subscribersMinRange: 500,
      subscribersMaxRange: 3500,
      growthAnchorTime: new Date().toISOString(),
      source: 'Admin Console',
      expectedCodes: [],
    });
    setExpectedCodesInput('');
    setIsFormOpen(true);
  };

  const handleOpenEditModal = (game: UpcomingGameAdminRecord) => {
    setEditingGame({
      ...game,
      displayOrder: typeof game.displayOrder === 'number' ? game.displayOrder : 1,
      orderGrowthEnabled: !!game.orderGrowthEnabled,
      orderGrowthRate: Number(game.orderGrowthRate) || 0,
      orderMinRange: Number(game.orderMinRange) || 1,
      orderMaxRange: Number(game.orderMaxRange) || Math.max(20, (game.displayOrder || 1) + 10),
      subscribersCount: typeof game.subscribersCount === 'number' ? game.subscribersCount : 1200,
      subscribersGrowthEnabled: !!game.subscribersGrowthEnabled,
      subscribersGrowthRatePerHour: Number(game.subscribersGrowthRatePerHour) || 5,
      subscribersMinRange: Number(game.subscribersMinRange) || 500,
      subscribersMaxRange: Number(game.subscribersMaxRange) || 3500,
      growthAnchorTime: game.growthAnchorTime || game.createdAt || new Date().toISOString(),
    });
    setExpectedCodesInput(Array.isArray(game.expectedCodes) ? game.expectedCodes.join(', ') : '');
    setIsFormOpen(true);
  };

  const handleFormSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGame?.name) {
      onShowToast(t('admOpsAExt.common_error'), t('admOpsAExt.ug_errEnterGameName'), 'error');
      return;
    }

    const name = editingGame.name.trim();
    const slug = editingGame.slug?.trim()
      ? editingGame.slug.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')
      : name
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .replace(/đ/g, 'd')
          .replace(/Đ/g, 'D')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/^-|-$/g, '');

    const codes = expectedCodesInput
      .split(/[,;\n]+/)
      .map((c) => c.trim().toUpperCase())
      .filter((c) => c.length > 0);

    const record: UpcomingGameAdminRecord = {
      id: editingGame.id || `ug_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name,
      slug,
      publisher: editingGame.publisher?.trim() || t('admOpsAExt.ug_defaultPublisher'),
      releaseDate: editingGame.releaseDate?.trim() ? editingGame.releaseDate.trim() : null,
      category: editingGame.category?.trim() || t('admOpsAExt.ug_defaultCategoryNew'),
      platform: editingGame.platform?.trim() || 'Android, iOS',
      iconUrl: editingGame.iconUrl?.trim() || '',
      icon_verified: editingGame.icon_verified ?? (editingGame.iconUrl?.trim() ? true : false),
      icon_source: editingGame.icon_source || (editingGame.iconUrl?.trim() ? 'admin tay' : ''),
      icon_verified_at: editingGame.icon_verified_at || (editingGame.iconUrl?.trim() ? new Date().toISOString() : null),
      bannerUrl: editingGame.bannerUrl?.trim() || undefined,
      description: editingGame.description?.trim() || undefined,
      preRegUrl: editingGame.preRegUrl?.trim() || undefined,
      expectedCodes: codes,
      subscribersCount: typeof editingGame.subscribersCount === 'number'
        ? editingGame.subscribersCount
        : (parseFloat(String(editingGame.subscribersCount)) || 0),
      source: editingGame.source || 'Admin Console',
      status: editingGame.status || 'UPCOMING',
      displayOrder: typeof editingGame.displayOrder === 'number'
        ? editingGame.displayOrder
        : (parseFloat(String(editingGame.displayOrder)) || 1),
      orderGrowthEnabled: !!editingGame.orderGrowthEnabled,
      orderGrowthRate: Number(editingGame.orderGrowthRate) || 0,
      orderMinRange: Number(editingGame.orderMinRange) || 0.1,
      orderMaxRange: Number(editingGame.orderMaxRange) || 50,
      subscribersGrowthEnabled: !!editingGame.subscribersGrowthEnabled,
      subscribersGrowthRatePerHour: Number(editingGame.subscribersGrowthRatePerHour) || 0,
      subscribersMinRange: Number(editingGame.subscribersMinRange) || 0,
      subscribersMaxRange: Number(editingGame.subscribersMaxRange) || 3500,
      growthAnchorTime: editingGame.growthAnchorTime || new Date().toISOString(),
      createdAt: editingGame.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    await adminDataService.saveUpcomingGame(record);
    loadData();
    setIsFormOpen(false);
    setEditingGame(null);
    onShowToast(
      t('admOpsAExt.common_success'),
      editingGame.id
        ? t('admOpsAExt.ug_toastUpdatedGame', { name: record.name })
        : t('admOpsAExt.ug_toastAddedGame', { name: record.name }),
      'success'
    );
  };

  const handleDeleteConfirm = async () => {
    if (!deletingGame) return;
    await adminDataService.deleteUpcomingGame(deletingGame.id);
    loadData();
    setIsDeleteOpen(false);
    setDeletingGame(null);
    onShowToast(t('admOpsAExt.common_deleted'), t('admOpsAExt.ug_toastDeletedGame', { name: deletingGame.name }), 'info');
  };

  // Reorder actions
  const handleMoveUp = async (gameId: string) => {
    const liveList = upcomingGames
      .filter((g) => g.status === 'UPCOMING' || g.status === 'APPROVED' || g.status === 'LAUNCHED')
      .sort((a, b) => (a.displayOrder || 999) - (b.displayOrder || 999));

    const index = liveList.findIndex((g) => g.id === gameId);
    if (index <= 0) return;

    // Swap with item before
    const temp = liveList[index - 1];
    liveList[index - 1] = liveList[index];
    liveList[index] = temp;

    const orderedIds = liveList.map((g) => g.id);
    await adminDataService.reorderUpcomingGames(orderedIds);
    loadData();
    onShowToast(t('admOpsAExt.ug_toastReordered'), t('admOpsAExt.ug_toastMovedUp', { name: liveList[index - 1].name, pos: index }), 'info');
  };

  const handleMoveDown = async (gameId: string) => {
    const liveList = upcomingGames
      .filter((g) => g.status === 'UPCOMING' || g.status === 'APPROVED' || g.status === 'LAUNCHED')
      .sort((a, b) => (a.displayOrder || 999) - (b.displayOrder || 999));

    const index = liveList.findIndex((g) => g.id === gameId);
    if (index < 0 || index >= liveList.length - 1) return;

    // Swap with item after
    const temp = liveList[index + 1];
    liveList[index + 1] = liveList[index];
    liveList[index] = temp;

    const orderedIds = liveList.map((g) => g.id);
    await adminDataService.reorderUpcomingGames(orderedIds);
    loadData();
    onShowToast(t('admOpsAExt.ug_toastReordered'), t('admOpsAExt.ug_toastMovedDown', { name: liveList[index + 1].name, pos: index + 2 }), 'info');
  };

  const handlePinTop1 = async (gameId: string) => {
    const liveList = upcomingGames
      .filter((g) => g.status === 'UPCOMING' || g.status === 'APPROVED' || g.status === 'LAUNCHED')
      .sort((a, b) => (a.displayOrder || 999) - (b.displayOrder || 999));

    const targetGame = liveList.find((g) => g.id === gameId);
    if (!targetGame) return;

    const remaining = liveList.filter((g) => g.id !== gameId);
    const reordered = [targetGame, ...remaining];
    const orderedIds = reordered.map((g) => g.id);

    await adminDataService.reorderUpcomingGames(orderedIds);
    loadData();
    onShowToast(t('admOpsAExt.ug_toastPinnedTop1Title'), t('admOpsAExt.ug_toastPinnedTop1Desc', { name: targetGame.name }), 'success');
  };

  const handleBulkRandomize = async () => {
    if (!(await appConfirm(t('admOpsAExt.ug_confirmBulkRandomize')))) return;
    const updatedList = upcomingGames.map((g) => {
      const minOrder = g.orderMinRange ?? 1;
      const maxOrder = g.orderMaxRange ?? 25;
      const minSubs = g.subscribersMinRange ?? 500;
      const maxSubs = g.subscribersMaxRange ?? 3500;
      return {
        ...g,
        displayOrder: generateRandomInRange(minOrder, maxOrder, 1),
        subscribersCount: generateRandomInRange(minSubs, maxSubs, 1),
        growthAnchorTime: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };
    });
    for (const g of updatedList) {
      await adminDataService.saveUpcomingGame(g);
    }
    loadData();
    onShowToast(t('admOpsAExt.common_success'), t('admOpsAExt.ug_toastBulkRandomized'), 'success');
  };

  // Moderation Queue Actions
  const handleApproveGame = async (gameId: string, pinToTop = false) => {
    const g = upcomingGames.find((x) => x.id === gameId);
    let adminOverride = false;
    if (g && !g.icon_verified) {
      const confirmManual = await appConfirm(
        t('admOpsAExt.ug_confirmManualApproveUnverified', { name: g.name })
      );
      if (!confirmManual) return;
      adminOverride = true;
    }

    const res = await adminDataService.approveUpcomingGame(gameId, pinToTop, adminOverride);
    if (res.success) {
      loadData();
      onShowToast(
        t('admOpsAExt.ug_toastApprovedTitle'),
        pinToTop
          ? t('admOpsAExt.ug_toastApprovedPinnedDesc', { name: g?.name || gameId })
          : t('admOpsAExt.ug_toastApprovedDesc', { name: g?.name || gameId }),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.ug_toastCannotApproveTitle'), res.error || t('admOpsAExt.ug_toastCheckLogoBeforeApprove'), 'warning');
    }
  };

  const handleApproveAllPending = async () => {
    const unverifiedList = upcomingGames.filter((x) => x.status === 'PENDING' && !x.icon_verified);
    let adminOverride = false;
    if (unverifiedList.length > 0) {
      const confirmOverride = await appConfirm(
        t('admOpsAExt.ug_confirmApproveAllUnverified', { count: unverifiedList.length })
      );
      adminOverride = confirmOverride;
    }

    const res = await adminDataService.approveAllUpcomingGames(adminOverride);
    loadData();
    onShowToast(
      t('admOpsAExt.ug_toastBatchApprovedTitle'),
      res.unverifiedCount > 0
        ? t('admOpsAExt.ug_toastBatchApprovedWithSkipped', { approved: res.approvedCount, skipped: res.unverifiedCount })
        : t('admOpsAExt.ug_toastBatchApprovedDesc', { approved: res.approvedCount }),
      'success'
    );
  };

  const handleMoveToPending = async (gameId: string) => {
    await adminDataService.moveUpcomingGameToPending(gameId);
    loadData();
    const g = upcomingGames.find((x) => x.id === gameId);
    onShowToast(t('admOpsAExt.ug_toastMovedPendingTitle'), t('admOpsAExt.ug_toastMovedPendingDesc', { name: g?.name || gameId }), 'info');
  };

  const handleClearExpectedCodes = async (gameId: string) => {
    const g = upcomingGames.find((x) => x.id === gameId);
    await adminDataService.clearUpcomingGameExpectedCodes(gameId);
    loadData();
    onShowToast(t('admOpsAExt.ug_toastClearedCodesTitle'), t('admOpsAExt.ug_toastClearedCodesDesc', { name: g?.name || gameId }), 'info');
  };

  const handleLaunchGame = async (game: UpcomingGameAdminRecord) => {
    const res = await adminDataService.launchUpcomingGame(game.id);
    if (res.success) {
      loadData();
      if (onGameLaunched) onGameLaunched();
      onShowToast(
        t('admOpsAExt.ug_toastLaunchSuccessTitle'),
        t('admOpsAExt.ug_toastLaunchSuccessDesc', { name: res.gameName, count: res.codesAdded }),
        'success'
      );
    } else {
      onShowToast(t('admOpsAExt.common_error'), t('admOpsAExt.ug_toastLaunchErrorDesc'), 'error');
    }
  };

  // Execute API test call
  const handleRunApiTest = async () => {
    setIsExecutingApiTest(true);
    setApiTestResponse(null);
    try {
      let parsed: any;
      try {
        parsed = JSON.parse(testPayloadJson);
      } catch {
        throw new Error(t('admOpsAExt.ug_errInvalidJson'));
      }

      // Auto-restore real API key if currently displayed masked
      if (parsed && typeof parsed.apiKey === 'string' && parsed.apiKey.includes('•')) {
        parsed.apiKey = crawlerConfig.apiKey || '';
      }

      const res = await fetch(apiEndpointUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-API-Key': crawlerConfig.apiKey || '',
        },
        body: JSON.stringify(parsed),
      });

      const json = await res.json();
      setApiTestResponse({
        status: res.status,
        statusText: res.statusText,
        ok: res.ok,
        data: json,
      });

      if (res.ok) {
        onShowToast(t('admOpsAExt.ug_toastApiTestSuccessTitle'), json.message || t('admOpsAExt.ug_toastApiTestSuccessDesc'), 'success');
        loadData();
      } else {
        onShowToast(t('admOpsAExt.ug_toastApiTestErrorTitle'), json.error || t('admOpsAExt.ug_toastApiTestRejected'), 'error');
      }
    } catch (err: any) {
      setApiTestResponse({
        status: 0,
        statusText: 'Client Network Error',
        ok: false,
        data: { error: err.message || t('admOpsAExt.ug_errEndpointConnect') },
      });
      onShowToast(t('admOpsAExt.ug_toastExecErrorTitle'), err.message, 'error');
    } finally {
      setIsExecutingApiTest(false);
    }
  };

  // Filter 2 separate lists
  const liveGamesRaw = upcomingGames
    .filter((g) => g.status === 'UPCOMING' || g.status === 'APPROVED' || g.status === 'LAUNCHED')
    .sort((a, b) => (a.displayOrder || 999) - (b.displayOrder || 999));

  const pendingGamesRaw = upcomingGames
    .filter((g) => g.status === 'PENDING')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Apply search query
  const matchesSearch = (g: UpcomingGameAdminRecord) => {
    if (!searchQuery.trim()) return true;
    const q = searchQuery.toLowerCase().trim();
    return (
      g.name.toLowerCase().includes(q) ||
      g.slug.toLowerCase().includes(q) ||
      g.publisher.toLowerCase().includes(q) ||
      g.category.toLowerCase().includes(q) ||
      (g.expectedCodes && g.expectedCodes.some((c) => c.toLowerCase().includes(q)))
    );
  };

  const filteredLiveGames = liveGamesRaw.filter((g) => {
    if (!matchesSearch(g)) return false;
    if (liveSubFilter === 'TOP6') {
      const idx = liveGamesRaw.findIndex((x) => x.id === g.id);
      return idx >= 0 && idx < 6;
    }
    if (liveSubFilter === 'UPCOMING') return g.status !== 'LAUNCHED';
    if (liveSubFilter === 'LAUNCHED') return g.status === 'LAUNCHED';
    return true;
  });

  const filteredPendingGames = pendingGamesRaw.filter(matchesSearch);

  const totalExpectedCodes = upcomingGames.reduce((acc, g) => acc + (g.expectedCodes?.length || 0), 0);

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Top Banner & Overview */}
      <div className="p-5 rounded-2xl bg-gradient-to-r from-purple-950/40 via-indigo-950/30 to-slate-900 border border-indigo-500/30 shadow-lg shadow-indigo-950/20">
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="p-1.5 rounded-lg bg-indigo-500/20 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400">
                <Rocket className="w-5 h-5 text-amber-600 dark:text-amber-400 animate-bounce" style={{ animationDuration: '3s' }} />
              </span>
              <h2 className="text-lg sm:text-xl font-display font-extrabold text-slate-900 dark:text-white tracking-tight">
                {t('admOpsAExt.ug_bannerTitle')}
              </h2>
            </div>
            <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 max-w-3xl">
              {t('admOpsAExt.ug_bannerDescPrefix')}{' '}
              <strong className="text-cyan-700 dark:text-cyan-300">{t('admOpsAExt.ug_bannerDescLive')}</strong>{' '}
              {t('admOpsAExt.ug_bannerDescMid')}{' '}
              <strong className="text-amber-700 dark:text-amber-300">{t('admOpsAExt.ug_bannerDescPending')}</strong>{' '}
              {t('admOpsAExt.ug_bannerDescSuffix')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={handleOpenCreateModal}
              className="px-4 py-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 hover:from-indigo-500 hover:to-purple-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-indigo-600/20 active:scale-95 transition-all cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>{t('admOpsAExt.ug_btnAddGame')}</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveListTab(activeListTab === 'API' ? 'LIVE' : 'API')}
              className={`px-3.5 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer ${
                activeListTab === 'API'
                  ? 'bg-purple-600/30 border-purple-400 text-purple-800 dark:text-purple-200 shadow-sm'
                  : 'bg-white dark:bg-slate-900 hover:bg-card-hover border-border text-slate-800 dark:text-slate-200'
              }`}
            >
              <Bot className="w-4 h-4 text-purple-600 dark:text-purple-400" />
              <span>{t('admOpsAExt.ug_btnApiGateway')}</span>
            </button>

            <button
              type="button"
              onClick={handleSyncServerD1}
              disabled={isSyncingServer}
              className="px-3.5 py-2 rounded-xl bg-cyan-600/20 hover:bg-cyan-600/30 border border-cyan-500/40 text-cyan-700 dark:text-cyan-300 font-bold text-xs flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer disabled:opacity-50"
              title={t('admOpsAExt.ug_btnSyncD1Title')}
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingServer ? 'animate-spin text-cyan-700 dark:text-cyan-400' : 'text-cyan-700 dark:text-cyan-400'}`} />
              <span>{isSyncingServer ? t('admOpsAExt.common_syncing') : t('admOpsAExt.ug_btnSyncD1')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                loadData();
                onShowToast(t('admOpsAExt.common_refreshedTitle'), t('admOpsAExt.ug_toastRefreshedDesc'), 'info');
              }}
              className="p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-card-hover border border-border text-slate-700 dark:text-slate-300 transition-all cursor-pointer"
              title={t('admOpsAExt.common_refreshList')}
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* 4 Stat Overview Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div
          onClick={() => setActiveListTab('LIVE')}
          className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border shadow-sm cursor-pointer transition-all ${
            activeListTab === 'LIVE' ? 'border-cyan-500 ring-1 ring-cyan-500/30 bg-cyan-950/20' : 'border-border hover:border-slate-600'
          }`}
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-medium">{t('admOpsAExt.ug_statLiveTitle')}</span>
            <Globe className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
          </div>
          <div className="text-2xl font-bold font-display text-cyan-700 dark:text-cyan-400">{liveGamesRaw.length}</div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">
            {t('admOpsAExt.ug_statLiveSub', { moreCount: Math.max(0, liveGamesRaw.length - 6) })}
          </div>
        </div>

        <div
          onClick={() => setActiveListTab('PENDING')}
          className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border shadow-sm cursor-pointer transition-all ${
            activeListTab === 'PENDING' ? 'border-amber-500 ring-1 ring-amber-500/30 bg-amber-950/20' : 'border-border hover:border-slate-600'
          }`}
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-medium">{t('admOpsAExt.ug_statPendingTitle')}</span>
            <Clock className={`w-4 h-4 text-amber-600 dark:text-amber-400 ${pendingGamesRaw.length > 0 ? 'animate-pulse' : ''}`} />
          </div>
          <div className="text-2xl font-bold font-display text-amber-600 dark:text-amber-400">{pendingGamesRaw.length}</div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{t('admOpsAExt.ug_statPendingSub')}</div>
        </div>

        <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-border shadow-sm">
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-medium">{t('admOpsAExt.ug_statCodesTitle')}</span>
            <Gift className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-display text-emerald-600 dark:text-emerald-400">{totalExpectedCodes}</div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1">{t('admOpsAExt.ug_statCodesSub')}</div>
        </div>

        <div
          onClick={() => setActiveListTab('API')}
          className={`p-4 rounded-2xl bg-white dark:bg-slate-900 border shadow-sm cursor-pointer transition-all ${
            activeListTab === 'API' ? 'border-purple-500 ring-1 ring-purple-500/30 bg-purple-950/20' : 'border-border hover:border-slate-600'
          }`}
        >
          <div className="flex items-center justify-between text-slate-600 dark:text-slate-400 mb-1">
            <span className="text-xs font-medium">{t('admOpsAExt.ug_statApiTitle')}</span>
            <ShieldCheck className="w-4 h-4 text-purple-600 dark:text-purple-400" />
          </div>
          <div className="text-sm font-bold font-mono text-emerald-600 dark:text-emerald-400 mt-1 flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
            <span>{t('admOpsAExt.common_active')}</span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-1 truncate">POST /api/crawler/ingest-upcoming-games</div>
        </div>
      </div>

      {/* Main 2 Lists Tab Switcher */}
      <div className="flex items-center justify-between gap-3 border-b border-border/80 pb-2">
        <div className="flex items-center gap-2">
          {/* Tab 1 */}
          <button
            type="button"
            onClick={() => setActiveListTab('LIVE')}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeListTab === 'LIVE'
                ? 'bg-gradient-to-r from-cyan-600 to-blue-600 text-white shadow-md shadow-cyan-600/25'
                : 'bg-white dark:bg-slate-900 hover:bg-card-hover text-slate-600 dark:text-slate-400 hover:text-white border border-border'
            }`}
          >
            <Globe className="w-4 h-4 text-cyan-700 dark:text-cyan-300" />
            <span>{t('admOpsAExt.ug_tabLive')}</span>
            <span className="px-2 py-0.5 rounded-full text-xs bg-white dark:bg-slate-900/60 text-cyan-800 dark:text-cyan-200 border border-cyan-400/30">
              {liveGamesRaw.length}
            </span>
          </button>

          {/* Tab 2 */}
          <button
            type="button"
            onClick={() => setActiveListTab('PENDING')}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer relative ${
              activeListTab === 'PENDING'
                ? 'bg-gradient-to-r from-amber-600 to-orange-600 text-white shadow-md shadow-amber-600/25'
                : 'bg-white dark:bg-slate-900 hover:bg-card-hover text-slate-600 dark:text-slate-400 hover:text-white border border-border'
            }`}
          >
            <Clock className="w-4 h-4 text-amber-700 dark:text-amber-300" />
            <span>{t('admOpsAExt.ug_tabPending')}</span>
            <span
              className={`px-2 py-0.5 rounded-full text-xs font-bold ${
                pendingGamesRaw.length > 0
                  ? 'bg-amber-400 text-slate-950 font-extrabold animate-pulse'
                  : 'bg-white dark:bg-slate-900/60 text-amber-800 dark:text-amber-200 border border-amber-400/30'
              }`}
            >
              {pendingGamesRaw.length}
            </span>
          </button>

          {/* Tab 3 */}
          <button
            type="button"
            onClick={() => setActiveListTab('API')}
            className={`px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
              activeListTab === 'API'
                ? 'bg-gradient-to-r from-purple-600 to-indigo-600 text-white shadow-md shadow-purple-600/25'
                : 'bg-white dark:bg-slate-900 hover:bg-card-hover text-slate-600 dark:text-slate-400 hover:text-white border border-border'
            }`}
          >
            <Bot className="w-4 h-4 text-purple-700 dark:text-purple-300" />
            <span>{t('admOpsAExt.ug_tabApi')}</span>
          </button>
        </div>

        {/* Quick action button based on active tab */}
        {activeListTab === 'PENDING' && pendingGamesRaw.length > 0 && (
          <button
            type="button"
            onClick={handleApproveAllPending}
            className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{t('admOpsAExt.ug_btnApproveAllCount', { count: pendingGamesRaw.length })}</span>
          </button>
        )}
      </div>

      {/* ============================================================== */}
      {/* TAB 1: LIVE GAMES                                              */}
      {/* ============================================================== */}
      {activeListTab === 'LIVE' && (
        <div className="space-y-4">
          {/* Information & Reordering Guide Bar */}
          <div className="p-3.5 sm:p-4 rounded-2xl bg-gradient-to-r from-cyan-950/30 via-slate-900 to-card border border-cyan-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/20 border border-cyan-500/30 flex items-center justify-center text-cyan-700 dark:text-cyan-400 shrink-0">
                <ListOrdered className="w-5 h-5" />
              </div>
              <div className="text-xs text-slate-700 dark:text-slate-300">
                <span className="font-bold text-slate-900 dark:text-white text-sm block mb-0.5">
                  {t('admOpsAExt.ug_liveRulesTitle')}
                </span>
                {t('admOpsAExt.ug_liveRulesDesc')}
              </div>
            </div>

            <button
              type="button"
              onClick={handleBulkRandomize}
              className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-600/20 active:scale-95 transition-all cursor-pointer shrink-0"
              title={t('admOpsAExt.ug_btnBulkRandomizeTitle')}
            >
              <Dices className="w-4 h-4" />
              <span>{t('admOpsAExt.ug_btnBulkRandomize')}</span>
            </button>
          </div>

          {/* Search & Sub-Filter Bar */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 p-3 rounded-2xl bg-white dark:bg-slate-900 border border-border">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-600 dark:text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('admOpsAExt.ug_searchPlaceholder')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 focus:outline-none focus:border-cyan-500"
              />
            </div>

            <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-1 rounded-xl border border-border text-xs overflow-x-auto">
              <button
                type="button"
                onClick={() => setLiveSubFilter('ALL')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer whitespace-nowrap ${
                  liveSubFilter === 'ALL' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400 hover:text-white'
                }`}
              >
                {t('admOpsAExt.ug_filterAllCount', { count: liveGamesRaw.length })}
              </button>
              <button
                type="button"
                onClick={() => setLiveSubFilter('TOP6')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer whitespace-nowrap flex items-center gap-1 ${
                  liveSubFilter === 'TOP6' ? 'bg-amber-500 text-slate-950 font-extrabold' : 'text-slate-600 dark:text-slate-400 hover:text-white'
                }`}
              >
                <Star className="w-3 h-3" />
                <span>{t('admOpsAExt.ug_filterTop6Count', { count: Math.min(6, liveGamesRaw.length) })}</span>
              </button>
              <button
                type="button"
                onClick={() => setLiveSubFilter('UPCOMING')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer whitespace-nowrap ${
                  liveSubFilter === 'UPCOMING' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400 hover:text-white'
                }`}
              >
                {t('admOpsAExt.ug_filterUpcomingCount', { count: liveGamesRaw.filter((g) => g.status !== 'LAUNCHED').length })}
              </button>
              <button
                type="button"
                onClick={() => setLiveSubFilter('LAUNCHED')}
                className={`px-2.5 py-1 rounded-lg font-medium transition-all cursor-pointer whitespace-nowrap ${
                  liveSubFilter === 'LAUNCHED' ? 'bg-cyan-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400 hover:text-white'
                }`}
              >
                {t('admOpsAExt.ug_filterLaunchedCount', { count: liveGamesRaw.filter((g) => g.status === 'LAUNCHED').length })}
              </button>
            </div>
          </div>

          {/* Cards Grid */}
          {filteredLiveGames.length === 0 ? (
            <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-border border-dashed space-y-3">
              <Rocket className="w-10 h-10 text-slate-500 mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">{t('admOpsAExt.ug_emptyLiveTitle')}</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                {t('admOpsAExt.ug_emptyLiveDesc')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredLiveGames.map((game) => {
                const globalIndex = liveGamesRaw.findIndex((x) => x.id === game.id);
                const isTop6 = globalIndex >= 0 && globalIndex < 6;
                const countdown = getCountdownDetails(game.releaseDate, t);
                const hasDate = Boolean(game.releaseDate);
                const dateObj = hasDate ? new Date(game.releaseDate as string) : null;
                const formattedDate = (dateObj && !isNaN(dateObj.getTime()))
                  ? dateObj.toLocaleString(localeTag, {
                      hour: '2-digit',
                      minute: '2-digit',
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                    })
                  : (game.releaseDate || t('admOpsAExt.ug_dateUnknown'));

                return (
                  <div
                    key={game.id}
                    className={`group relative rounded-2xl bg-white dark:bg-slate-900 border transition-all duration-200 overflow-hidden shadow-sm flex flex-col justify-between ${
                      isTop6 ? 'border-amber-500/50 shadow-amber-500/5 ring-1 ring-amber-500/20' : 'border-border hover:border-indigo-500/50'
                    }`}
                  >
                    {/* Header: Position Badge & Reorder Controls */}
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/50">
                        {/* Position Badge */}
                        <div className="flex items-center gap-1.5">
                          {isTop6 ? (
                            <span className="px-2.5 py-1 rounded-lg text-xs font-extrabold bg-gradient-to-r from-amber-500/20 to-cyan-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/40 flex items-center gap-1.5 shadow-sm">
                              <Star className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 fill-amber-400" />
                              <span>{t('admOpsAExt.ug_badgeTopShowcase', { rank: globalIndex + 1 })}</span>
                            </span>
                          ) : (
                            <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-500/20 text-indigo-700 dark:text-indigo-300 border border-indigo-500/30 flex items-center gap-1.5">
                              <Layers className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                              <span>{t('admOpsAExt.ug_badgePosModal', { rank: globalIndex + 1 })}</span>
                            </span>
                          )}
                        </div>

                        {/* Order Navigation Controls */}
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleMoveUp(game.id)}
                            disabled={globalIndex <= 0}
                            className={`p-1 rounded-lg border text-xs transition-colors ${
                              globalIndex <= 0
                                ? 'opacity-30 border-transparent text-slate-600 cursor-not-allowed'
                                : 'border-border bg-white dark:bg-slate-900 hover:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-white cursor-pointer'
                            }`}
                            title={t('admOpsAExt.ug_btnMoveUpTitle')}
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>

                          <button
                            type="button"
                            onClick={() => handleMoveDown(game.id)}
                            disabled={globalIndex >= liveGamesRaw.length - 1}
                            className={`p-1 rounded-lg border text-xs transition-colors ${
                              globalIndex >= liveGamesRaw.length - 1
                                ? 'opacity-30 border-transparent text-slate-600 cursor-not-allowed'
                                : 'border-border bg-white dark:bg-slate-900 hover:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-white cursor-pointer'
                            }`}
                            title={t('admOpsAExt.ug_btnMoveDownTitle')}
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>

                          {globalIndex > 0 && (
                            <button
                              type="button"
                              onClick={() => handlePinTop1(game.id)}
                              className="px-2 py-1 rounded-lg border border-amber-500/40 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1"
                              title={t('admOpsAExt.ug_btnPinTop1Title')}
                            >
                              <Star className="w-3 h-3 text-amber-600 dark:text-amber-400 fill-amber-400" />
                              <span>Top 1</span>
                            </button>
                          )}
                        </div>
                      </div>

                      {/* Game Info */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white dark:bg-slate-900 border border-border shrink-0 flex items-center justify-center shadow-inner">
                            {game.iconUrl || (game as any).icon_url ? (
                              <img
                                src={getUpcomingGameIconUrl(game)}
                                alt={game.name}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={(e) => handleUpcomingImageError(e, game)}
                              />
                            ) : (
                              <Rocket className="w-6 h-6 text-indigo-600 dark:text-indigo-400" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-cyan-400 transition-colors truncate">
                                {game.name}
                              </h4>
                              {game.status === 'LAUNCHED' ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 font-semibold">
                                  {t('admOpsAExt.ug_statusLaunched')}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[10px] bg-cyan-500/20 text-cyan-700 dark:text-cyan-300 border border-cyan-500/30 font-semibold">
                                  {t('admOpsAExt.ug_statusUpcoming')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                              <span className="truncate">{game.publisher}</span>
                              <span>•</span>
                              <span className="truncate text-cyan-700 dark:text-cyan-300">{game.category}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Countdown Badge */}
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${countdown.badgeBg}`}>
                        <div className="flex items-center gap-1.5 font-medium">
                          <Calendar className="w-3.5 h-3.5 shrink-0" />
                          <span>{formattedDate}</span>
                        </div>
                        <div className={`text-xs font-bold ${countdown.color}`}>{countdown.text}</div>
                      </div>

                      {/* Order & Subscribers Settings */}
                      <div className="flex items-center justify-between text-[11px] p-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-border/60">
                        <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
                          <Users className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
                          <span className="font-semibold text-slate-900 dark:text-white">{formatNumber(calculateEffectiveSubscribers(game))}</span>
                          <span className="text-[10px] text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_watchersUnit')}</span>
                          {game.subscribersGrowthEnabled && (
                            <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-bold flex items-center gap-0.5 ml-1" title={t('admOpsAExt.ug_hourlyGrowthTitle')}>
                              <TrendingUp className="w-2.5 h-2.5" />
                              +{game.subscribersGrowthRatePerHour || 5}/h
                            </span>
                          )}
                        </div>
                        <div className="text-slate-600 dark:text-slate-400 font-mono text-[10px] flex items-center gap-1">
                          {game.orderGrowthEnabled ? (
                            <span className="text-amber-700 dark:text-amber-300 font-bold flex items-center gap-1" title={t('admOpsAExt.ug_dailyOrderGrowthTitle')}>
                              <TrendingUp className="w-2.5 h-2.5" />
                              <span>{t('admOpsAExt.ug_effectiveOrderLabel', { order: calculateEffectiveOrder(game) })}</span>
                              <span className="text-[9px] text-slate-600 dark:text-slate-400">({(game.orderGrowthRate || 0) > 0 ? `+${game.orderGrowthRate}` : (game.orderGrowthRate || 0)}/d)</span>
                            </span>
                          ) : (
                            <span className="text-slate-700 dark:text-slate-300 font-bold">{t('admOpsAExt.ug_orderLabel', { order: game.displayOrder || 999 })}</span>
                          )}
                        </div>
                      </div>

                      {/* Description */}
                      {game.description && (
                        <p className="text-xs text-slate-700 dark:text-slate-300 line-clamp-2 leading-relaxed">
                          {game.description}
                        </p>
                      )}

                      {/* Expected Giftcodes */}
                      <div className="space-y-1.5 pt-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                          <span className="font-medium flex items-center gap-1 text-slate-700 dark:text-slate-300">
                            <Gift className="w-3.5 h-3.5 text-accent" />
                            <span>{t('admOpsAExt.ug_expectedStarterCodesCount', { count: game.expectedCodes?.length || 0 })}</span>
                          </span>
                          <div className="flex items-center gap-2">
                            {game.expectedCodes && game.expectedCodes.length > 0 && (
                              <button
                                type="button"
                                onClick={() => handleClearExpectedCodes(game.id)}
                                className="text-[10px] text-slate-600 dark:text-slate-400 hover:text-rose-400 flex items-center gap-0.5 transition-colors cursor-pointer"
                                title={t('admOpsAExt.ug_btnClearCodesTitle')}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                                <span>{t('admOpsAExt.ug_btnClearCodes')}</span>
                              </button>
                            )}
                            {game.source && (
                              <span className="text-[10px] text-purple-700 dark:text-purple-300 font-mono bg-purple-950/40 px-1.5 py-0.5 rounded border border-purple-500/20">
                                {game.source}
                              </span>
                            )}
                          </div>
                        </div>

                        {game.expectedCodes && game.expectedCodes.length > 0 ? (
                          <div className="flex flex-wrap gap-1.5">
                            {game.expectedCodes.map((codeStr, cIdx) => (
                              <button
                                key={cIdx}
                                type="button"
                                onClick={() => handleCopyText(codeStr, `code-${game.id}-${cIdx}`)}
                                className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-800 border border-border text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                                title={t('admOpsAExt.ug_btnCopyCodeTitle')}
                              >
                                <span>{codeStr}</span>
                                {copiedKey === `code-${game.id}-${cIdx}` ? (
                                  <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" />
                                ) : (
                                  <Copy className="w-3 h-3 text-slate-500 hover:text-slate-300" />
                                )}
                              </button>
                            ))}
                          </div>
                        ) : (
                          <div className="text-[11px] text-slate-500 italic">{t('admOpsAExt.ug_noExpectedCodes')}</div>
                        )}
                      </div>
                    </div>

                    {/* Footer Actions */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-t border-border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        {game.preRegUrl && (
                          <a
                            href={game.preRegUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-800 text-[11px] text-cyan-700 dark:text-cyan-400 hover:text-cyan-300 border border-border flex items-center gap-1 transition-colors"
                          >
                            <Globe className="w-3 h-3" />
                            <span>{t('admOpsAExt.ug_btnPreReg')}</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}

                        <button
                          type="button"
                          onClick={() => handleMoveToPending(game.id)}
                          className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 hover:bg-amber-950/40 text-[11px] text-amber-700 dark:text-amber-300 hover:text-amber-200 border border-border hover:border-amber-500/40 flex items-center gap-1 transition-colors cursor-pointer"
                          title={t('admOpsAExt.ug_btnMovePendingTitle')}
                        >
                          <PauseCircle className="w-3 h-3 text-amber-600 dark:text-amber-400" />
                          <span>{t('admOpsAExt.ug_btnMovePending')}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        {game.status !== 'LAUNCHED' && (
                          <button
                            type="button"
                            onClick={() => handleLaunchGame(game)}
                            className="px-2.5 py-1 rounded-lg bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-[11px] flex items-center gap-1 shadow-sm transition-all cursor-pointer active:scale-95"
                            title={t('admOpsAExt.ug_btnLaunchTitle')}
                          >
                            <Rocket className="w-3 h-3" />
                            <span>{t('admOpsAExt.ug_btnLaunch')}</span>
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(game)}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                          title={t('admOpsAExt.common_editInfo')}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDeletingGame(game);
                            setIsDeleteOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title={t('admOpsAExt.ug_btnDeleteUpcomingTitle')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 2: PENDING APPROVAL QUEUE                                  */}
      {/* ============================================================== */}
      {activeListTab === 'PENDING' && (
        <div className="space-y-4">
          {/* Information & Explanation */}
          <div className="p-4 rounded-2xl bg-gradient-to-r from-amber-950/30 via-slate-900 to-card border border-amber-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-amber-500/20 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                <Clock className="w-5 h-5 animate-pulse" />
              </div>
              <div className="text-xs text-slate-700 dark:text-slate-300">
                <span className="font-bold text-slate-900 dark:text-white text-sm block mb-0.5">
                  {t('admOpsAExt.ug_pendingInfoTitle')}
                </span>
                {t('admOpsAExt.ug_pendingInfoDesc')}
              </div>
            </div>

            {pendingGamesRaw.length > 0 && (
              <button
                type="button"
                onClick={handleApproveAllPending}
                className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1.5 shadow-md shadow-emerald-600/20 active:scale-95 transition-all cursor-pointer whitespace-nowrap self-end md:self-auto shrink-0"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{t('admOpsAExt.ug_btnApproveAllGames', { count: pendingGamesRaw.length })}</span>
              </button>
            )}
          </div>

          {/* Pending Cards */}
          {filteredPendingGames.length === 0 ? (
            <div className="p-12 text-center rounded-2xl bg-white dark:bg-slate-900 border border-border border-dashed space-y-3">
              <CheckCircle2 className="w-10 h-10 text-emerald-600 dark:text-emerald-400 mx-auto" />
              <div className="text-sm font-bold text-slate-900 dark:text-white">{t('admOpsAExt.ug_emptyPendingTitle')}</div>
              <p className="text-xs text-slate-600 dark:text-slate-400 max-w-sm mx-auto">
                {t('admOpsAExt.ug_emptyPendingDesc')}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {filteredPendingGames.map((game) => {
                const countdown = getCountdownDetails(game.releaseDate, t);
                const hasDate = Boolean(game.releaseDate);
                const dateObj = hasDate ? new Date(game.releaseDate as string) : null;
                const formattedDate = (dateObj && !isNaN(dateObj.getTime()))
                  ? dateObj.toLocaleString(localeTag, {
                      hour: '2-digit',
                      minute: '2-digit',
                      day: '2-digit',
                      month: '2-digit',
                      year: 'numeric',
                    })
                  : (game.releaseDate || t('admOpsAExt.ug_dateUnknown'));

                return (
                  <div
                    key={game.id}
                    className="group relative rounded-2xl bg-white dark:bg-slate-900 border border-amber-500/30 hover:border-amber-400/60 transition-all duration-200 overflow-hidden shadow-sm flex flex-col justify-between"
                  >
                    <div className="p-4 space-y-3">
                      <div className="flex items-center justify-between gap-2 pb-2 border-b border-border/50">
                        <span className="px-2.5 py-1 rounded-lg text-xs font-bold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 flex items-center gap-1.5">
                          <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                          <span>{t('admOpsAExt.ug_badgePendingApproval')}</span>
                        </span>

                        <span className="text-[10px] text-slate-600 dark:text-slate-400 font-mono">
                          {t('admOpsAExt.ug_sourcePrefix')}{' '}
                          <span className="text-purple-700 dark:text-purple-300 font-semibold">{game.source || t('admOpsAExt.ug_pineAssistant')}</span>
                        </span>
                      </div>

                      {/* Game Info */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-xl overflow-hidden bg-white dark:bg-slate-900 border border-border shrink-0 flex items-center justify-center shadow-inner">
                            {game.iconUrl || (game as any).icon_url ? (
                              <img
                                src={getUpcomingGameIconUrl(game)}
                                alt={game.name}
                                className="w-full h-full object-cover"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                                onError={(e) => handleUpcomingImageError(e, game)}
                              />
                            ) : (
                              <Rocket className="w-6 h-6 text-amber-600 dark:text-amber-400" />
                            )}
                          </div>

                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h4 className="font-bold text-sm text-slate-900 dark:text-white group-hover:text-amber-400 transition-colors truncate">
                                {game.name}
                              </h4>
                              {game.icon_verified ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 flex items-center gap-1" title={game.icon_source || t('admOpsAExt.ug_officialStore')}>
                                  {t('admOpsAExt.ug_logoVerified')}
                                </span>
                              ) : (game.iconUrl || (game as any).icon_url) ? (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                                  {t('admOpsAExt.ug_logoPendingVerify')}
                                </span>
                              ) : (
                                <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30">
                                  {t('admOpsAExt.ug_logoMissing')}
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 flex items-center gap-2 mt-0.5">
                              <span className="truncate">{game.publisher}</span>
                              <span>•</span>
                              <span className="truncate text-amber-700 dark:text-amber-300">{game.category}</span>
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* Countdown badge */}
                      <div className={`p-2.5 rounded-xl border flex items-center justify-between text-xs ${countdown.badgeBg}`}>
                        <div className="flex items-center gap-1.5 font-medium">
                          <Calendar className="w-3.5 h-3.5 shrink-0" />
                          <span>{formattedDate}</span>
                        </div>
                        <div className={`text-xs font-bold ${countdown.color}`}>{countdown.text}</div>
                      </div>

                      {/* Expected codes */}
                      {game.expectedCodes && game.expectedCodes.length > 0 && (
                        <div className="space-y-1">
                          <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 font-medium">
                            <span>{t('admOpsAExt.ug_expectedGiftcodesCount', { count: game.expectedCodes.length })}</span>
                            <button
                              type="button"
                              onClick={() => handleClearExpectedCodes(game.id)}
                              className="text-[10px] text-slate-600 dark:text-slate-400 hover:text-rose-400 flex items-center gap-0.5 transition-colors cursor-pointer"
                              title={t('admOpsAExt.ug_btnClearCodesTitle')}
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              <span>{t('admOpsAExt.ug_btnClearCodes')}</span>
                            </button>
                          </div>
                          <div className="flex flex-wrap gap-1">
                            {game.expectedCodes.map((codeStr, cIdx) => (
                              <span
                                key={cIdx}
                                className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 border border-border text-[10px] font-mono text-emerald-600 dark:text-emerald-400"
                              >
                                {codeStr}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Footer Actions in Pending */}
                    <div className="p-3 bg-slate-50 dark:bg-slate-950/60 border-t border-border flex items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApproveGame(game.id, false)}
                          className="px-3 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1 shadow-sm transition-all cursor-pointer active:scale-95"
                          title={t('admOpsAExt.ug_btnApproveWebTitle')}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{t('admOpsAExt.ug_btnApproveWeb')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleApproveGame(game.id, true)}
                          className="px-2.5 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold text-xs flex items-center gap-1 transition-all cursor-pointer active:scale-95"
                          title={t('admOpsAExt.ug_btnApprovePinTopTitle')}
                        >
                          <Star className="w-3 h-3 text-amber-600 dark:text-amber-400 fill-amber-400" />
                          <span>{t('admOpsAExt.ug_btnApprovePinTop6')}</span>
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleOpenEditModal(game)}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
                          title={t('admOpsAExt.ug_btnEditBeforeApproveTitle')}
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => {
                            setDeletingGame(game);
                            setIsDeleteOpen(true);
                          }}
                          className="p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-rose-400 hover:bg-rose-950/30 transition-colors cursor-pointer"
                          title={t('admOpsAExt.ug_btnRejectPendingTitle')}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================================================== */}
      {/* TAB 3: API GATEWAY FOR PINE ASSISTANT & MUSE BOT               */}
      {/* ============================================================== */}
      {activeListTab === 'API' && (
        <div className="space-y-6">
          {/* API Credentials Card */}
          <div className="p-5 rounded-2xl bg-white dark:bg-slate-900 border border-purple-500/30 shadow-md space-y-4">
            <div className="flex items-center justify-between gap-3 border-b border-border/80 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-xl bg-purple-500/20 text-purple-600 dark:text-purple-400">
                  <Key className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                    {t('admOpsAExt.ug_apiCredsTitle')}
                  </h3>
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    {t('admOpsAExt.ug_apiCredsDesc')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowApiKey(!showApiKey)}
                className="px-2.5 py-1.5 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-800 text-slate-700 dark:text-slate-300 hover:text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer border border-border shrink-0"
                title={showApiKey ? t('admOpsAExt.common_hideApiKeyTitle') : t('admOpsAExt.common_showApiKeyTitle')}
              >
                {showApiKey ? <EyeOff className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" /> : <Eye className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />}
                <span>{showApiKey ? t('admOpsAExt.common_hideApiKey') : t('admOpsAExt.common_showApiKey')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_apiEndpointLabel')}</label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={apiEndpointUrl}
                    className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs font-mono text-cyan-700 dark:text-cyan-300 select-all"
                  />
                  <button
                    type="button"
                    onClick={() => handleCopyText(apiEndpointUrl, 'endpoint')}
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-800 border border-border text-slate-700 dark:text-slate-300 hover:text-white transition-all cursor-pointer"
                    title={t('admOpsAExt.common_copyUrl')}
                  >
                    {copiedKey === 'endpoint' ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>{t('admOpsAExt.ug_apiKeyLabel')}</span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">{t('admOpsAExt.ug_apiKeySharedHint')}</span>
                </label>
                <div className="flex items-center gap-2">
                  <div className="relative flex-1 flex items-center">
                    <input
                      type={showApiKey ? 'text' : 'password'}
                      readOnly
                      value={crawlerConfig.apiKey || t('admOpsAExt.ug_notConfigured')}
                      className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 pr-10 text-xs font-mono text-emerald-600 dark:text-emerald-400 select-all font-semibold tracking-wider"
                    />
                    <button
                      type="button"
                      onClick={() => setShowApiKey(!showApiKey)}
                      className="absolute right-2 p-1.5 rounded-lg text-slate-600 dark:text-slate-400 hover:text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer"
                      title={showApiKey ? t('admOpsAExt.common_hideApiKeyTitle') : t('admOpsAExt.common_showApiKeyTitle')}
                    >
                      {showApiKey ? <EyeOff className="w-4 h-4 text-amber-600 dark:text-amber-400" /> : <Eye className="w-4 h-4 text-slate-600 dark:text-slate-400" />}
                    </button>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleCopyText(crawlerConfig.apiKey || '', 'key')}
                    className="p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-slate-800 border border-border text-slate-700 dark:text-slate-300 hover:text-white transition-all cursor-pointer shrink-0"
                    title={t('admOpsAExt.common_copyApiKey')}
                  >
                    {copiedKey === 'key' ? <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Supported Actions Guide */}
            <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900/80 border border-border/80 text-xs text-slate-700 dark:text-slate-300 space-y-2.5">
              <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between">
                <div className="flex items-center gap-1.5">
                  <Terminal className="w-4 h-4 text-purple-600 dark:text-purple-400" />
                  <span>{t('admOpsAExt.ug_apiActionsTitle')}</span>
                </div>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-mono font-medium">{t('admOpsAExt.ug_apiAntiDefaultBadge')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-[11px]">
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-cyan-700 dark:text-cyan-400 font-mono">action: "ingest"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionIngestDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-emerald-600 dark:text-emerald-400 font-mono">action: "set_status"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionSetStatusDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-rose-600 dark:text-rose-400 font-mono">action: "clear_expected_codes"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionClearCodesDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-blue-400 font-mono">action: "update_icon"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionUpdateIconDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-teal-400 font-mono">action: "approve"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionApproveDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-amber-600 dark:text-amber-400 font-mono">action: "reorder"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionReorderDesc')}
                  </div>
                </div>
                <div className="p-2.5 rounded-lg bg-white dark:bg-slate-900 border border-border">
                  <div className="font-bold text-purple-600 dark:text-purple-400 font-mono">action: "delete" / "reject"</div>
                  <div className="text-slate-600 dark:text-slate-400 mt-1">
                    {t('admOpsAExt.ug_apiActionDeleteDesc')}
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Test Console & Code Snippets */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Interactive Test Console */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-border space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Play className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{t('admOpsAExt.ug_testConsoleTitle')}</span>
                </span>

                <div className="flex items-center gap-1.5 flex-wrap">
                  <select
                    onChange={(e) => {
                      const val = e.target.value;
                      const rawKey = showApiKey ? (crawlerConfig.apiKey || 'YOUR_API_KEY') : '••••••••••••••••';
                      if (val === 'ingest_safe') {
                        setTestPayloadJson(JSON.stringify({
                          apiKey: rawKey,
                          botName: t('admOpsAExt.ug_pineAssistant'),
                          action: 'ingest',
                          directPublish: true,
                          games: [
                            {
                              name: 'Hiep Khach Hanh',
                              slug: 'hiep-khach-hanh',
                              publisher: 'VTC Mobile',
                              releaseDate: '2026-11-01T10:00:00+07:00',
                              category: t('admOpsAExt.ug_sampleCategoryWuxia'),
                              platform: 'Android, iOS',
                              status: 'UPCOMING',
                              expectedCodes: ['HIEPKHACHHANH', 'HKHVTC']
                            }
                          ]
                        }, null, 2));
                      } else if (val === 'set_status_upcoming') {
                        setTestPayloadJson(JSON.stringify({
                          apiKey: rawKey,
                          botName: t('admOpsAExt.ug_pineAssistant'),
                          action: 'set_status',
                          name: 'Hiep Khach Hanh',
                          status: 'UPCOMING',
                          pinToTop: true
                        }, null, 2));
                      } else if (val === 'clear_codes') {
                        setTestPayloadJson(JSON.stringify({
                          apiKey: rawKey,
                          botName: t('admOpsAExt.ug_pineAssistant'),
                          action: 'clear_expected_codes',
                          name: 'Monster Hunter Outlanders'
                        }, null, 2));
                      } else if (val === 'reorder') {
                        setTestPayloadJson(JSON.stringify({
                          apiKey: rawKey,
                          botName: t('admOpsAExt.ug_pineAssistant'),
                          action: 'reorder',
                          orderedIds: ['ug_strinova_vn', 'ug_tien_gioi', 'ug_hiep_khach_hanh', 'ug_monster_hunter_outlanders']
                        }, null, 2));
                      } else if (val === 'update_icon') {
                        setTestPayloadJson(JSON.stringify({
                          apiKey: rawKey,
                          botName: t('admOpsAExt.ug_pineAssistant'),
                          action: 'update_icon',
                          name: 'Hiep Khach Hanh',
                          iconUrl: '/game_icons/hiep-khach-hanh.webp'
                        }, null, 2));
                      }
                    }}
                    className="bg-white dark:bg-slate-900 border border-border rounded-lg px-2 py-1 text-[11px] text-slate-700 dark:text-slate-300 focus:outline-none"
                    defaultValue="ingest_safe"
                  >
                    <option value="ingest_safe">{t('admOpsAExt.ug_sampleOpt1')}</option>
                    <option value="set_status_upcoming">{t('admOpsAExt.ug_sampleOpt2')}</option>
                    <option value="clear_codes">{t('admOpsAExt.ug_sampleOpt3')}</option>
                    <option value="reorder">{t('admOpsAExt.ug_sampleOpt4')}</option>
                    <option value="update_icon">{t('admOpsAExt.ug_sampleOpt5')}</option>
                  </select>

                  <button
                    type="button"
                    onClick={handleRunApiTest}
                    disabled={isExecutingApiTest}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 transition-all cursor-pointer shadow-sm active:scale-95"
                  >
                    {isExecutingApiTest ? (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Send className="w-3.5 h-3.5" />
                    )}
                    <span>{t('admOpsAExt.ug_btnSendTest')}</span>
                  </button>
                </div>
              </div>

              <textarea
                rows={12}
                value={testPayloadJson}
                onChange={(e) => setTestPayloadJson(e.target.value)}
                className="w-full bg-slate-50 dark:bg-slate-950 border border-border rounded-xl p-3 text-xs font-mono text-cyan-700 dark:text-cyan-300 focus:outline-none focus:border-purple-500 resize-none"
              />

              {apiTestResponse && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-border space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_responseResultLabel')}</span>
                    <span
                      className={`font-mono font-bold ${
                        apiTestResponse.ok ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      HTTP {apiTestResponse.status} {apiTestResponse.statusText}
                    </span>
                  </div>
                  <pre className="text-[11px] font-mono text-slate-300 max-h-40 overflow-y-auto whitespace-pre-wrap">
                    {JSON.stringify(apiTestResponse.data, null, 2)}
                  </pre>
                </div>
              )}
            </div>

            {/* Code Snippets */}
            <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-border space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Code2 className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
                  <span>{t('admOpsAExt.ug_codeSnippetsTitle')}</span>
                </span>
                <div className="flex items-center gap-1 bg-white dark:bg-slate-900 p-0.5 rounded-lg border border-border text-xs">
                  <button
                    type="button"
                    onClick={() => setApiSnippetLang('python')}
                    className={`px-2 py-0.5 rounded font-mono ${
                      apiSnippetLang === 'python' ? 'bg-purple-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Python
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiSnippetLang('curl')}
                    className={`px-2 py-0.5 rounded font-mono ${
                      apiSnippetLang === 'curl' ? 'bg-purple-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    cURL
                  </button>
                  <button
                    type="button"
                    onClick={() => setApiSnippetLang('js')}
                    className={`px-2 py-0.5 rounded font-mono ${
                      apiSnippetLang === 'js' ? 'bg-purple-600 text-white font-bold' : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    JS/TS
                  </button>
                </div>
              </div>

              <div className="relative">
                <pre className="p-3 rounded-xl bg-slate-950 border border-border text-[11px] font-mono text-slate-300 overflow-x-auto max-h-[360px] leading-relaxed">
                  {apiSnippetLang === 'python' &&
`import requests

url = "${apiEndpointUrl}"
headers = {
    "Content-Type": "application/json",
    "X-API-Key": "${displayedApiKey}"
}

# ${t('admOpsAExt.ug_snippetCommentIngest')}
payload = {
    "botName": "${t('admOpsAExt.ug_pineAssistant')}",
    "action": "ingest",
    "directPublish": True,  # ${t('admOpsAExt.ug_snippetCommentDirectPublish')}
    "games": [
        {
            "name": "Hiep Khach Hanh",
            "slug": "hiep-khach-hanh",
            "publisher": "VTC Mobile",
            "releaseDate": "2026-11-01T10:00:00+07:00",
            "category": "${t('admOpsAExt.ug_sampleCategoryWuxia')}",
            "platform": "Android, iOS",
            "status": "UPCOMING",
            "expectedCodes": []  # ${t('admOpsAExt.ug_snippetCommentEmptyCodes')}
        }
    ]
}

# ${t('admOpsAExt.ug_snippetCommentSetStatus')}
# payload = {"action": "set_status", "name": "Hiep Khach Hanh", "status": "UPCOMING", "pinToTop": True}

# ${t('admOpsAExt.ug_snippetCommentClearCodes')}
# payload = {"action": "clear_expected_codes", "name": "Monster Hunter Outlanders"}

response = requests.post(url, json=payload, headers=headers)
print("Response:", response.status_code, response.json())`}

                  {apiSnippetLang === 'curl' &&
`# ${t('admOpsAExt.ug_snippetCurlComment1')}
curl -X POST "${apiEndpointUrl}" \\
  -H "Content-Type: application/json" \\
  -H "X-API-Key: ${displayedApiKey}" \\
  -d '{
    "botName": "${t('admOpsAExt.ug_pineAssistant')}",
    "action": "ingest",
    "directPublish": true,
    "games": [
      {
        "name": "Hiep Khach Hanh",
        "slug": "hiep-khach-hanh",
        "publisher": "VTC Mobile",
        "releaseDate": "2026-11-01T10:00:00+07:00",
        "category": "${t('admOpsAExt.ug_sampleCategoryWuxia')}",
        "expectedCodes": []
      }
    ]
  }'

# ${t('admOpsAExt.ug_snippetCurlComment2')}
# curl -X POST "${apiEndpointUrl}" -H "Content-Type: application/json" -H "X-API-Key: ${displayedApiKey}" -d '{"action": "set_status", "name": "Hiep Khach Hanh", "status": "UPCOMING"}'`}

                  {apiSnippetLang === 'js' &&
`async function manageUpcomingGame() {
  const res = await fetch("${apiEndpointUrl}", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-API-Key": "${displayedApiKey}"
    },
    body: JSON.stringify({
      botName: "${t('admOpsAExt.ug_pineAssistant')}",
      action: "set_status",
      name: "Hiep Khach Hanh",
      status: "UPCOMING", // ${t('admOpsAExt.ug_snippetJsCommentStatus')}
      pinToTop: true
    })
  });
  const data = await res.json();
  console.log(data);
}`}
                </pre>
                <button
                  type="button"
                  onClick={() => {
                    const botName = t('admOpsAExt.ug_pineAssistant');
                    const snippet =
                      apiSnippetLang === 'python'
                        ? `import requests\n\nurl = "${apiEndpointUrl}"\nheaders = {"Content-Type": "application/json", "X-API-Key": "${crawlerConfig.apiKey}"}\npayload = {"botName": "${botName}", "action": "ingest", "games": [{"name": "Strinova VN", "slug": "strinova-vn", "publisher": "Gzone", "releaseDate": "2026-10-23T10:00:00+07:00", "status": "PENDING", "expectedCodes": ["STRINOVAOB"]}]}\nres = requests.post(url, json=payload, headers=headers)\nprint(res.json())`
                        : `curl -X POST "${apiEndpointUrl}" -H "Content-Type: application/json" -H "X-API-Key: ${crawlerConfig.apiKey}" -d '{"botName": "${botName}", "action": "ingest", "games": [{"name": "Strinova VN", "slug": "strinova-vn", "status": "PENDING"}]}'`;
                    handleCopyText(snippet, 'snippet');
                  }}
                  className="absolute top-2 right-2 p-1.5 rounded-lg bg-white dark:bg-slate-900 hover:bg-slate-800 border border-border text-slate-700 dark:text-slate-300 transition-all cursor-pointer"
                  title={t('admOpsAExt.common_copyCode')}
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ============================================================== */}
      {/* FORM MODAL: ADD / EDIT UPCOMING GAME                           */}
      {/* ============================================================== */}
      <FormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingGame(null);
        }}
        title={editingGame?.id ? t('admOpsAExt.ug_modalEditTitle') : t('admOpsAExt.ug_modalAddTitle')}
        subtitle={t('admOpsAExt.ug_modalSubtitle')}
        maxWidth="2xl"
      >
        <form onSubmit={handleFormSubmit} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Game Name */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('admOpsAExt.ug_fieldGameName')} <span className="text-rose-600 dark:text-rose-400">*</span>
              </label>
              <input
                type="text"
                required
                value={editingGame?.name || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, name: e.target.value }))}
                placeholder={t('admOpsAExt.ug_placeholderGameName')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Slug */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldSlug')}</label>
              <input
                type="text"
                value={editingGame?.slug || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, slug: e.target.value }))}
                placeholder={t('admOpsAExt.ug_placeholderSlug')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Publisher */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldPublisher')}</label>
              <input
                type="text"
                value={editingGame?.publisher || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, publisher: e.target.value }))}
                placeholder={t('admOpsAExt.ug_placeholderPublisher')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Release Date */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                {t('admOpsAExt.ug_fieldReleaseDate')}{' '}
                <span className="text-slate-600 dark:text-slate-400 font-normal">{t('admOpsAExt.ug_fieldReleaseDateHint')}</span>
              </label>
              <input
                type="datetime-local"
                value={editingGame?.releaseDate ? editingGame.releaseDate.slice(0, 16) : ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, releaseDate: e.target.value }))}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Category */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldCategory')}</label>
              <input
                type="text"
                value={editingGame?.category || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, category: e.target.value }))}
                placeholder={t('admOpsAExt.ug_placeholderCategory')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>

            {/* Platform */}
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldPlatform')}</label>
              <input
                type="text"
                value={editingGame?.platform || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, platform: e.target.value }))}
                placeholder="Android, iOS, PC"
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Icon & Banner */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldIcon')}</label>
              <ImageUploadInput
                value={editingGame?.iconUrl || ''}
                onChange={(url) => setEditingGame((prev) => ({ ...prev, iconUrl: url }))}
                placeholder={t('admOpsAExt.ug_placeholderIcon')}
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldPreRegUrl')}</label>
              <input
                type="url"
                value={editingGame?.preRegUrl || ''}
                onChange={(e) => setEditingGame((prev) => ({ ...prev, preRegUrl: e.target.value }))}
                placeholder={t('admOpsAExt.ug_placeholderPreRegUrl')}
                className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
              />
            </div>
          </div>

          {/* Expected Codes */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
              <span>{t('admOpsAExt.ug_fieldExpectedCodes')}</span>
              <span className="text-[10px] text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_fieldExpectedCodesHint')}</span>
            </label>
            <textarea
              rows={2}
              value={expectedCodesInput}
              onChange={(e) => setExpectedCodesInput(e.target.value)}
              placeholder={t('admOpsAExt.ug_placeholderExpectedCodes')}
              className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs font-mono text-emerald-600 dark:text-emerald-400 focus:outline-none focus:border-cyan-500 resize-none"
            />
          </div>

          {/* Description */}
          <div className="space-y-1">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300">{t('admOpsAExt.ug_fieldDescription')}</label>
            <textarea
              rows={2}
              value={editingGame?.description || ''}
              onChange={(e) => setEditingGame((prev) => ({ ...prev, description: e.target.value }))}
              placeholder={t('admOpsAExt.ug_placeholderDescription')}
              className="w-full bg-white dark:bg-slate-900 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500 resize-none"
            />
          </div>

          {/* Status Classification */}
          <div className="p-3 rounded-xl bg-white dark:bg-slate-900/60 border border-border">
            <label className="text-xs font-semibold text-slate-700 dark:text-slate-300 block mb-1.5">
              {t('admOpsAExt.ug_fieldStatusLabel')}
            </label>
            <select
              value={editingGame?.status || 'UPCOMING'}
              onChange={(e) => setEditingGame((prev) => ({ ...prev, status: e.target.value as any }))}
              className="w-full bg-slate-50 dark:bg-slate-950 border border-border rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-cyan-500"
            >
              <option value="UPCOMING">{t('admOpsAExt.ug_optStatusUpcoming')}</option>
              <option value="PENDING">{t('admOpsAExt.ug_optStatusPending')}</option>
              <option value="LAUNCHED">{t('admOpsAExt.ug_optStatusLaunched')}</option>
              <option value="CANCELLED">{t('admOpsAExt.ug_optStatusCancelled')}</option>
            </select>
          </div>

          {/* Display Order & Subscribers Settings */}
          <div className="p-4 rounded-2xl bg-gradient-to-b from-slate-900/90 to-slate-950 border border-cyan-500/20 space-y-4">
            <div className="flex items-center justify-between border-b border-border/50 pb-2.5">
              <div className="flex items-center gap-2">
                <SlidersHorizontal className="w-4 h-4 text-cyan-700 dark:text-cyan-400" />
                <span className="text-xs font-bold text-slate-900 dark:text-white uppercase tracking-wider">
                  {t('admOpsAExt.ug_growthSectionTitle')}
                </span>
              </div>
              <span className="text-[10px] text-cyan-700 dark:text-cyan-300 bg-cyan-950/60 border border-cyan-500/30 px-2 py-0.5 rounded-full font-mono">
                {t('admOpsAExt.ug_growthSectionBadge')}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* CARD 1: DISPLAY ORDER */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-border/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <ListOrdered className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                    <span>{t('admOpsAExt.ug_displayOrderCardTitle')}</span>
                  </span>
                  <span className="text-[10px] text-amber-700 dark:text-amber-300 font-medium">{t('admOpsAExt.ug_displayOrderTopHint')}</span>
                </div>

                {/* Current Value + Random Button */}
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <label className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">{t('admOpsAExt.ug_currentValueLabel')}</label>
                    <input
                      type="number"
                      step="any"
                      min={0.1}
                      max={999}
                      value={editingGame?.displayOrder ?? 1}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingGame((prev) => ({
                          ...prev,
                          displayOrder: val === '' ? ('' as any) : val,
                        }));
                      }}
                      onBlur={(e) => {
                        const parsed = parseFloat(e.target.value);
                        setEditingGame((prev) => ({
                          ...prev,
                          displayOrder: isNaN(parsed) ? 1 : Math.max(0.1, Number(parsed.toFixed(2))),
                        }));
                      }}
                      placeholder={t('admOpsAExt.ug_placeholderDisplayOrder')}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const min = Number(editingGame?.orderMinRange) || 1;
                      const max = Number(editingGame?.orderMaxRange) || 20;
                      const step = (min % 1 !== 0 || max % 1 !== 0) ? 0.5 : 1;
                      const rand = generateRandomInRange(min, max, step);
                      setEditingGame((prev) => ({ ...prev, displayOrder: rand }));
                      onShowToast(t('admOpsAExt.ug_toastRandomGeneratedTitle'), t('admOpsAExt.ug_toastRandomOrderDesc', { val: rand }), 'info');
                    }}
                    className="self-end px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-500 hover:to-orange-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
                    title={t('admOpsAExt.ug_btnRandomOrderTitle')}
                  >
                    <Dices className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.ug_btnRandomize')}</span>
                  </button>
                </div>

                {/* Range Settings (Min - Max) */}
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-border/50 space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                    <span>{t('admOpsAExt.ug_rangeSettingsLabel')}</span>
                    <span className="text-slate-600 dark:text-slate-400 font-mono">[{editingGame?.orderMinRange ?? 1} - {editingGame?.orderMaxRange ?? 20}]</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-600 dark:text-slate-400 block">Min</span>
                      <input
                        type="number"
                        step="any"
                        min={0.1}
                        value={editingGame?.orderMinRange ?? 1}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingGame((prev) => ({
                            ...prev,
                            orderMinRange: val === '' ? ('' as any) : val,
                          }));
                        }}
                        onBlur={(e) => {
                          const parsed = parseFloat(e.target.value);
                          setEditingGame((prev) => ({
                            ...prev,
                            orderMinRange: isNaN(parsed) ? 1 : Math.max(0.1, Number(parsed.toFixed(2))),
                          }));
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-border rounded px-2 py-1 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-600 dark:text-slate-400 block">Max</span>
                      <input
                        type="number"
                        step="any"
                        min={0.1}
                        value={editingGame?.orderMaxRange ?? 20}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingGame((prev) => ({
                            ...prev,
                            orderMaxRange: val === '' ? ('' as any) : val,
                          }));
                        }}
                        onBlur={(e) => {
                          const parsed = parseFloat(e.target.value);
                          setEditingGame((prev) => ({
                            ...prev,
                            orderMaxRange: isNaN(parsed) ? 20 : Math.max(0.1, Number(parsed.toFixed(2))),
                          }));
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-border rounded px-2 py-1 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Growth Over Time */}
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-border/50 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!editingGame?.orderGrowthEnabled}
                      onChange={(e) => setEditingGame((prev) => ({
                        ...prev,
                        orderGrowthEnabled: e.target.checked,
                        growthAnchorTime: prev?.growthAnchorTime || new Date().toISOString(),
                      }))}
                      className="rounded border-border bg-white dark:bg-slate-900 text-cyan-500 focus:ring-0 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      {t('admOpsAExt.ug_autoOrderGrowthLabel')}
                    </span>
                  </label>

                  {editingGame?.orderGrowthEnabled && (
                    <div className="space-y-2 pt-1 border-t border-border/40 text-[10px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_dailyChangeRateLabel')}</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="0.5"
                            value={editingGame?.orderGrowthRate ?? 0}
                            onChange={(e) => setEditingGame((prev) => ({ ...prev, orderGrowthRate: parseFloat(e.target.value) || 0 }))}
                            className="w-16 bg-white dark:bg-slate-900 border border-border rounded px-1.5 py-0.5 text-xs text-slate-900 dark:text-white font-mono text-center focus:outline-none focus:border-cyan-500"
                          />
                          <span className="text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_perDayUnit')}</span>
                        </div>
                      </div>
                      <div className="text-[10px] text-cyan-700 dark:text-cyan-300 bg-cyan-950/40 p-1.5 rounded border border-cyan-500/20 flex items-center justify-between">
                        <span>{t('admOpsAExt.ug_currentEffectiveOrderLabel')}</span>
                        <strong className="text-slate-900 dark:text-white font-mono font-bold">
                          #{calculateEffectiveOrder(editingGame as any)}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {/* CARD 2: SUBSCRIBERS COUNT */}
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-border/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <Users className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
                    <span>{t('admOpsAExt.ug_subscribersCardTitle')}</span>
                  </span>
                  <span className="text-[10px] text-cyan-700 dark:text-cyan-300 font-medium">{t('admOpsAExt.ug_shownOnWebCard')}</span>
                </div>

                {/* Current Value + Random Button */}
                <div className="flex items-center gap-2">
                  <div className="flex-1">
                    <label className="text-[10px] text-slate-600 dark:text-slate-400 block mb-0.5">{t('admOpsAExt.ug_currentValueLabel')}</label>
                    <input
                      type="number"
                      step="any"
                      min={0}
                      value={editingGame?.subscribersCount ?? 1200}
                      onChange={(e) => {
                        const val = e.target.value;
                        setEditingGame((prev) => ({
                          ...prev,
                          subscribersCount: val === '' ? ('' as any) : val,
                        }));
                      }}
                      onBlur={(e) => {
                        const parsed = parseFloat(e.target.value);
                        setEditingGame((prev) => ({
                          ...prev,
                          subscribersCount: isNaN(parsed) ? 0 : Math.max(0, Math.round(parsed)),
                        }));
                      }}
                      placeholder={t('admOpsAExt.ug_placeholderSubscribers')}
                      className="w-full bg-slate-50 dark:bg-slate-950 border border-border rounded-lg px-2.5 py-1.5 text-xs text-slate-900 dark:text-white font-mono font-bold focus:outline-none focus:border-cyan-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const min = Number(editingGame?.subscribersMinRange) || 500;
                      const max = Number(editingGame?.subscribersMaxRange) || 3500;
                      const rand = generateRandomInRange(min, max, 1);
                      setEditingGame((prev) => ({ ...prev, subscribersCount: rand }));
                      onShowToast(
                        t('admOpsAExt.ug_toastRandomGeneratedTitle'),
                        t('admOpsAExt.ug_toastRandomSubsDesc', { count: formatNumber(rand) }),
                        'info'
                      );
                    }}
                    className="self-end px-3 py-1.5 rounded-lg bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-bold flex items-center gap-1.5 shadow-sm active:scale-95 transition-all cursor-pointer"
                    title={t('admOpsAExt.ug_btnRandomSubsTitle')}
                  >
                    <Dices className="w-3.5 h-3.5" />
                    <span>{t('admOpsAExt.ug_btnRandomize')}</span>
                  </button>
                </div>

                {/* Range Settings (Min - Max) */}
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-border/50 space-y-1.5">
                  <div className="text-[10px] font-semibold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                    <span>{t('admOpsAExt.ug_rangeSettingsLabel')}</span>
                    <span className="text-slate-600 dark:text-slate-400 font-mono">[{editingGame?.subscribersMinRange ?? 500} - {editingGame?.subscribersMaxRange ?? 3500}]</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <span className="text-[9px] text-slate-600 dark:text-slate-400 block">Min</span>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={editingGame?.subscribersMinRange ?? 500}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingGame((prev) => ({
                            ...prev,
                            subscribersMinRange: val === '' ? ('' as any) : val,
                          }));
                        }}
                        onBlur={(e) => {
                          const parsed = parseFloat(e.target.value);
                          setEditingGame((prev) => ({
                            ...prev,
                            subscribersMinRange: isNaN(parsed) ? 0 : Math.max(0, Math.round(parsed)),
                          }));
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-border rounded px-2 py-1 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                    <div>
                      <span className="text-[9px] text-slate-600 dark:text-slate-400 block">Max</span>
                      <input
                        type="number"
                        step="any"
                        min={0}
                        value={editingGame?.subscribersMaxRange ?? 3500}
                        onChange={(e) => {
                          const val = e.target.value;
                          setEditingGame((prev) => ({
                            ...prev,
                            subscribersMaxRange: val === '' ? ('' as any) : val,
                          }));
                        }}
                        onBlur={(e) => {
                          const parsed = parseFloat(e.target.value);
                          setEditingGame((prev) => ({
                            ...prev,
                            subscribersMaxRange: isNaN(parsed) ? 3500 : Math.max(0, Math.round(parsed)),
                          }));
                        }}
                        className="w-full bg-white dark:bg-slate-900 border border-border rounded px-2 py-1 text-xs text-slate-900 dark:text-white font-mono focus:outline-none focus:border-cyan-500"
                      />
                    </div>
                  </div>
                </div>

                {/* Subscribers Growth Over Time */}
                <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-950/60 border border-border/50 space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!editingGame?.subscribersGrowthEnabled}
                      onChange={(e) => setEditingGame((prev) => ({
                        ...prev,
                        subscribersGrowthEnabled: e.target.checked,
                        growthAnchorTime: prev?.growthAnchorTime || new Date().toISOString(),
                      }))}
                      className="rounded border-border bg-white dark:bg-slate-900 text-cyan-500 focus:ring-0 cursor-pointer"
                    />
                    <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                      {t('admOpsAExt.ug_autoSubsGrowthLabel')}
                    </span>
                  </label>

                  {editingGame?.subscribersGrowthEnabled && (
                    <div className="space-y-2 pt-1 border-t border-border/40 text-[10px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_hourlyRateLabel')}</span>
                        <div className="flex items-center gap-1">
                          <input
                            type="number"
                            step="any"
                            min={0}
                            value={editingGame?.subscribersGrowthRatePerHour ?? 5}
                            onChange={(e) => setEditingGame((prev) => ({ ...prev, subscribersGrowthRatePerHour: Math.max(0, parseFloat(e.target.value) || 0) }))}
                            className="w-16 bg-white dark:bg-slate-900 border border-border rounded px-1.5 py-0.5 text-xs text-slate-900 dark:text-white font-mono text-center focus:outline-none focus:border-cyan-500"
                          />
                          <span className="text-slate-600 dark:text-slate-400">{t('admOpsAExt.ug_usersPerHourUnit')}</span>
                        </div>
                      </div>
                      <div className="text-[10px] text-cyan-700 dark:text-cyan-300 bg-cyan-950/40 p-1.5 rounded border border-cyan-500/20 flex items-center justify-between">
                        <span>{t('admOpsAExt.ug_currentEffectiveSubsLabel')}</span>
                        <strong className="text-slate-900 dark:text-white font-mono font-bold">
                          {t('admOpsAExt.ug_usersCountText', { count: formatNumber(calculateEffectiveSubscribers(editingGame as any)) })}
                        </strong>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          </div>

          {/* Buttons */}
          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-border">
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                setEditingGame(null);
              }}
              className="px-4 py-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-card-hover border border-border text-slate-700 dark:text-slate-300 text-xs font-bold transition-all cursor-pointer"
            >
              {t('admOpsAExt.common_cancel')}
            </button>
            <button
              type="submit"
              className="px-5 py-2 rounded-xl bg-gradient-to-r from-cyan-600 to-blue-600 hover:from-cyan-500 hover:to-blue-500 text-white text-xs font-bold shadow-md shadow-cyan-600/20 transition-all cursor-pointer"
            >
              {editingGame?.id ? t('admOpsAExt.common_saveChanges') : t('admOpsAExt.ug_btnAddGame')}
            </button>
          </div>
        </form>
      </FormModal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setDeletingGame(null);
        }}
        onConfirm={handleDeleteConfirm}
        title={t('admOpsAExt.ug_confirmDeleteTitle')}
        message={
          <span>
            {t('admOpsAExt.ug_confirmDeletePrefix')}{' '}
            <strong className="text-rose-600 dark:text-rose-400">{deletingGame?.name}</strong>{' '}
            {t('admOpsAExt.ug_confirmDeleteSuffix')}
          </span>
        }
        confirmText={t('admOpsAExt.common_confirmDelete')}
        variant="danger"
      />
    </div>
  );
};
