import React, { useState, useEffect, useRef } from 'react';
import {
  Plus,
  Eye,
  EyeOff,
  ShieldCheck,
  History,
  RotateCcw,
  Search,
  Edit2,
  Trash2,
  CheckCircle2,
  XCircle,
  ExternalLink,
  Flame,
  Globe,
  Save,
  Sliders,
  Smartphone,
  Bot,
  Radio,
  MessageSquare,
  Check,
  X,
  Sparkles,
  Rocket,
  Gamepad2,
  FileText,
  Download,
  AlertCircle,
  Upload,
} from 'lucide-react';
import type { CrawlerSource } from '../../types/game';
import { GooglePlaySvg, AppleSvg } from '../../components/game/GameDownloadSection';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { FormModal } from '../components/ui/FormModal';
import { ImageUploadInput } from '../components/ui/ImageUploadInput';
import { adminDataService } from '../services/adminDataService';
import { GameAdminRecord } from '../types/adminTypes';
import { UpcomingGamesSection } from './UpcomingGamesSection';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

/**
 * Validates Google Play Store URL
 * Format: https://play.google.com/store/apps/details?id=<package_name>
 */
export function validateGooglePlayUrl(
  url: string,
  t?: (key: string) => string
): { valid: boolean; error?: string; packageName?: string } {
  if (!url || !url.trim()) return { valid: true };
  const trimmed = url.trim();
  const msg = (key: string, fallback: string) => (t ? t(key) : fallback);
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: msg('admOpsBExt.ga_errPlayHttps', 'Google Play URL must start with https://') };
    }
    if (parsed.hostname !== 'play.google.com') {
      return { valid: false, error: msg('admOpsBExt.ga_errPlayHost', 'Host must be play.google.com') };
    }
    if (!parsed.pathname.includes('/store/apps/details')) {
      return { valid: false, error: msg('admOpsBExt.ga_errPlayPath', 'Path must contain /store/apps/details') };
    }
    const id = parsed.searchParams.get('id');
    if (!id || !/^[a-zA-Z0-9._]+$/.test(id)) {
      return { valid: false, error: msg('admOpsBExt.ga_errPlayId', 'Missing or invalid id=<package_name> parameter') };
    }
    return { valid: true, packageName: id };
  } catch {
    return { valid: false, error: msg('admOpsBExt.ga_errPlayInvalid', 'Invalid Google Play URL format') };
  }
}

/**
 * Validates Apple App Store URL
 * Format: https://apps.apple.com/vn/app/<slug>/id<numeric_id>
 */
export function validateAppStoreUrl(
  url: string,
  t?: (key: string) => string
): { valid: boolean; normalizedUrl?: string; error?: string } {
  if (!url || !url.trim()) return { valid: true };
  let trimmed = url.trim();
  const msg = (key: string, fallback: string) => (t ? t(key) : fallback);
  if (trimmed.includes('itunes.apple.com')) {
    trimmed = trimmed.replace('itunes.apple.com', 'apps.apple.com');
  }
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') {
      return { valid: false, error: msg('admOpsBExt.ga_errIosHttps', 'App Store URL must start with https://') };
    }
    if (parsed.hostname !== 'apps.apple.com') {
      return { valid: false, error: msg('admOpsBExt.ga_errIosHost', 'Host must be apps.apple.com') };
    }
    if (!/\/id\d+/i.test(parsed.pathname)) {
      return { valid: false, error: msg('admOpsBExt.ga_errIosPath', 'App Store path must contain id<digits> (e.g. /id1517783697)') };
    }
    return { valid: true, normalizedUrl: trimmed };
  } catch {
    return { valid: false, error: msg('admOpsBExt.ga_errIosInvalid', 'Invalid App Store URL format') };
  }
}

interface GamesModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
  onOpenGameCodes?: (gameSlug: string) => void;
}

export const GamesModule: React.FC<GamesModuleProps> = ({ onShowToast, onOpenGameCodes }) => {
  const { language, t, formatNumber } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [subTab, setSubTab] = useState<'catalog' | 'upcoming' | 'audit_logs'>('catalog');
  const [viewingGame, setViewingGame] = useState<GameAdminRecord | null>(null);
  const [isViewDetailOpen, setIsViewDetailOpen] = useState(false);
  const [deleteConfirmSlug, setDeleteConfirmSlug] = useState('');
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [isLoadingAuditLogs, setIsLoadingAuditLogs] = useState(false);
  const [licenseStatusFilter, setLicenseStatusFilter] = useState('ALL');
  const [upcomingCount, setUpcomingCount] = useState(() => adminDataService.getUpcomingGames().length);
  const [games, setGames] = useState<GameAdminRecord[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(false);
  const [pendingGamesCount, setPendingGamesCount] = useState(0);
  const [storeLinkFilter, setStoreLinkFilter] = useState<'ALL' | 'NO_LINKS' | 'MISSING_ANDROID' | 'MISSING_IOS' | 'BOTH_LINKS'>('ALL');
  const [downloadStats, setDownloadStats] = useState<Record<string, { google_play: number; app_store: number; total: number }>>({});

  // CSV Modal State
  const [isCsvModalOpen, setIsCsvModalOpen] = useState(false);
  const [csvText, setCsvText] = useState('');
  const [csvLog, setCsvLog] = useState<string[]>([]);
  const [isImportingCsv, setIsImportingCsv] = useState(false);

  // Form link inline errors
  const [formPlayError, setFormPlayError] = useState<string | null>(null);
  const [formIosError, setFormIosError] = useState<string | null>(null);

  // Fetch download tracking stats on mount
  useEffect(() => {
    fetch('/api/track-download')
      .then((r) => r.json())
      .then((data) => {
        if (data && data.success && data.byGame) {
          setDownloadStats(data.byGame);
        }
      })
      .catch(() => {});
  }, []);

  // Edit / Create Form Modal State
  const [isFormOpen, setIsFormOpen] = useState(false);
  const sourceHydrateSeqRef = useRef(0);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sourceHydrateSeqRef.current += 1;
    };
  }, []);

  useEffect(() => {
    if (!isFormOpen) {
      sourceHydrateSeqRef.current += 1;
    }
  }, [isFormOpen]);
  const [editingGame, setEditingGame] = useState<Partial<GameAdminRecord> | null>(null);

  // Crawler Sources State for Game
  const [gameSources, setGameSources] = useState<CrawlerSource[]>([]);
  const [originalSlug, setOriginalSlug] = useState<string>('');
  const [isAddingSource, setIsAddingSource] = useState(false);
  const [newSourceType, setNewSourceType] = useState<'official_fb' | 'official_site' | 'reputable_web' | 'community_discord'>('official_fb');
  const [newSourceName, setNewSourceName] = useState('');
  const [newSourceUrl, setNewSourceUrl] = useState('');
  const [newSourceDesc, setNewSourceDesc] = useState('');

  // Delete Confirm Modal State
  const [isDeleteOpen, setIsDeleteOpen] = useState(false);
  const [deletingGame, setDeletingGame] = useState<GameAdminRecord | null>(null);

  // Bulk Delete Modal State
  const [isBulkDeleteOpen, setIsBulkDeleteOpen] = useState(false);

  useEffect(() => {
    loadGames();
    setUpcomingCount(adminDataService.getUpcomingGames().length);

    const handleSync = () => {
      loadGames();
      setUpcomingCount(adminDataService.getUpcomingGames().length);
    };

    window.addEventListener('pine_admin_data_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('pine_admin_data_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, [categoryFilter, statusFilter, storeLinkFilter]);

  const loadGames = () => {
    setIsLoading(true);
    const filterObj: any = {};
    if (categoryFilter !== 'ALL') filterObj.category = categoryFilter;
    if (statusFilter !== 'ALL') filterObj.status = statusFilter;

    let data = adminDataService.getGames(filterObj);

    // Apply store links filter
    if (storeLinkFilter === 'NO_LINKS') {
      data = data.filter((g) => !(g.google_play_url || g.download_android) && !(g.app_store_url || g.download_ios));
    } else if (storeLinkFilter === 'MISSING_ANDROID') {
      data = data.filter((g) => !(g.google_play_url || g.download_android));
    } else if (storeLinkFilter === 'MISSING_IOS') {
      data = data.filter((g) => !(g.app_store_url || g.download_ios));
    } else if (storeLinkFilter === 'BOTH_LINKS') {
      data = data.filter((g) => Boolean(g.google_play_url || g.download_android) && Boolean(g.app_store_url || g.download_ios));
    }

    setGames(data);
    setPendingGamesCount(adminDataService.getPendingGames().length);
    setIsLoading(false);
  };

  const resetNewSourceForm = () => {
    setNewSourceType('official_fb');
    setNewSourceName('');
    setNewSourceUrl('');
    setNewSourceDesc('');
  };

  const handleCreateNew = () => {
    setEditingGame({
      id: '',
      name: '',
      slug: '',
      publisher: '',
      category: 'Nhập Vai',
      rating: 4.8,
      icon_url: '',
      banner_url: '',
      description: '',
      short_description: '',
      instructions: t('admOpsBExt.ga_defaultInstructions'),
      platform: 'Android, iOS, PC',
      status: 'ACTIVE',
      release_date: new Date().toISOString().split('T')[0],
      so_giay_phep: '',
      ngay_cap_phep: '',
      google_play_url: '',
      app_store_url: '',
      android_package_name: '',
      download_android: '',
      download_ios: '',
      download_pc: '',
    });
    setFormPlayError(null);
    setFormIosError(null);
    sourceHydrateSeqRef.current += 1;
    setOriginalSlug('');
    setGameSources([]);
    setIsAddingSource(false);
    resetNewSourceForm();
    setIsFormOpen(true);
  };

  const fetchAuditLogs = async () => {
    setIsLoadingAuditLogs(true);
    try {
      const res = await fetch('/api/sync?key=wcg_game_audit_logs_v1');
      if (res.ok) {
        const data = await res.json();
        if (data && Array.isArray(data.data)) {
          setAuditLogs(data.data);
        } else if (Array.isArray(data)) {
          setAuditLogs(data);
        }
      }
    } catch (e) {
      console.warn('Cannot fetch audit logs:', e);
    } finally {
      setIsLoadingAuditLogs(false);
    }
  };

  const handleToggleVisibility = (game: GameAdminRecord) => {
    const isCurrentlyHidden = game.status === 'HIDDEN' || game.is_active === 0;
    const newStatus = isCurrentlyHidden ? 'ACTIVE' : 'HIDDEN';
    const newIsActive = isCurrentlyHidden ? 1 : 0;

    const updated = adminDataService.updateGame(game.id, {
      status: newStatus,
      is_active: newIsActive,
    });

    if (updated) {
      onShowToast(
        isCurrentlyHidden ? t('admOpsBExt.ga_shownTitle') : t('admOpsBExt.ga_hiddenTitle'),
        isCurrentlyHidden
          ? t('admOpsBExt.ga_shownDesc', { name: game.name })
          : t('admOpsBExt.ga_hiddenDesc', { name: game.name }),
        'success'
      );
      loadGames();
    }
  };

  const handleEdit = (game: GameAdminRecord) => {
    const playUrl = game.google_play_url || game.download_android || '';
    const iosUrl = game.app_store_url || game.download_ios || '';
    let pkg = game.android_package_name || '';
    if (!pkg && playUrl) {
      const match = playUrl.match(/[?&]id=([a-zA-Z0-9._]+)/);
      if (match) pkg = match[1];
    }

    setEditingGame({
      ...game,
      google_play_url: playUrl,
      download_android: playUrl,
      app_store_url: iosUrl,
      download_ios: iosUrl,
      android_package_name: pkg,
    });
    setFormPlayError(null);
    setFormIosError(null);
    setOriginalSlug(game.slug || '');
    const seq = ++sourceHydrateSeqRef.current;
    const targetSlug = game.slug || '';
    const currentSources = adminDataService.getGameCrawlerSources(targetSlug);
    setGameSources(currentSources);
    if (currentSources.length === 0 && targetSlug) {
      void adminDataService.loadDefaultCrawlerSourcesAsync().then(() => {
        if (!isMountedRef.current || sourceHydrateSeqRef.current !== seq) return;
        const hydrated = adminDataService.getGameCrawlerSources(targetSlug);
        if (hydrated.length > 0) {
          setGameSources((prev) => (prev.length === 0 ? hydrated : prev));
        }
      });
    }
    setIsAddingSource(false);
    resetNewSourceForm();
    setIsFormOpen(true);
  };

  const handleAddGameSource = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!newSourceName.trim() || !newSourceUrl.trim()) {
      onShowToast(t('admOpsBExt.ga_missingInfoTitle'), t('admOpsBExt.ga_missingSourceDesc'), 'error');
      return;
    }

    const newSrc: CrawlerSource = {
      id: `src_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: newSourceName.trim(),
      type: newSourceType,
      url: newSourceUrl.trim(),
      targetGameSlug: editingGame?.slug || '',
      description: newSourceDesc.trim() || undefined,
      isEnabled: true,
    };

    setGameSources((prev) => [...prev, newSrc]);
    resetNewSourceForm();
    setIsAddingSource(false);
    onShowToast(
      t('admOpsBExt.ga_sourceAddedTitle'),
      t('admOpsBExt.ga_sourceAddedDesc', { name: newSrc.name }),
      'info'
    );
  };

  const handleToggleGameSource = (sourceId: string) => {
    setGameSources((prev) =>
      prev.map((s) => (s.id === sourceId ? { ...s, isEnabled: !s.isEnabled } : s))
    );
  };

  const handleDeleteGameSource = (sourceId: string) => {
    setGameSources((prev) => prev.filter((s) => s.id !== sourceId));
    onShowToast(t('admOpsBExt.ga_sourceRemovedTitle'), t('admOpsBExt.ga_sourceRemovedDesc'), 'info');
  };

  const applyTemplate = (type: 'official_fb' | 'official_site' | 'reputable_web') => {
    const gameName = editingGame?.name?.trim() || t('admOpsBExt.ga_defaultGameTitle');
    setNewSourceType(type);
    if (type === 'official_fb') {
      setNewSourceName(t('admOpsBExt.ga_tplFbName', { game: gameName }));
      setNewSourceDesc(t('admOpsBExt.ga_tplFbDesc', { game: gameName }));
    } else if (type === 'official_site') {
      setNewSourceName(t('admOpsBExt.ga_tplSiteName', { game: gameName }));
      setNewSourceDesc(t('admOpsBExt.ga_tplSiteDesc'));
    } else if (type === 'reputable_web') {
      setNewSourceName(t('admOpsBExt.ga_tplWebName', { game: gameName }));
      setNewSourceDesc(t('admOpsBExt.ga_tplWebDesc'));
    }
  };

  const handleSaveGame = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingGame || !editingGame.name?.trim()) {
      onShowToast(t('admOpsBExt.ga_errorTitle'), t('admOpsBExt.ga_errNameRequired'), 'error');
      return;
    }

    // Auto-generate slug if missing
    let targetSlug = editingGame.slug?.trim();
    if (!targetSlug) {
      targetSlug = editingGame.name
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/[đĐ]/g, 'd')
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '');
      editingGame.slug = targetSlug;
    }

    // Validate Google Play URL
    const rawPlay = (editingGame.google_play_url || '').trim();
    const playCheck = validateGooglePlayUrl(rawPlay, t);
    if (!playCheck.valid) {
      setFormPlayError(playCheck.error || t('admOpsBExt.ga_errPlayInvalid'));
      onShowToast(t('admOpsBExt.ga_errPlayTitle'), playCheck.error, 'error');
      return;
    }
    setFormPlayError(null);

    // Validate App Store URL
    const rawIos = (editingGame.app_store_url || '').trim();
    const iosCheck = validateAppStoreUrl(rawIos, t);
    if (!iosCheck.valid) {
      setFormIosError(iosCheck.error || t('admOpsBExt.ga_errIosInvalid'));
      onShowToast(t('admOpsBExt.ga_errIosTitle'), iosCheck.error, 'error');
      return;
    }
    setFormIosError(null);

    // Synchronize fields & auto-populate package name
    editingGame.google_play_url = rawPlay;
    editingGame.download_android = rawPlay;
    editingGame.android_package_name = playCheck.packageName || '';

    const finalIos = iosCheck.normalizedUrl || rawIos;
    editingGame.app_store_url = finalIos;
    editingGame.download_ios = finalIos;

    try {
      if (editingGame.id && games.some((g) => g.id === editingGame.id)) {
        // Update
        const updated = adminDataService.updateGame(editingGame.id, editingGame);
        if (updated) {
          // Sync crawler sources
          await adminDataService.syncGameCrawlerSources(targetSlug, gameSources, originalSlug);
          onShowToast(
            t('admOpsBExt.ga_updatedTitle'),
            t('admOpsBExt.ga_updatedDesc', { name: updated.name, count: gameSources.length }),
            'success'
          );
        }
      } else {
        // Create
        const created = adminDataService.createGame(editingGame as any);
        // Sync crawler sources
        await adminDataService.syncGameCrawlerSources(targetSlug, gameSources);
        onShowToast(
          t('admOpsBExt.ga_createdTitle'),
          t('admOpsBExt.ga_createdDesc', { name: created.name, count: gameSources.length }),
          'success'
        );
      }

      setIsFormOpen(false);
      setEditingGame(null);
      setOriginalSlug('');
      setGameSources([]);
      loadGames();
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ga_opFailedTitle'), err?.message || t('admOpsBExt.ga_genericErr'), 'error');
    }
  };

  const handleCsvImport = () => {
    if (!csvText.trim()) {
      onShowToast(t('admOpsBExt.ga_csvEmptyTitle'), t('admOpsBExt.ga_csvEmptyDesc'), 'error');
      return;
    }

    setIsImportingCsv(true);
    const logs: string[] = [];
    const lines = csvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

    let successCount = 0;
    let failCount = 0;

    const allGames = adminDataService.getGames();
    const gameMap = new Map<string, GameAdminRecord>();
    allGames.forEach((g) => {
      if (g.slug) gameMap.set(g.slug.toLowerCase(), g);
    });

    lines.forEach((line, index) => {
      const lineNum = index + 1;
      // Skip header line if first line
      if (index === 0 && (line.toLowerCase().startsWith('slug') || line.toLowerCase().startsWith('tên'))) {
        return;
      }

      const parts = line.split(',').map((p) => p.trim());
      if (parts.length < 2) {
        logs.push(t('admOpsBExt.ga_csvMissingCols', { line: lineNum }));
        failCount++;
        return;
      }

      const [rowSlug, rawPlay = '', rawIos = ''] = parts;
      const game = gameMap.get(rowSlug.toLowerCase());

      if (!game) {
        logs.push(t('admOpsBExt.ga_csvSlugNotFound', { line: lineNum, slug: rowSlug }));
        failCount++;
        return;
      }

      // Validate Google Play URL if present
      let playPackage = '';
      if (rawPlay) {
        const playRes = validateGooglePlayUrl(rawPlay, t);
        if (!playRes.valid) {
          logs.push(t('admOpsBExt.ga_csvPlayInvalid', { line: lineNum, slug: rowSlug, err: playRes.error || '' }));
          failCount++;
          return;
        }
        playPackage = playRes.packageName || '';
      }

      // Validate App Store URL if present
      let finalIos = '';
      if (rawIos) {
        const iosRes = validateAppStoreUrl(rawIos, t);
        if (!iosRes.valid) {
          logs.push(t('admOpsBExt.ga_csvIosInvalid', { line: lineNum, slug: rowSlug, err: iosRes.error || '' }));
          failCount++;
          return;
        }
        finalIos = iosRes.normalizedUrl || rawIos;
      }

      // Apply update
      adminDataService.updateGame(game.id, {
        google_play_url: rawPlay,
        download_android: rawPlay,
        app_store_url: finalIos,
        download_ios: finalIos,
        android_package_name: playPackage,
      });

      logs.push(t('admOpsBExt.ga_csvRowOk', { line: lineNum, slug: rowSlug }));
      successCount++;
    });

    setIsImportingCsv(false);
    setCsvLog(logs);
    loadGames();

    if (successCount > 0) {
      onShowToast(
        t('admOpsBExt.ga_csvDoneTitle'),
        failCount > 0
          ? t('admOpsBExt.ga_csvDoneWithFail', { success: successCount, fail: failCount })
          : t('admOpsBExt.ga_csvDoneOkOnly', { success: successCount }),
        'success'
      );
    } else {
      onShowToast(t('admOpsBExt.ga_csvFailTitle'), t('admOpsBExt.ga_csvFailDesc'), 'error');
    }
  };

  const handleDeleteConfirm = () => {
    if (!deletingGame) return;
    const ok = adminDataService.deleteGame(deletingGame.id);
    if (ok) {
      if (deletingGame.slug) {
        adminDataService.deleteGameCrawlerSources(deletingGame.slug);
      }
      onShowToast(
        t('admOpsBExt.ga_deletedTitle'),
        t('admOpsBExt.ga_deletedDesc', { name: deletingGame.name }),
        'success'
      );
      setIsDeleteOpen(false);
      setDeletingGame(null);
      loadGames();
    } else {
      onShowToast(t('admOpsBExt.ga_errorTitle'), t('admOpsBExt.ga_errDeleteNotFound'), 'error');
    }
  };

  const handleBulkDeleteConfirm = () => {
    if (selectedIds.length === 0) return;
    const count = adminDataService.deleteGamesBulk(selectedIds);
    onShowToast(
      t('admOpsBExt.ga_bulkDeletedTitle'),
      t('admOpsBExt.ga_bulkDeletedDesc', { count }),
      'success'
    );
    setSelectedIds([]);
    setIsBulkDeleteOpen(false);
    loadGames();
  };

  const handleBulkStatus = (status: 'ACTIVE' | 'INACTIVE' | 'HOT') => {
    let count = 0;
    selectedIds.forEach((id) => {
      if (adminDataService.updateGame(id, { status })) count++;
    });
    onShowToast(
      t('admOpsBExt.ga_successTitle'),
      t('admOpsBExt.ga_bulkStatusDesc', { count, status }),
      'success'
    );
    setSelectedIds([]);
    loadGames();
  };

  const handleExportCsv = () => {
    const csvContent = adminDataService.exportGamesToCsv();
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `danh_sach_games_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onShowToast(t('admOpsBExt.ga_exportOkTitle'), t('admOpsBExt.ga_exportOkDesc'), 'success');
  };

  const translateLicenseStatus = (val?: string) => {
    if (val === 'Đang hoạt động') return t('admOpsBExt.ga_licActive');
    if (val === 'Ngừng hoạt động') return t('admOpsBExt.ga_licInactive');
    if (val === 'Bị thay thế') return t('admOpsBExt.ga_licReplaced');
    return val || '';
  };

  // Categories list
  const categories = Array.from(new Set(games.map((g) => g.category))).filter(Boolean);

  // Table Columns
  const columns: Column<GameAdminRecord>[] = [
    {
      key: 'name',
      header: t('admOpsBExt.ga_colNamePublisher'),
      sortable: true,
      width: '34%',
      render: (item) => (
        <div className="flex items-center gap-3 min-w-0">
          <div className="relative h-10 w-10 flex-shrink-0 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900/10">
            <div className="absolute inset-0 w-full h-full bg-gradient-to-br from-indigo-500 via-purple-600 to-pink-600 flex items-center justify-center text-white text-xs font-bold select-none">
              {(item.name || 'G').replace(/[^\p{L}\p{N}\s]/gu, '').trim().slice(0, 2).toUpperCase() || 'GM'}
            </div>
            <img
              src={item.icon_url || `/game_icons/${item.slug}.webp`}
              alt={item.name}
              referrerPolicy="no-referrer"
              className="absolute inset-0 w-full h-full object-cover transition-opacity duration-200"
              onError={(e) => {
                const target = e.target as HTMLImageElement;
                const slug = item.slug || item.id;
                if (!target.dataset.triedLocal) {
                  target.dataset.triedLocal = '1';
                  target.src = `/game_icons/${slug}.webp`;
                } else if (!target.dataset.triedProxy) {
                  target.dataset.triedProxy = '1';
                  const raw = item.icon_url && item.icon_url.startsWith('http') ? item.icon_url : '';
                  target.src = `/api/game-icon?slug=${encodeURIComponent(slug)}${raw ? `&url=${encodeURIComponent(raw)}` : ''}`;
                } else {
                  target.style.opacity = '0';
                }
              }}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-slate-900 dark:text-white truncate block" title={item.name}>
                {item.name}
              </span>
              {item.status === 'HOT' && (
                <Flame className="h-3.5 w-3.5 text-amber-500 fill-amber-500 shrink-0" />
              )}
            </div>
            <p className="text-xs text-slate-400 truncate" title={`${item.publisher || t('admOpsBExt.ga_unknownPublisher')} • ${item.slug}`}>
              {item.publisher || t('admOpsBExt.ga_unknownPublisher')} • <span className="font-mono text-[11px]">{item.slug}</span>
            </p>
          </div>
        </div>
      ),
    },
    {
      key: 'category',
      header: t('admOpsBExt.ga_colGenre'),
      sortable: true,
      width: '14%',
      render: (item) => (
        <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300 truncate inline-block max-w-full">
          {item.category}
        </span>
      ),
    },
    {
      key: 'status',
      header: t('admOpsBExt.ga_colStatus'),
      sortable: true,
      width: '14%',
      render: (item) => <StatusBadge status={item.status} size="sm" />,
    },
    {
      key: 'platform',
      header: t('admOpsBExt.ga_colStoreDownloads'),
      width: '18%',
      render: (item) => {
        const hasPlay = Boolean(item.google_play_url || item.download_android);
        const hasIos = Boolean(item.app_store_url || item.download_ios);
        const stats = item.slug ? downloadStats[item.slug] : undefined;

        return (
          <div className="text-xs space-y-1">
            <div className="flex items-center gap-1 flex-wrap">
              {hasPlay ? (
                <span
                  title={item.google_play_url || item.download_android}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300 border border-emerald-300 dark:border-emerald-800"
                >
                  <GooglePlaySvg className="w-2.5 h-2.5 shrink-0" />
                  <span>CH Play</span>
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  - CH Play
                </span>
              )}

              {hasIos ? (
                <span
                  title={item.app_store_url || item.download_ios}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold bg-slate-100 text-slate-800 dark:bg-slate-800 dark:text-slate-300 border border-slate-300 dark:border-slate-700"
                >
                  <AppleSvg className="w-2.5 h-2.5 text-slate-700 dark:text-slate-300 shrink-0" />
                  <span>iOS</span>
                </span>
              ) : (
                <span className="text-[10px] text-slate-400 dark:text-slate-500 font-mono">
                  - iOS
                </span>
              )}
            </div>

            {stats && stats.total > 0 ? (
              <p className="text-[10px] text-indigo-600 dark:text-indigo-400 font-bold flex items-center gap-1 truncate" title={t('admOpsBExt.ga_downloadsTooltip', { total: stats.total, gp: stats.google_play, ios: stats.app_store })}>
                <Download className="w-3 h-3 shrink-0" />
                <span>{t('admOpsBExt.ga_downloadsShort', { total: formatNumber(stats.total) })}</span>
              </p>
            ) : item.so_giay_phep ? (
              <p className="text-[10px] text-slate-400 font-mono truncate" title={`GP: ${item.so_giay_phep}`}>GP: {item.so_giay_phep}</p>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: t('admOpsBExt.ga_colActions'),
      align: 'right',
      width: '20%',
      sticky: 'right',
      render: (item) => (
        <div className="flex items-center justify-end gap-1 flex-nowrap" onClick={(e) => e.stopPropagation()}>
          <a
            href={`https://universal-mall-shop.pages.dev/game/${item.slug}`}
            target="_blank"
            rel="noreferrer"
            title={t('admOpsBExt.ga_actViewStore')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-emerald-50 hover:text-emerald-600 dark:hover:bg-emerald-950/40 dark:hover:text-emerald-400 transition-colors"
          >
            <Globe className="h-4 w-4" />
          </a>
          {/* Xem chi tiết đầy đủ */}
          <button
            type="button"
            onClick={() => {
              setViewingGame(item);
              setIsViewDetailOpen(true);
            }}
            title={t('admOpsBExt.ga_actViewDetail')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 cursor-pointer transition-colors"
          >
            <Eye className="h-4 w-4" />
          </button>
          {/* Ẩn / Hiện game khỏi web khách */}
          <button
            type="button"
            onClick={() => handleToggleVisibility(item)}
            title={item.status === 'HIDDEN' || item.is_active === 0 ? t('admOpsBExt.ga_actShowGame') : t('admOpsBExt.ga_actHideGame')}
            className={`rounded-lg p-1.5 cursor-pointer transition-colors ${
              item.status === 'HIDDEN' || item.is_active === 0
                ? 'text-amber-500 hover:bg-amber-50 dark:hover:bg-amber-950/40'
                : 'text-slate-400 hover:bg-slate-100 hover:text-amber-500 dark:hover:bg-slate-800'
            }`}
          >
            {item.status === 'HIDDEN' || item.is_active === 0 ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
          </button>
          {onOpenGameCodes && (
            <button
              onClick={() => onOpenGameCodes(item.slug)}
              title={t('admOpsBExt.ga_actViewCodes')}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 cursor-pointer transition-colors"
            >
              <ExternalLink className="h-4 w-4" />
            </button>
          )}
          <button
            onClick={() => handleEdit(item)}
            title={t('admOpsBExt.ga_actEdit')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-indigo-600 dark:hover:bg-slate-800 dark:hover:text-indigo-400 cursor-pointer transition-colors"
          >
            <Edit2 className="h-4 w-4" />
          </button>
          <button
            onClick={() => {
              setDeletingGame(item);
              setIsDeleteOpen(true);
            }}
            title={t('admOpsBExt.ga_actDelete')}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Module Top Navigation Subtabs */}
      <div className="flex items-center gap-2 border-b border-border/70 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('catalog')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
            subTab === 'catalog'
              ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20'
              : 'bg-card text-slate-400 hover:text-white hover:bg-card-hover border border-border'
          }`}
        >
          <Gamepad2 className="w-4 h-4" />
          <span>🎮 {t('admOpsBExt.ga_tabCatalog', { count: games.length })}</span>
        </button>

        <button
          type="button"
          onClick={() => setSubTab('upcoming')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer relative ${
            subTab === 'upcoming'
              ? 'bg-gradient-to-r from-purple-600 via-indigo-600 to-pink-600 text-white shadow-md shadow-indigo-600/25'
              : 'bg-card text-slate-400 hover:text-white hover:bg-card-hover border border-border'
          }`}
        >
          <Rocket className="w-4 h-4 text-amber-400" />
          <span>🚀 {t('admOpsBExt.ga_tabUpcoming', { count: upcomingCount })}</span>
          <span className="ml-1 px-1.5 py-0.5 rounded-full text-[10px] bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 font-mono">
            API Live
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setSubTab('audit_logs');
            fetchAuditLogs();
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-xl font-bold text-xs sm:text-sm transition-all cursor-pointer ${
            subTab === 'audit_logs'
              ? 'bg-amber-600 text-white shadow-md shadow-amber-600/20'
              : 'bg-card text-slate-400 hover:text-white hover:bg-card-hover border border-border'
          }`}
        >
          <History className="w-4 h-4 text-amber-300" />
          <span>📜 {t('admOpsBExt.ga_tabAuditLogs')}</span>
        </button>
      </div>

      {subTab === 'audit_logs' ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20">
            <div className="flex items-center gap-2.5">
              <History className="w-5 h-5 text-amber-500" />
              <div>
                <h3 className="text-sm font-bold text-amber-300">
                  {t('admOpsBExt.ga_auditTitle')}
                </h3>
                <p className="text-xs text-slate-400">
                  {t('admOpsBExt.ga_auditDesc')}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={fetchAuditLogs}
              disabled={isLoadingAuditLogs}
              className="px-3.5 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer disabled:opacity-50"
            >
              <RotateCcw className={`w-3.5 h-3.5 ${isLoadingAuditLogs ? 'animate-spin' : ''}`} />
              <span>{t('admOpsBExt.ga_btnRefreshLogs')}</span>
            </button>
          </div>

          <div className="rounded-2xl border border-border bg-card overflow-hidden">
            <div className="w-full overflow-x-hidden">
              <table className="table-fixed w-full text-left text-xs">
                <thead className="bg-muted/50 border-b border-border text-muted-foreground uppercase text-[10px] font-bold">
                  <tr>
                    <th className="p-2.5 w-[18%]">{t('admOpsBExt.ga_auditColTime')}</th>
                    <th className="p-2.5 w-[16%]">{t('admOpsBExt.ga_auditColAction')}</th>
                    <th className="p-2.5 w-[26%]">{t('admOpsBExt.ga_auditColGame')}</th>
                    <th className="p-2.5 w-[14%]">{t('admOpsBExt.ga_auditColActor')}</th>
                    <th className="p-2.5 w-[26%]">{t('admOpsBExt.ga_auditColDetails')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {auditLogs.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="p-8 text-center text-muted-foreground">
                        {isLoadingAuditLogs
                          ? t('admOpsBExt.ga_loadingLogs')
                          : t('admOpsBExt.ga_emptyLogs')}
                      </td>
                    </tr>
                  ) : (
                    auditLogs.map((log: any, idx: number) => {
                      const timeText = log.timestamp
                        ? new Date(log.timestamp).toLocaleString(localeTag)
                        : t('admOpsBExt.ga_justNow');
                      const targetTitle = log.target_name || log.target_slug || log.target_id || t('admOpsBExt.ga_systemActor');
                      const detailText = log.changes ? JSON.stringify(log.changes) : (log.reason || '—');
                      return (
                        <tr key={log.id || idx} className="hover:bg-muted/30 transition-colors">
                          <td className="p-2.5 font-mono text-[11px] text-muted-foreground truncate" title={timeText}>
                            {timeText}
                          </td>
                          <td className="p-2.5 truncate">
                            <span
                              className={`inline-block max-w-full truncate px-2 py-0.5 rounded-full text-[10px] font-bold ${
                                log.action === 'CREATE_GAME'
                                  ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/30'
                                  : log.action === 'UPDATE_GAME'
                                  ? 'bg-indigo-500/10 text-indigo-400 border border-indigo-500/30'
                                  : log.action === 'UNPUBLISH_GAME'
                                  ? 'bg-amber-500/10 text-amber-400 border border-amber-500/30'
                                  : 'bg-rose-500/10 text-rose-400 border border-rose-500/30'
                              }`}
                              title={String(log.action || '')}
                            >
                              {log.action}
                            </span>
                          </td>
                          <td className="p-2.5 font-semibold text-foreground min-w-0">
                            <div className="truncate" title={targetTitle}>{targetTitle}</div>
                            {log.target_slug && (
                              <span className="block font-mono text-[10px] text-muted-foreground truncate" title={log.target_slug}>
                                {log.target_slug}
                              </span>
                            )}
                          </td>
                          <td className="p-2.5 font-medium text-slate-300 truncate" title={log.actor || 'Admin'}>
                            {log.actor || 'Admin'}
                          </td>
                          <td className="p-2.5 font-mono text-[11px] text-muted-foreground truncate" title={detailText}>
                            {detailText}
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
      ) : subTab === 'upcoming' ? (
        <UpcomingGamesSection
          onShowToast={onShowToast}
          onGameLaunched={() => {
            loadGames();
            setUpcomingCount(adminDataService.getUpcomingGames().length);
          }}
        />
      ) : (
        <>
          {/* Banner Muse API New Games */}
          {upcomingCount > 0 && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-gradient-to-r from-purple-950/40 via-slate-900 to-indigo-950/40 border border-purple-500/30 text-xs sm:text-sm shadow-md">
              <div className="flex items-center gap-2.5 text-purple-300 font-medium">
                <Rocket className="w-5 h-5 text-purple-400 shrink-0" />
                <span>
                  {t('admin.gamesModule.bannerMuseApi', { count: upcomingCount })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setSubTab('upcoming')}
                className="px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer shrink-0"
              >
                <span>{t('admOpsBExt.ga_btnViewSync')}</span>
                <span>&rarr;</span>
              </button>
            </div>
          )}

          {/* Banner Game Chờ Duyệt từ Google Play */}
          {pendingGamesCount > 0 && (
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-4 rounded-2xl bg-gradient-to-r from-emerald-950/40 via-slate-900 to-teal-950/40 border border-emerald-500/40 text-xs sm:text-sm shadow-lg shadow-emerald-950/20">
              <div className="flex items-center gap-2.5 text-emerald-300 font-medium">
                <Smartphone className="w-5 h-5 text-emerald-400 shrink-0" />
                <span>
                  {t('admin.gamesModule.bannerPending', { count: pendingGamesCount })}
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  window.location.hash = '#/crawler';
                }}
                className="px-3.5 py-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-bold text-xs flex items-center gap-1.5 transition-all shadow-md active:scale-95 cursor-pointer shrink-0"
              >
                <span>{t('admOpsBExt.ga_btnReviewCrawler')}</span>
                <span>&rarr;</span>
              </button>
            </div>
          )}

          {/* Quick Status Bar for Catalog Display & Pagination */}
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-900/50 text-xs">
            <div className="flex items-center gap-2 text-slate-700 dark:text-slate-300">
              <Sliders className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
              <span>
                {t('admOpsBExt.ga_pagModePrefix')}{' '}
                <strong className="text-indigo-600 dark:text-indigo-400 font-bold">
                  {adminDataService.getPaginationConfig().mode === 'infinite'
                    ? t('admOpsBExt.ga_pagInfinite')
                    : t('admOpsBExt.ga_pagClassic')}
                </strong>{' '}
                {t('admOpsBExt.ga_pagGamesPerPage', { count: adminDataService.getPaginationConfig().pageSize })}
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                window.location.hash = '#/content';
              }}
              className="inline-flex items-center gap-1 font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer shrink-0"
            >
              <span>{t('admOpsBExt.ga_btnCustomizeCms')}</span>
              <span>&rarr;</span>
            </button>
          </div>

          {/* Table & Toolbar */}
          <DataTable
            data={games}
            columns={columns}
            keyExtractor={(item) => item.id}
            isLoading={isLoading}
            searchPlaceholder={t('admOpsBExt.ga_searchPlaceholder')}
            searchKeys={['name', 'slug', 'publisher', 'category']}
            selectable
            selectedIds={selectedIds}
            onSelectionChange={setSelectedIds}
            onRefresh={loadGames}
            onExportCsv={handleExportCsv}
            filters={[
              {
                key: 'category',
                label: t('admOpsBExt.ga_filterGenre'),
                selectedValue: categoryFilter,
                options: [
                  { label: t('admOpsBExt.ga_filterAllGenres'), value: 'ALL' },
                  ...categories.map((c) => ({ label: c, value: c })),
                ],
                onChange: setCategoryFilter,
              },
              {
                key: 'status',
                label: t('admOpsBExt.ga_filterStatus'),
                selectedValue: statusFilter,
                options: [
                  { label: t('admOpsBExt.ga_filterAllStatus'), value: 'ALL' },
                  { label: t('admOpsBExt.ga_optActive'), value: 'ACTIVE' },
                  { label: t('admOpsBExt.ga_optHot'), value: 'HOT' },
                  { label: t('admOpsBExt.ga_optInactive'), value: 'INACTIVE' },
                ],
                onChange: setStatusFilter,
              },
              {
                key: 'storeLinks',
                label: t('admOpsBExt.ga_filterStoreLinks'),
                selectedValue: storeLinkFilter,
                options: [
                  { label: t('admOpsBExt.ga_optAllLinks'), value: 'ALL' },
                  { label: t('admOpsBExt.ga_optNoLinks'), value: 'NO_LINKS' },
                  { label: t('admOpsBExt.ga_optMissingAndroid'), value: 'MISSING_ANDROID' },
                  { label: t('admOpsBExt.ga_optMissingIos'), value: 'MISSING_IOS' },
                  { label: t('admOpsBExt.ga_optBothLinks'), value: 'BOTH_LINKS' },
                ],
                onChange: (val) => setStoreLinkFilter(val as any),
              },
            ]}
            actions={
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setCsvText('');
                    setCsvLog([]);
                    setIsCsvModalOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-300 shadow-sm hover:bg-slate-50 dark:hover:bg-slate-700 transition-all cursor-pointer"
                  title={t('admOpsBExt.ga_btnImportCsvTitle')}
                >
                  <FileText className="h-4 w-4 text-indigo-500" />
                  <span>{t('admOpsBExt.ga_btnImportCsv')}</span>
                </button>

                <button
                  type="button"
                  onClick={handleCreateNew}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 transition-all cursor-pointer"
                >
                  <Plus className="h-4 w-4" />
                  <span>{t('admOpsBExt.ga_btnAddNew')}</span>
                </button>
              </div>
            }
            batchActions={[
              {
                label: t('admOpsBExt.ga_batchActivate'),
                icon: <CheckCircle2 className="h-3.5 w-3.5" />,
                onClick: () => handleBulkStatus('ACTIVE'),
              },
              {
                label: t('admOpsBExt.ga_batchHot'),
                icon: <Flame className="h-3.5 w-3.5 text-amber-300" />,
                onClick: () => handleBulkStatus('HOT'),
              },
              {
                label: t('admOpsBExt.ga_batchInactive'),
                icon: <XCircle className="h-3.5 w-3.5" />,
                onClick: () => handleBulkStatus('INACTIVE'),
              },
              {
                label: t('admOpsBExt.ga_batchDelete'),
                icon: <Trash2 className="h-3.5 w-3.5" />,
                variant: 'danger',
                onClick: () => setIsBulkDeleteOpen(true),
              },
            ]}
          />

      {/* Create / Edit Modal */}
      <FormModal
        isOpen={isFormOpen}
        onClose={() => {
          setIsFormOpen(false);
          setEditingGame(null);
        }}
        title={editingGame?.id ? t('admOpsBExt.ga_modalEditTitle', { name: editingGame.name || '' }) : t('admOpsBExt.ga_modalAddTitle')}
        subtitle={t('admOpsBExt.ga_modalSubtitle')}
        maxWidth="3xl"
      >
        <form onSubmit={handleSaveGame} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldName')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={editingGame?.name || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, name: e.target.value } : null))
                }
                placeholder={t('admOpsBExt.ga_fieldNamePlaceholder')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                <span>{t('admOpsBExt.ga_fieldSlug')} <span className="text-rose-500">*</span></span>
                {Boolean(editingGame?.id && games.some(g => g.id === editingGame.id)) && (
                  <span className="text-[10px] text-amber-500 font-semibold">{t('admOpsBExt.ga_slugLockedBadge')}</span>
                )}
              </label>
              <input
                type="text"
                required
                disabled={Boolean(editingGame?.id && games.some(g => g.id === editingGame.id))}
                value={editingGame?.slug || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, slug: e.target.value } : null))
                }
                placeholder="genshin-impact"
                className={`mt-1 w-full rounded-xl border p-2.5 text-xs focus:outline-none ${
                  Boolean(editingGame?.id && games.some(g => g.id === editingGame.id))
                    ? 'border-slate-200 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-900/60 dark:text-slate-400 cursor-not-allowed'
                    : 'border-slate-200 bg-white text-slate-900 focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-800 dark:text-white'
                }`}
              />
              {Boolean(editingGame?.id && games.some(g => g.id === editingGame.id)) && (
                <p className="mt-1 text-[11px] text-amber-500">
                  {t('admOpsBExt.ga_slugLockedHint')}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldPublisher')}
              </label>
              <input
                type="text"
                value={editingGame?.publisher || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, publisher: e.target.value } : null))
                }
                placeholder="miHoYo / VNG / Garena"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldGenre')}
              </label>
              <input
                type="text"
                value={editingGame?.category || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, category: e.target.value } : null))
                }
                placeholder={t('admOpsBExt.ga_fieldGenrePlaceholder')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldStatus')}
              </label>
              <select
                value={editingGame?.status || 'ACTIVE'}
                onChange={(e) =>
                  setEditingGame((prev) =>
                    prev ? { ...prev, status: e.target.value as any } : null
                  )
                }
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              >
                <option value="ACTIVE">{t('admOpsBExt.ga_optActive')}</option>
                <option value="HOT">{t('admOpsBExt.ga_optHot')}</option>
                <option value="INACTIVE">{t('admOpsBExt.ga_optInactive')}</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <ImageUploadInput
              label={t('admOpsBExt.ga_fieldIconLabel')}
              value={editingGame?.icon_url || ''}
              onChange={(val) =>
                setEditingGame((prev) => (prev ? { ...prev, icon_url: val } : null))
              }
              helperText={t('admOpsBExt.ga_fieldIconHelper')}
              maxWidth={300}
              maxHeight={300}
            />

            <ImageUploadInput
              label={t('admOpsBExt.ga_fieldBannerLabel')}
              value={editingGame?.banner_url || ''}
              onChange={(val) =>
                setEditingGame((prev) => (prev ? { ...prev, banner_url: val } : null))
              }
              helperText={t('admOpsBExt.ga_fieldBannerHelper')}
              maxWidth={1200}
              maxHeight={600}
            />
          </div>

          {/* THÔNG TIN GIẤY PHÉP PHÁT HÀNH CHÍNH THỨC (ABEI - CỤC PTTH&TTĐT) */}
          <div className="rounded-2xl border border-teal-500/30 bg-teal-50/20 dark:bg-teal-950/20 p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="p-1 rounded-md bg-teal-600 text-white">
                <ShieldCheck className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-teal-900 dark:text-teal-200">
                  {t('admOpsBExt.ga_licSectionTitle')}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('admOpsBExt.ga_licSectionDesc')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ga_fieldLicNumber')}
                </label>
                <input
                  type="text"
                  value={editingGame?.license_number || ''}
                  onChange={(e) =>
                    setEditingGame((prev) => (prev ? { ...prev, license_number: e.target.value } : null))
                  }
                  placeholder={t('admOpsBExt.ga_fieldLicNumberPh')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ga_fieldLicDate')}
                </label>
                <input
                  type="text"
                  value={editingGame?.license_issued_date || ''}
                  onChange={(e) =>
                    setEditingGame((prev) => (prev ? { ...prev, license_issued_date: e.target.value } : null))
                  }
                  placeholder={t('admOpsBExt.ga_fieldLicDatePh')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ga_fieldLicStatus')}
                </label>
                <select
                  value={editingGame?.license_status || ''}
                  onChange={(e) =>
                    setEditingGame((prev) => (prev ? { ...prev, license_status: e.target.value } : null))
                  }
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">{t('admOpsBExt.ga_licNone')}</option>
                  <option value="Đang hoạt động">{t('admOpsBExt.ga_licActive')}</option>
                  <option value="Ngừng hoạt động">{t('admOpsBExt.ga_licInactive')}</option>
                  <option value="Bị thay thế">{t('admOpsBExt.ga_licReplaced')}</option>
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ga_fieldLicUrl')}
                </label>
                <input
                  type="url"
                  value={editingGame?.license_source_url || ''}
                  onChange={(e) =>
                    setEditingGame((prev) => (prev ? { ...prev, license_source_url: e.target.value } : null))
                  }
                  placeholder="https://abei.gov.vn/..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
          </div>

          {/* LIÊN KẾT STORE CHÍNH THỨC (CH PLAY & APP STORE) */}
          <div className="rounded-2xl border border-emerald-200/80 bg-emerald-50/40 p-4 dark:border-emerald-900/60 dark:bg-emerald-950/20 space-y-3.5">
            <div className="flex items-center gap-2">
              <div className="p-1.5 rounded-lg bg-emerald-600 text-white shadow-sm">
                <Download className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                  {t('admOpsBExt.ga_storeSectionTitle')}
                </h4>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {t('admOpsBExt.ga_storeSectionDesc')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {/* Google Play Store Link */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <GooglePlaySvg className="w-3.5 h-3.5" />
                    <span>{t('admOpsBExt.ga_fieldPlayLink')}</span>
                  </span>
                  {editingGame?.google_play_url && validateGooglePlayUrl(editingGame.google_play_url).valid && (
                    <button
                      type="button"
                      onClick={() => window.open(editingGame.google_play_url, '_blank')}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{t('admOpsBExt.ga_btnTestOpen')}</span>
                    </button>
                  )}
                </label>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="url"
                    value={editingGame?.google_play_url || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditingGame((prev) => (prev ? { ...prev, google_play_url: val } : null));
                      if (formPlayError) setFormPlayError(null);
                    }}
                    placeholder="https://play.google.com/store/apps/details?id=..."
                    className={`w-full rounded-xl border bg-white p-2.5 text-xs text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white ${
                      formPlayError
                        ? 'border-rose-500 focus:border-rose-500'
                        : 'border-slate-200 focus:border-emerald-500 dark:border-slate-700'
                    }`}
                  />
                  {editingGame?.google_play_url && (
                    <button
                      type="button"
                      disabled={!validateGooglePlayUrl(editingGame.google_play_url).valid}
                      onClick={() => window.open(editingGame.google_play_url, '_blank')}
                      className="px-2.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-all cursor-pointer"
                      title={t('admOpsBExt.ga_btnTestPlayTitle')}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {formPlayError ? (
                  <p className="mt-1 text-[11px] font-semibold text-rose-500 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{formPlayError}</span>
                  </p>
                ) : editingGame?.google_play_url && validateGooglePlayUrl(editingGame.google_play_url).packageName ? (
                  <p className="mt-1 text-[11px] text-emerald-600 dark:text-emerald-400 font-mono">
                    Package ID: {validateGooglePlayUrl(editingGame.google_play_url).packageName}
                  </p>
                ) : null}
              </div>

              {/* Apple App Store Link */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <AppleSvg className="w-3.5 h-3.5 text-slate-900 dark:text-white" />
                    <span>{t('admOpsBExt.ga_fieldIosLink')}</span>
                  </span>
                  {editingGame?.app_store_url && validateAppStoreUrl(editingGame.app_store_url).valid && (
                    <button
                      type="button"
                      onClick={() => window.open(editingGame.app_store_url, '_blank')}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>{t('admOpsBExt.ga_btnTestOpen')}</span>
                    </button>
                  )}
                </label>
                <div className="mt-1 flex items-center gap-1.5">
                  <input
                    type="url"
                    value={editingGame?.app_store_url || ''}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEditingGame((prev) => (prev ? { ...prev, app_store_url: val } : null));
                      if (formIosError) setFormIosError(null);
                    }}
                    placeholder="https://apps.apple.com/vn/app/slug/id..."
                    className={`w-full rounded-xl border bg-white p-2.5 text-xs text-slate-900 focus:outline-none dark:bg-slate-800 dark:text-white ${
                      formIosError
                        ? 'border-rose-500 focus:border-rose-500'
                        : 'border-slate-200 focus:border-cyan-500 dark:border-slate-700'
                    }`}
                  />
                  {editingGame?.app_store_url && (
                    <button
                      type="button"
                      disabled={!validateAppStoreUrl(editingGame.app_store_url).valid}
                      onClick={() => window.open(editingGame.app_store_url, '_blank')}
                      className="px-2.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-all cursor-pointer"
                      title={t('admOpsBExt.ga_btnTestIosTitle')}
                    >
                      <ExternalLink className="w-4 h-4" />
                    </button>
                  )}
                </div>
                {formIosError ? (
                  <p className="mt-1 text-[11px] font-semibold text-rose-500 flex items-center gap-1">
                    <AlertCircle className="w-3 h-3 shrink-0" />
                    <span>{formIosError}</span>
                  </p>
                ) : null}
              </div>
            </div>

            {/* Click statistics for this game if available */}
            {editingGame?.slug && downloadStats[editingGame.slug] && (
              <div className="p-2.5 rounded-xl bg-white/80 dark:bg-slate-900/80 border border-emerald-200 dark:border-emerald-900/60 flex items-center gap-4 text-xs">
                <span className="font-semibold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5 text-emerald-500" />
                  <span>{t('admOpsBExt.ga_totalDownloadsLabel')}</span>
                  <strong className="text-emerald-600 dark:text-emerald-400 font-bold">{downloadStats[editingGame.slug].total}</strong>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  CH Play: <strong className="text-slate-800 dark:text-slate-200">{downloadStats[editingGame.slug].google_play}</strong>
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  App Store: <strong className="text-slate-800 dark:text-slate-200">{downloadStats[editingGame.slug].app_store}</strong>
                </span>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldInstructions')}
              </label>
              <textarea
                rows={2}
                value={editingGame?.instructions || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, instructions: e.target.value } : null))
                }
                placeholder={t('admOpsBExt.ga_fieldInstructionsPh')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_fieldRedeemUrl')}
              </label>
              <input
                type="url"
                value={editingGame?.redeem_url || ''}
                onChange={(e) =>
                  setEditingGame((prev) => (prev ? { ...prev, redeem_url: e.target.value } : null))
                }
                placeholder="https://redeem.publisher.com/code"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admOpsBExt.ga_fieldDescription')}
            </label>
            <textarea
              rows={3}
              value={editingGame?.description || ''}
              onChange={(e) =>
                setEditingGame((prev) => (prev ? { ...prev, description: e.target.value } : null))
              }
              placeholder={t('admOpsBExt.ga_fieldDescriptionPh')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* NGUỒN QUÉT CODE TỰ ĐỘNG CHO GAME (TỰ ĐỘNG THÊM VÀO CRAWLER) */}
          <div className="rounded-2xl border border-indigo-200/80 bg-indigo-50/40 p-4 dark:border-indigo-900/60 dark:bg-indigo-950/20 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <div className="p-1.5 rounded-lg bg-indigo-600 text-white shadow-sm">
                  <Bot className="w-4 h-4" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h4 className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('admOpsBExt.ga_sourcesTitle')}
                    </h4>
                    <span className="px-2 py-0.5 rounded-full text-[10px] font-black bg-indigo-100 dark:bg-indigo-900/60 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                      {t('admOpsBExt.ga_sourcesCount', { count: gameSources.length })}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {t('admOpsBExt.ga_sourcesDescBefore')} <strong>{t('admOpsBExt.ga_sourcesDescModule')}</strong>.
                  </p>
                </div>
              </div>

              {!isAddingSource && (
                <button
                  type="button"
                  onClick={() => setIsAddingSource(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-all self-start sm:self-auto shrink-0 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.ga_btnAddSource')}</span>
                </button>
              )}
            </div>

            {/* Danh sách các nguồn đã gán cho game này */}
            {gameSources.length === 0 ? (
              <div className="text-center py-6 px-4 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white/60 dark:bg-slate-900/60">
                <Radio className="w-8 h-8 text-slate-400 dark:text-slate-600 mx-auto mb-1.5 opacity-60" />
                <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ga_emptySourcesTitle')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 max-w-md mx-auto mt-0.5">
                  {t('admOpsBExt.ga_emptySourcesDesc')}
                </p>
              </div>
            ) : (
              <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                {gameSources.map((source, idx) => {
                  const isFB = source.type === 'official_fb';
                  const isSite = source.type === 'official_site';
                  const isDiscord = source.type === 'community_discord';

                  const badgeClass = isFB
                    ? 'bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300 border-blue-200 dark:border-blue-800'
                    : isSite
                    ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
                    : isDiscord
                    ? 'bg-purple-100 text-purple-700 dark:bg-purple-950 dark:text-purple-300 border-purple-200 dark:border-purple-800'
                    : 'bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300 border-amber-200 dark:border-amber-800';

                  const badgeLabel = isFB
                    ? t('admOpsBExt.ga_srcBadgeFb')
                    : isSite
                    ? t('admOpsBExt.ga_srcBadgeSite')
                    : isDiscord
                    ? t('admOpsBExt.ga_srcBadgeDiscord')
                    : t('admOpsBExt.ga_srcBadgeWeb');

                  return (
                    <div
                      key={source.id || idx}
                      className="flex items-center justify-between gap-3 p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs hover:border-indigo-400 dark:hover:border-indigo-600 transition-all"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${badgeClass}`}>
                            {badgeLabel}
                          </span>
                          <span className="font-bold text-xs text-slate-900 dark:text-white truncate">
                            {source.name}
                          </span>
                          {!source.isEnabled && (
                            <span className="px-1.5 py-0.2 rounded text-[10px] font-semibold bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400">
                              {t('admOpsBExt.ga_srcPaused')}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2 mt-1">
                          <a
                            href={source.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-[11px] text-indigo-600 dark:text-indigo-400 hover:underline flex items-center gap-1 font-mono truncate max-w-sm sm:max-w-md"
                          >
                            <span className="truncate">{source.url}</span>
                            <ExternalLink className="w-3 h-3 shrink-0 opacity-70" />
                          </a>
                        </div>
                        {source.description && (
                          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                            {source.description}
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {/* Toggle Active Switch */}
                        <button
                          type="button"
                          onClick={() => handleToggleGameSource(source.id)}
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            source.isEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                          title={source.isEnabled ? t('admOpsBExt.ga_srcToggleOffTitle') : t('admOpsBExt.ga_srcToggleOnTitle')}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                              source.isEnabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>

                        {/* Delete Source Button */}
                        <button
                          type="button"
                          onClick={() => handleDeleteGameSource(source.id)}
                          className="p-1.5 rounded-lg text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/40 dark:hover:text-rose-400 transition-colors cursor-pointer"
                          title={t('admOpsBExt.ga_srcDeleteTitle')}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* FORM THÊM NGUỒN MỚI (INLINE) */}
            {isAddingSource && (
              <div className="p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 shadow-md space-y-3 animate-in fade-in duration-150">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-500" />
                    <span>{t('admOpsBExt.ga_addSourceHeader')}</span>
                  </span>
                  <div className="flex items-center gap-1">
                    <span className="text-[11px] text-slate-500 dark:text-slate-400 mr-1 hidden sm:inline">{t('admOpsBExt.ga_quickTemplateLabel')}</span>
                    <button
                      type="button"
                      onClick={() => applyTemplate('official_fb')}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-blue-50 hover:bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 border border-blue-200 dark:border-blue-800 transition-colors cursor-pointer"
                    >
                      {t('admOpsBExt.ga_tplBtnFb')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate('official_site')}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 transition-colors cursor-pointer"
                    >
                      {t('admOpsBExt.ga_tplBtnSite')}
                    </button>
                    <button
                      type="button"
                      onClick={() => applyTemplate('reputable_web')}
                      className="px-2 py-0.5 rounded text-[10px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 border border-amber-200 dark:border-amber-800 transition-colors cursor-pointer"
                    >
                      {t('admOpsBExt.ga_tplBtnWeb')}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {t('admOpsBExt.ga_fieldSrcType')} <span className="text-rose-500">*</span>
                    </label>
                    <select
                      value={newSourceType}
                      onChange={(e) => setNewSourceType(e.target.value as any)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    >
                      <option value="official_fb">{t('admOpsBExt.ga_optSrcFb')}</option>
                      <option value="official_site">{t('admOpsBExt.ga_optSrcSite')}</option>
                      <option value="reputable_web">{t('admOpsBExt.ga_optSrcWeb')}</option>
                      <option value="community_discord">{t('admOpsBExt.ga_optSrcDiscord')}</option>
                    </select>
                  </div>

                  <div className="sm:col-span-2">
                    <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                      {t('admOpsBExt.ga_fieldSrcName')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={newSourceName}
                      onChange={(e) => setNewSourceName(e.target.value)}
                      placeholder={t('admOpsBExt.ga_fieldSrcNamePh')}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.ga_fieldSrcUrl')} <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="url"
                    value={newSourceUrl}
                    onChange={(e) => setNewSourceUrl(e.target.value)}
                    placeholder={t('admOpsBExt.ga_fieldSrcUrlPh')}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.ga_fieldSrcDesc')}
                  </label>
                  <input
                    type="text"
                    value={newSourceDesc}
                    onChange={(e) => setNewSourceDesc(e.target.value)}
                    placeholder={t('admOpsBExt.ga_fieldSrcDescPh')}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      setIsAddingSource(false);
                      resetNewSourceForm();
                    }}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 text-xs font-semibold text-slate-700 transition-colors cursor-pointer"
                  >
                    {t('admOpsBExt.ga_btnCancel')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAddGameSource()}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold shadow-sm transition-all cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('admOpsBExt.ga_btnSaveSource')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setIsFormOpen(false);
                setEditingGame(null);
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admOpsBExt.ga_btnCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <Save className="h-4 w-4" />
              <span>{editingGame?.id ? t('admOpsBExt.ga_btnSaveChanges') : t('admOpsBExt.ga_btnCreateGame')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* CSV Batch Store Links Import Modal */}
      <FormModal
        isOpen={isCsvModalOpen}
        onClose={() => {
          setIsCsvModalOpen(false);
          setCsvLog([]);
        }}
        title={t('admOpsBExt.ga_csvModalTitle')}
        subtitle={t('admOpsBExt.ga_csvModalSub')}
        maxWidth="2xl"
      >
        <div className="space-y-4">
          <div className="p-3 rounded-xl bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-800/60 text-xs text-slate-700 dark:text-slate-300 space-y-1">
            <p className="font-bold flex items-center gap-1.5 text-indigo-700 dark:text-indigo-300">
              <FileText className="w-4 h-4" />
              <span>{t('admOpsBExt.ga_csvSpecTitle')}</span>
            </p>
            <p className="font-mono text-[11px] bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-800 select-all">
              slug,google_play_url,app_store_url
            </p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {t('admOpsBExt.ga_csvExamplePrefix')} <code className="text-slate-800 dark:text-slate-200">genshin-impact,https://play.google.com/store/apps/details?id=com.miHoYo.GenshinImpact,https://apps.apple.com/vn/app/genshin-impact/id1517783697</code>
            </p>
            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
              {t('admOpsBExt.ga_csvRuleNote')}
            </p>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ga_csvContentLabel')}
              </label>
              <label className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer">
                <Upload className="w-3 h-3" />
                <span>{t('admOpsBExt.ga_csvPickFile')}</span>
                <input
                  type="file"
                  accept=".csv,text/csv,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = (event) => {
                        const content = String(event.target?.result || '');
                        setCsvText(content);
                      };
                      reader.readAsText(file);
                    }
                  }}
                />
              </label>
            </div>
            <textarea
              rows={8}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={t('admOpsBExt.ga_csvPlaceholder')}
              className="w-full rounded-xl border border-slate-200 bg-white p-3 font-mono text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Log kết quả */}
          {csvLog.length > 0 && (
            <div className="p-3 rounded-xl bg-slate-900 text-slate-200 text-xs font-mono max-h-48 overflow-y-auto space-y-1">
              <p className="font-bold text-white border-b border-slate-700 pb-1 mb-1">
                {t('admOpsBExt.ga_csvLogTitle')}
              </p>
              {csvLog.map((log, idx) => (
                <div key={idx} className={log.startsWith('❌') ? 'text-rose-400' : 'text-emerald-400'}>
                  {log}
                </div>
              ))}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setIsCsvModalOpen(false);
                setCsvLog([]);
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admOpsBExt.ga_btnClose')}
            </button>
            <button
              type="button"
              disabled={isImportingCsv || !csvText.trim()}
              onClick={handleCsvImport}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check className="h-4 w-4" />
              <span>{isImportingCsv ? t('admOpsBExt.ga_processing') : t('admOpsBExt.ga_btnRunUpdate')}</span>
            </button>
          </div>
        </div>
      </FormModal>

      {/* Modal Xem Toàn Bộ Chi Tiết Game */}
      <FormModal
        isOpen={isViewDetailOpen}
        onClose={() => {
          setIsViewDetailOpen(false);
          setViewingGame(null);
        }}
        title={viewingGame ? t('admOpsBExt.ga_detailTitleNamed', { name: viewingGame.name }) : t('admOpsBExt.ga_detailTitleDefault')}
        subtitle={t('admOpsBExt.ga_detailSubtitle')}
        maxWidth="3xl"
      >
        {viewingGame && (
          <div className="space-y-4 text-xs">
            {/* Header game preview */}
            <div className="flex items-center gap-3.5 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
              <div className="h-16 w-16 flex-shrink-0 rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-700 bg-slate-900/20 relative">
                <img
                  src={viewingGame.icon_url || `/game_icons/${viewingGame.slug}.webp`}
                  alt={viewingGame.name}
                  className="w-full h-full object-cover"
                  onError={(e) => {
                    (e.target as HTMLElement).style.display = 'none';
                  }}
                />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <h3 className="text-base font-bold text-slate-900 dark:text-white truncate">
                    {viewingGame.name}
                  </h3>
                  <StatusBadge status={viewingGame.status} size="sm" />
                </div>
                <p className="text-slate-500 dark:text-slate-400 font-mono text-[11px] mt-0.5">
                  slug: <strong>{viewingGame.slug}</strong> • ID: {viewingGame.id}
                </p>
                <div className="flex items-center gap-3 text-slate-600 dark:text-slate-300 mt-1 flex-wrap">
                  <span>{t('admOpsBExt.ga_pubShort')} <strong>{viewingGame.publisher || t('admOpsBExt.ga_unknownShort')}</strong></span>
                  <span>{t('admOpsBExt.ga_genreLabel')} <strong>{viewingGame.category}</strong></span>
                  <span>{t('admOpsBExt.ga_ratingLabel')} <strong>★ {viewingGame.rating}</strong></span>
                </div>
              </div>
              <a
                href={`https://universal-mall-shop.pages.dev/game/${viewingGame.slug}`}
                target="_blank"
                rel="noreferrer"
                className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-xs flex items-center gap-1.5 hover:bg-emerald-700 transition-all shrink-0 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>{t('admOpsBExt.ga_btnViewLive')}</span>
              </a>
            </div>

            {/* Giấy phép ABEI */}
            <div className="p-3.5 rounded-2xl border border-teal-500/30 bg-teal-50/30 dark:bg-teal-950/20 space-y-2">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 font-bold text-teal-800 dark:text-teal-300">
                  <ShieldCheck className="w-4 h-4" />
                  <span>{t('admOpsBExt.ga_detailLicHeading')}</span>
                </div>
                {viewingGame.license_status && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${
                    viewingGame.license_status === 'Đang hoạt động'
                      ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-400 border-rose-500/30'
                  }`}>
                    {translateLicenseStatus(viewingGame.license_status)}
                  </span>
                )}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-slate-700 dark:text-slate-300">
                <div>
                  <span className="text-slate-400">{t('admOpsBExt.ga_detailLicNo')}</span>{' '}
                  <strong className="font-mono text-slate-900 dark:text-white">
                    {viewingGame.license_number || t('admOpsBExt.ga_noInfo')}
                  </strong>
                </div>
                <div>
                  <span className="text-slate-400">{t('admOpsBExt.ga_detailLicDate')}</span>{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {viewingGame.license_issued_date || t('admOpsBExt.ga_noInfo')}
                  </strong>
                </div>
                <div className="sm:col-span-2">
                  <span className="text-slate-400">{t('admOpsBExt.ga_detailLicSrc')}</span>{' '}
                  {viewingGame.license_source_url ? (
                    <a
                      href={viewingGame.license_source_url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-teal-600 dark:text-teal-400 hover:underline font-mono inline-flex items-center gap-1"
                    >
                      <span>{viewingGame.license_source_url}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="text-slate-400 italic">{t('admOpsBExt.ga_noLink')}</span>
                  )}
                </div>
              </div>
            </div>

            {/* Hướng dẫn & Redeem URL */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-white">{t('admOpsBExt.ga_detailGuideHeading')}</h4>
              <p className="text-slate-600 dark:text-slate-300 whitespace-pre-wrap">
                {viewingGame.instructions || t('admOpsBExt.ga_noGuide')}
              </p>
              {viewingGame.redeem_url && (
                <p className="text-slate-500 dark:text-slate-400">
                  {t('admOpsBExt.ga_redeemLinkLabel')}{' '}
                  <a
                    href={viewingGame.redeem_url}
                    target="_blank"
                    rel="noreferrer"
                    className="text-indigo-600 dark:text-indigo-400 hover:underline font-mono inline-flex items-center gap-1"
                  >
                    <span>{viewingGame.redeem_url}</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </p>
              )}
            </div>

            {/* Thống kê kho code */}
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 space-y-2">
              <h4 className="font-bold text-slate-900 dark:text-white">{t('admOpsBExt.ga_detailStatsHeading')}</h4>
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="p-2 rounded-xl bg-indigo-500/10 border border-indigo-500/20">
                  <p className="text-[10px] text-indigo-400 uppercase font-bold">{t('admOpsBExt.ga_statTotalCodes')}</p>
                  <p className="text-lg font-black text-indigo-500">{viewingGame.total_codes_count ?? viewingGame.codes_count ?? 0}</p>
                </div>
                <div className="p-2 rounded-xl bg-emerald-500/10 border border-emerald-500/20">
                  <p className="text-[10px] text-emerald-400 uppercase font-bold">{t('admOpsBExt.ga_statActiveCodes')}</p>
                  <p className="text-lg font-black text-emerald-500">{viewingGame.active_codes_count ?? 0}</p>
                </div>
                <div className="p-2 rounded-xl bg-slate-500/10 border border-slate-500/20">
                  <p className="text-[10px] text-slate-400 uppercase font-bold">{t('admOpsBExt.ga_statStoreDownloads')}</p>
                  <p className="text-lg font-black text-slate-400">{downloadStats[viewingGame.slug]?.total || 0}</p>
                </div>
              </div>
            </div>

            {/* Footer buttons */}
            <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => {
                  setIsViewDetailOpen(false);
                  setViewingGame(null);
                }}
                className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold cursor-pointer"
              >
                {t('admOpsBExt.ga_btnClose')}
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = viewingGame;
                  setIsViewDetailOpen(false);
                  setViewingGame(null);
                  handleEdit(target);
                }}
                className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Edit2 className="w-3.5 h-3.5" />
                <span>{t('admOpsBExt.ga_btnEditThisGame')}</span>
              </button>
            </div>
          </div>
        )}
      </FormModal>

      {/* Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={isDeleteOpen}
        onClose={() => {
          setIsDeleteOpen(false);
          setDeletingGame(null);
        }}
        onConfirm={handleDeleteConfirm}
        title={t('admOpsBExt.ga_delTitle')}
        message={
          <span>
            {t('admOpsBExt.ga_delMsgBefore')}{' '}
            <strong className="text-rose-600 dark:text-rose-400">{deletingGame?.name}</strong> {t('admOpsBExt.ga_delMsgAfter')}
          </span>
        }
        confirmText={t('admOpsBExt.ga_delConfirm')}
        variant="danger"
      />

      {/* Bulk Delete Confirmation Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteOpen}
        onClose={() => setIsBulkDeleteOpen(false)}
        onConfirm={handleBulkDeleteConfirm}
        title={t('admOpsBExt.ga_bulkDelTitle')}
        message={
          <span>
            {t('admOpsBExt.ga_bulkDelMsgBefore')} <strong className="text-rose-600 dark:text-rose-400">{selectedIds.length}</strong> {t('admOpsBExt.ga_bulkDelMsgAfter')}
          </span>
        }
        confirmText={t('admOpsBExt.ga_bulkDelConfirm', { count: selectedIds.length })}
        variant="danger"
      />
        </>
      )}
    </div>
  );
};
