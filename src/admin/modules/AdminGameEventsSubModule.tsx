import React, { useState, useEffect, useMemo } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import { appConfirm } from '../../utils/appDialog';
import {
  Zap,
  Plus,
  Search,
  Trash2,
  Edit,
  Clock,
  Gift,
  CheckCircle2,
  Globe,
  RefreshCw,
  ExternalLink,
  Calendar,
  Save,
  X,
  Check,
  AlertCircle,
  Eye,
  Radio,
  Users,
  ShieldCheck,
  CheckCircle,
  XCircle,
  ArrowRight,
} from 'lucide-react';
import type { GameAdminRecord } from '../types/adminTypes';
import type { GameEventItem, GameEventTimeStatus, GameEventSourceType, GameEventStatus } from '../../types/gameEvent';
import { getGameEventTimeStatus, sortGameEvents } from '../../types/gameEvent';
import { gameEventService } from '../../services/gameEventService';
import { adminDataService } from '../services/adminDataService';
import { SearchableGameSelect } from '../components/ui/SearchableGameSelect';
import { useLanguage } from '../../context/LanguageContext';

interface AdminGameEventsSubModuleProps {
  games: GameAdminRecord[];
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  subTab: 'events' | 'pending';
  onSwitchSubTab: (tab: 'events' | 'pending') => void;
}

export const AdminGameEventsSubModule: React.FC<AdminGameEventsSubModuleProps> = ({
  games,
  onShowToast,
  subTab,
  onSwitchSubTab,
}) => {
  const { t, formatDateTime, formatNumber } = useLanguage();
  const [events, setEvents] = useState<GameEventItem[]>(() => gameEventService.getAllEvents());
  const [timeFilter, setTimeFilter] = useState<GameEventTimeStatus | 'ALL'>('ALL');
  const [gameFilter, setGameFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [isSyncing, setIsSyncing] = useState(false);

  // Modal State
  const [isModalOpen, setIsModalOpen] = useState(false);
  useModalEscape(isModalOpen, () => setIsModalOpen(false));
  const [editingEvent, setEditingEvent] = useState<Partial<GameEventItem>>({});
  const [isSaving, setIsSaving] = useState(false);
  const [previewActive, setPreviewActive] = useState(false);

  // Sync data & listen to events
  const loadLocalData = () => {
    setEvents(gameEventService.getAllEvents());
  };

  useEffect(() => {
    loadLocalData();
    window.addEventListener('pine_game_events_updated', loadLocalData);
    return () => window.removeEventListener('pine_game_events_updated', loadLocalData);
  }, []);

  // Server sync
  const handleSyncWithServer = async () => {
    setIsSyncing(true);
    try {
      const res = await fetch('/api/events?status=ALL&limit=all', {
        headers: {
          ...adminDataService.getAdminHeaders(),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.events)) {
        gameEventService.syncFromCloudflare(data.events, data.deletedIds || []);
        loadLocalData();
        onShowToast(
          t('admOpsBExt.ge_syncSuccessTitle'),
          t('admOpsBExt.ge_syncSuccessDesc', { count: data.events.length }),
          'success'
        );
      } else {
        onShowToast(t('admOpsBExt.ge_syncFailTitle'), data.message || res.statusText, 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ge_connErrTitle'), err?.message || t('admOpsBExt.ge_connErrCloudflare'), 'error');
    } finally {
      setIsSyncing(false);
    }
  };

  // Published vs Pending
  const publishedEvents = useMemo(() => events.filter((e) => e.status === 'PUBLISHED'), [events]);
  const pendingEvents = useMemo(() => events.filter((e) => e.status === 'PENDING'), [events]);

  // Counts
  const counts = useMemo(() => {
    const now = Date.now();
    let happening = 0;
    let upcoming = 0;
    let ended = 0;

    publishedEvents.forEach((ev) => {
      const st = getGameEventTimeStatus(ev, now);
      if (st === 'HAPPENING') happening++;
      else if (st === 'UPCOMING') upcoming++;
      else if (st === 'ENDED') ended++;
    });

    return {
      published: publishedEvents.length,
      pending: pendingEvents.length,
      happening,
      upcoming,
      ended,
    };
  }, [publishedEvents, pendingEvents]);

  // Filtered displayed list
  const currentList = useMemo(() => {
    const now = Date.now();
    let list = subTab === 'pending' ? pendingEvents : publishedEvents;

    if (subTab === 'events' && timeFilter !== 'ALL') {
      list = list.filter((e) => getGameEventTimeStatus(e, now) === timeFilter);
    }

    if (gameFilter !== 'ALL') {
      list = list.filter((e) => e.game_slug === gameFilter);
    }

    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      list = list.filter(
        (e) =>
          e.title.toLowerCase().includes(q) ||
          e.game_name.toLowerCase().includes(q) ||
          (e.related_code && e.related_code.toLowerCase().includes(q))
      );
    }

    return sortGameEvents(list, now);
  }, [subTab, publishedEvents, pendingEvents, timeFilter, gameFilter, searchQuery]);

  // Format Date Time
  const formatDateTimeVN = (iso?: string) => {
    if (!iso) return '';
    return formatDateTime(iso, { showTimezone: false });
  };

  // Convert ISO string to input datetime-local value
  const toDateTimeLocal = (iso?: string) => {
    if (!iso) return '';
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '';
      const pad = (n: number) => String(n).padStart(2, '0');
      return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
    } catch {
      return '';
    }
  };

  // Open Create Modal
  const handleOpenCreate = () => {
    const now = new Date();
    const nextWeek = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

    setEditingEvent({
      id: `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: '',
      game_name: '',
      game_slug: '',
      game_icon: '',
      source_type: 'FANPAGE',
      source_name: t('admOpsBExt.ge_defaultSourceFanpage'),
      source_url: '',
      start_time: now.toISOString(),
      end_time: nextWeek.toISOString(),
      is_no_end_date: false,
      how_to_join: '',
      related_code: '',
      status: 'PUBLISHED',
      created_by: 'MANUAL',
      created_at: now.toISOString(),
    });
    setPreviewActive(false);
    setIsModalOpen(true);
  };

  // Open Edit Modal
  const handleOpenEdit = (item: GameEventItem) => {
    setEditingEvent({ ...item });
    setPreviewActive(false);
    setIsModalOpen(true);
  };

  // Save Event (Create or Update)
  const handleSaveEvent = async () => {
    const ev = editingEvent;

    // Validation
    if (!ev.game_slug || !ev.game_name) {
      onShowToast(t('admOpsBExt.ge_errMissingGameTitle'), t('admOpsBExt.ge_errMissingGameDesc'), 'error');
      return;
    }
    if (!ev.title || !ev.title.trim()) {
      onShowToast(t('admOpsBExt.ge_errMissingTitleTitle'), t('admOpsBExt.ge_errMissingTitleDesc'), 'error');
      return;
    }
    if (!ev.source_url || !ev.source_url.trim()) {
      onShowToast(t('admOpsBExt.ge_errMissingUrlTitle'), t('admOpsBExt.ge_errMissingUrlDesc'), 'error');
      return;
    }
    if (!ev.start_time) {
      onShowToast(t('admOpsBExt.ge_errMissingStartTitle'), t('admOpsBExt.ge_errMissingStartDesc'), 'error');
      return;
    }
    if (!ev.is_no_end_date && !ev.end_time) {
      onShowToast(t('admOpsBExt.ge_errMissingEndTitle'), t('admOpsBExt.ge_errMissingEndDesc'), 'error');
      return;
    }
    if (!ev.how_to_join || !ev.how_to_join.trim()) {
      onShowToast(t('admOpsBExt.ge_errMissingJoinTitle'), t('admOpsBExt.ge_errMissingJoinDesc'), 'error');
      return;
    }

    // Ensure official icon (avoid legacy /game_icons/ 410)
    const gameIcon = (ev.game_icon && !ev.game_icon.startsWith('/game_icons/')) ? ev.game_icon : '/package-placeholder.svg';

    const fullItem: GameEventItem = {
      id: ev.id || `ev_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
      title: ev.title.trim(),
      game_name: ev.game_name.trim(),
      game_slug: ev.game_slug.trim(),
      game_icon: gameIcon,
      source_type: ev.source_type || 'FANPAGE',
      source_name: ev.source_name?.trim() || t('admOpsBExt.ge_defaultSourceOfficial'),
      source_url: ev.source_url.trim(),
      start_time: ev.start_time,
      end_time: ev.is_no_end_date ? undefined : ev.end_time,
      is_no_end_date: !!ev.is_no_end_date,
      how_to_join: ev.how_to_join.trim(),
      related_code: ev.related_code?.trim() || undefined,
      status: ev.status || 'PUBLISHED',
      created_by: ev.created_by || 'MANUAL',
      created_at: ev.created_at || new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    setIsSaving(true);
    try {
      // 1. Post to Cloudflare API
      const res = await fetch('/api/events', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...adminDataService.getAdminHeaders(),
        },
        body: JSON.stringify(fullItem),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        onShowToast(t('admOpsBExt.ge_serverErrTitle'), data.message || res.statusText, 'error');
        return;
      }

      // 2. Save locally
      gameEventService.saveEvent(fullItem);
      loadLocalData();
      setIsModalOpen(false);
      onShowToast(
        t('admOpsBExt.ge_savedTitle'),
        t('admOpsBExt.ge_savedDesc', { title: fullItem.title }),
        'success'
      );
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ge_netErrTitle'), err?.message || t('admOpsBExt.ge_netErrSaveDesc'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  // Approve Pending Event
  const handleApprovePending = async (item: GameEventItem) => {
    try {
      const res = await fetch(`/api/events/${item.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...adminDataService.getAdminHeaders(),
        },
        body: JSON.stringify({ action: 'APPROVE' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        gameEventService.approvePendingEvent(item.id);
        loadLocalData();
        onShowToast(
          t('admOpsBExt.ge_approvedTitle'),
          t('admOpsBExt.ge_approvedDesc', { title: item.title }),
          'success'
        );
      } else {
        onShowToast(t('admOpsBExt.ge_approveErrTitle'), data.message || res.statusText, 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ge_connErrTitle'), err?.message || t('admOpsBExt.ge_approveErrDesc'), 'error');
    }
  };

  // Reject Pending Event
  const handleRejectPending = async (item: GameEventItem) => {
    if (!(await appConfirm(t('admOpsBExt.ge_confirmReject', { title: item.title }), { tone: 'danger' }))) return;

    try {
      const res = await fetch(`/api/events/${item.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          ...adminDataService.getAdminHeaders(),
        },
        body: JSON.stringify({ action: 'REJECT' }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        gameEventService.rejectPendingEvent(item.id);
        loadLocalData();
        onShowToast(
          t('admOpsBExt.ge_rejectedTitle'),
          t('admOpsBExt.ge_rejectedDesc', { title: item.title }),
          'info'
        );
      } else {
        onShowToast(t('admOpsBExt.ge_rejectErrTitle'), data.message || res.statusText, 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ge_connErrTitle'), err?.message || t('admOpsBExt.ge_rejectErrDesc'), 'error');
    }
  };

  // Delete Event
  const handleDeleteEvent = async (item: GameEventItem) => {
    if (!(await appConfirm(t('admOpsBExt.ge_confirmDelete', { title: item.title }), { tone: 'danger' }))) return;

    try {
      const res = await fetch(`/api/events/${item.id}`, {
        method: 'DELETE',
        headers: {
          ...adminDataService.getAdminHeaders(),
        },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        gameEventService.deleteEvent(item.id);
        loadLocalData();
        onShowToast(
          t('admOpsBExt.ge_deletedTitle'),
          t('admOpsBExt.ge_deletedDesc', { title: item.title }),
          'info'
        );
      } else {
        onShowToast(t('admOpsBExt.ge_deleteErrTitle'), data.message || res.statusText, 'error');
      }
    } catch (err: any) {
      onShowToast(t('admOpsBExt.ge_connErrTitle'), err?.message || t('admOpsBExt.ge_deleteErrDesc'), 'error');
    }
  };

  // Render Source Badge
  const renderSourceBadge = (type: GameEventSourceType, name: string) => {
    switch (type) {
      case 'FANPAGE':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/10 border border-blue-500/30 text-blue-400 text-[11px] font-bold">
            <Radio className="w-3 h-3 text-blue-400" />
            <span>Fanpage: {name}</span>
          </span>
        );
      case 'GROUP':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-500/10 border border-purple-500/30 text-purple-400 text-[11px] font-bold">
            <Users className="w-3 h-3 text-purple-400" />
            <span>Group: {name}</span>
          </span>
        );
      case 'WEB':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 text-[11px] font-bold">
            <Globe className="w-3 h-3 text-emerald-400" />
            <span>Web: {name}</span>
          </span>
        );
    }
  };

  // Render Time Status Badge
  const renderTimeStatusBadge = (event: GameEventItem) => {
    const timeStatus = getGameEventTimeStatus(event);

    if (event.is_no_end_date) {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[11px] font-black">
          <Clock className="w-3 h-3 text-amber-400" />
          <span>{t('admOpsBExt.ge_badgeNoEnd')}</span>
        </span>
      );
    }

    switch (timeStatus) {
      case 'HAPPENING':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[11px] font-black">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
            <span>{t('admOpsBExt.ge_badgeHappening')}</span>
          </span>
        );
      case 'UPCOMING':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-sky-500/20 border border-sky-500/40 text-sky-300 text-[11px] font-black">
            <Calendar className="w-3 h-3 text-sky-400" />
            <span>{t('admOpsBExt.ge_badgeUpcoming')}</span>
          </span>
        );
      case 'ENDED':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-700/50 border border-slate-600/50 text-slate-400 text-[11px] font-bold">
            <Clock className="w-3 h-3 text-slate-400" />
            <span>{t('admOpsBExt.ge_badgeEnded')}</span>
          </span>
        );
    }
  };

  return (
    <div className="space-y-5 animate-fade-in">
      {/* 1. Sub-tab header info */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card/40 border border-border/80 p-4 rounded-2xl">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <span className="text-sm font-black text-foreground">
              {subTab === 'pending'
                ? t('admOpsBExt.ge_headerPending')
                : t('admOpsBExt.ge_headerPublished')}
            </span>
            <span className="px-2 py-0.5 rounded-md bg-primary/20 text-primary-light text-xs font-mono font-bold">
              {t('admOpsBExt.ge_itemCount', { count: formatNumber(currentList.length) })}
            </span>
          </div>
          <p className="text-xs text-muted-foreground">
            {subTab === 'pending'
              ? t('admOpsBExt.ge_descPending')
              : t('admOpsBExt.ge_descPublished')}
          </p>
        </div>

        <div className="flex items-center gap-2">
          {/* Create Button (only on events tab) */}
          {subTab === 'events' && (
            <button
              type="button"
              onClick={handleOpenCreate}
              className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black transition-all active:scale-95 cursor-pointer shadow-md"
            >
              <Plus className="w-4 h-4" />
              <span>{t('admOpsBExt.ge_btnCreate')}</span>
            </button>
          )}

          {/* Sync Button */}
          <button
            type="button"
            disabled={isSyncing}
            onClick={handleSyncWithServer}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground text-xs font-bold border border-border transition-all active:scale-95 cursor-pointer"
            title={t('admOpsBExt.ge_btnSyncTitle')}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-primary' : ''}`} />
            <span>{isSyncing ? t('admOpsBExt.ge_btnSyncing') : t('admOpsBExt.ge_btnSync')}</span>
          </button>
        </div>
      </div>

      {/* 2. Filter & Search Bar */}
      <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-card/60 border border-border/80 p-3.5 rounded-2xl">
        {/* Time Status Filter (on events tab) */}
        {subTab === 'events' && (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0 scrollbar-none">
            <button
              type="button"
              onClick={() => setTimeFilter('ALL')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeFilter === 'ALL'
                  ? 'bg-primary text-white shadow-xs'
                  : 'bg-muted/50 hover:bg-muted text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('admOpsBExt.ge_filterAll', { count: counts.published })}
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('HAPPENING')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeFilter === 'HAPPENING'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-muted/50 hover:bg-muted text-emerald-400 hover:text-emerald-300'
              }`}
            >
              {t('admOpsBExt.ge_filterHappening', { count: counts.happening })}
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('UPCOMING')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeFilter === 'UPCOMING'
                  ? 'bg-sky-600 text-white shadow-xs'
                  : 'bg-muted/50 hover:bg-muted text-sky-400 hover:text-sky-300'
              }`}
            >
              {t('admOpsBExt.ge_filterUpcoming', { count: counts.upcoming })}
            </button>
            <button
              type="button"
              onClick={() => setTimeFilter('ENDED')}
              className={`px-3 py-1 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                timeFilter === 'ENDED'
                  ? 'bg-slate-700 text-white shadow-xs'
                  : 'bg-muted/50 hover:bg-muted text-slate-400 hover:text-slate-300'
              }`}
            >
              {t('admOpsBExt.ge_filterEnded', { count: counts.ended })}
            </button>
          </div>
        )}

        {/* Search & Game Filter */}
        <div className="flex items-center gap-2 flex-1 max-w-lg">
          <select
            value={gameFilter}
            onChange={(e) => setGameFilter(e.target.value)}
            className="w-40 sm:w-48 bg-background border border-border rounded-xl px-2.5 py-1.5 text-xs font-semibold text-foreground truncate"
          >
            <option value="ALL">{t('admOpsBExt.ge_allGamesOpt')}</option>
            {games.map((g) => (
              <option key={g.slug} value={g.slug}>
                {g.name}
              </option>
            ))}
          </select>

          <div className="relative flex-1">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t('admOpsBExt.ge_searchPlaceholder')}
              className="w-full bg-background border border-border rounded-xl pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-hidden focus:border-primary"
            />
          </div>
        </div>
      </div>

      {/* 3. Table of Events */}
      {currentList.length === 0 ? (
        <div className="py-12 text-center bg-card/30 border border-border/60 rounded-2xl p-6">
          <Zap className="w-10 h-10 text-muted-foreground mx-auto mb-2 opacity-40" />
          <h3 className="text-sm font-bold text-foreground">
            {subTab === 'pending' ? t('admOpsBExt.ge_emptyPendingTitle') : t('admOpsBExt.ge_emptyPublishedTitle')}
          </h3>
          <p className="text-xs text-muted-foreground mt-1">
            {subTab === 'pending'
              ? t('admOpsBExt.ge_emptyPendingDesc')
              : t('admOpsBExt.ge_emptyPublishedDesc')}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-border/80 bg-card/60 shadow-sm">
          <table className="w-full table-fixed text-left text-xs">
            <thead className="bg-muted/60 text-muted-foreground font-black uppercase text-[10px] tracking-wider border-b border-border/80">
              <tr>
                <th className="px-3 py-2.5 w-[18%]">{t('admOpsBExt.ge_colGame')}</th>
                <th className="px-3 py-2.5 w-[22%]">{t('admOpsBExt.ge_colTitle')}</th>
                <th className="px-3 py-2.5 w-[14%]">{t('admOpsBExt.ge_colSource')}</th>
                <th className="px-3 py-2.5 w-[18%]">{t('admOpsBExt.ge_colTimeStatus')}</th>
                <th className="px-3 py-2.5 w-[16%]">{t('admOpsBExt.ge_colJoinCode')}</th>
                <th className="px-3 py-2.5 w-[12%] text-right">{t('admOpsBExt.ge_colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {currentList.map((item) => (
                <tr key={item.id} className="hover:bg-muted/30 transition-colors">
                  {/* Game & Icon */}
                  <td className="px-3 py-2 whitespace-nowrap align-middle">
                    <div className="flex items-center gap-2.5">
                      <img
                        src={(item.game_icon && !item.game_icon.startsWith('/game_icons/')) ? item.game_icon : '/package-placeholder.svg'}
                        alt={item.game_name}
                        className="w-9 h-9 rounded-xl object-cover ring-1 ring-border shadow-2xs shrink-0 bg-slate-900"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          target.onerror = null;
                          target.src = '/package-placeholder.svg';
                        }}
                      />
                      <div className="min-w-0">
                        <div className="font-bold text-foreground truncate max-w-[140px]">
                          {item.game_name}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono truncate max-w-[140px]">
                          {item.game_slug}
                        </div>
                      </div>
                    </div>
                  </td>

                  {/* Title */}
                  <td className="px-3 py-2 align-middle">
                    <div className="font-bold text-foreground line-clamp-2 max-w-[220px]">
                      {item.title}
                    </div>
                    {item.created_by && (
                      <span className="text-[9.5px] font-mono text-muted-foreground">
                        [{item.created_by}]
                      </span>
                    )}
                  </td>

                  {/* Source */}
                  <td className="px-3 py-2 whitespace-nowrap align-middle">
                    <div className="space-y-1">
                      <div>{renderSourceBadge(item.source_type, item.source_name)}</div>
                      <a
                        href={item.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline"
                        title={item.source_url}
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span className="truncate max-w-[150px]">{t('admOpsBExt.ge_viewSource')}</span>
                      </a>
                    </div>
                  </td>

                  {/* Time & Status */}
                  <td className="px-3 py-2 whitespace-nowrap align-middle">
                    <div className="space-y-1">
                      <div>{renderTimeStatusBadge(item)}</div>
                      <div className="text-[11px] font-mono text-muted-foreground">
                        {item.is_no_end_date ? (
                          <span className="text-amber-400">{t('admOpsBExt.ge_fromNoEnd', { start: formatDateTimeVN(item.start_time) })}</span>
                        ) : (
                          <span className="inline-flex items-center gap-1">
                            {formatDateTimeVN(item.start_time)} <ArrowRight className="w-3 h-3 shrink-0" aria-hidden="true" /> {formatDateTimeVN(item.end_time)}
                          </span>
                        )}
                      </div>
                    </div>
                  </td>

                  {/* Instructions & Code */}
                  <td className="px-3 py-2 align-middle">
                    <div className="space-y-1 max-w-[240px]">
                      <p className="text-[11px] text-muted-foreground line-clamp-2">
                        {item.how_to_join}
                      </p>
                      {item.related_code ? (
                        <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono font-bold text-[11px]">
                          <Gift className="w-3 h-3 text-amber-400" />
                          <span>{item.related_code}</span>
                        </div>
                      ) : (
                        <span className="text-[10px] text-slate-500 italic">{t('admOpsBExt.ge_noCode')}</span>
                      )}
                    </div>
                  </td>

                  {/* Actions */}
                  <td className="px-3 py-2 text-right whitespace-nowrap align-middle">
                    <div className="flex items-center justify-end gap-1.5">
                      {subTab === 'pending' ? (
                        <>
                          {/* Approve Button */}
                          <button
                            type="button"
                            onClick={() => handleApprovePending(item)}
                            className="p-1.5 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer"
                            title={t('admOpsBExt.ge_actionApproveTitle')}
                          >
                            <CheckCircle className="w-4 h-4" />
                          </button>

                          {/* Edit before approve */}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="p-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground border border-border transition-all cursor-pointer"
                            title={t('admOpsBExt.ge_actionEditContentTitle')}
                          >
                            <Edit className="w-4 h-4" />
                          </button>

                          {/* Reject Button */}
                          <button
                            type="button"
                            onClick={() => handleRejectPending(item)}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-all cursor-pointer"
                            title={t('admOpsBExt.ge_actionRejectTitle')}
                          >
                            <XCircle className="w-4 h-4" />
                          </button>
                        </>
                      ) : (
                        <>
                          {/* Edit Button */}
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(item)}
                            className="p-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground border border-border transition-all cursor-pointer"
                            title={t('admOpsBExt.ge_actionEditTitle')}
                          >
                            <Edit className="w-4 h-4" />
                          </button>

                          {/* Delete Button */}
                          <button
                            type="button"
                            onClick={() => handleDeleteEvent(item)}
                            className="p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-all cursor-pointer"
                            title={t('admOpsBExt.ge_actionDeleteTitle')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* 4. Create / Edit Event Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-fade-in">
          <div className="relative w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-card border border-border/80 p-6 shadow-2xl space-y-5">
            {/* Modal Header */}
            <div className="flex items-center justify-between pb-4 border-b border-border/80">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-xl bg-amber-500/20 border border-amber-500/40 flex items-center justify-center text-amber-400">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-base font-black text-foreground">
                    {editingEvent.id ? t('admOpsBExt.ge_modalEditTitle') : t('admOpsBExt.ge_modalCreateTitle')}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {t('admOpsBExt.ge_modalSubtitle')}
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Modal Body: Form Inputs */}
            <div className="space-y-4 text-xs">
              {/* Field 1: Game Selector */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground flex items-center gap-1.5">
                  <span>{t('admOpsBExt.ge_field1Game')}</span>
                  <span className="text-rose-500">*</span>
                </label>
                <SearchableGameSelect
                  games={games}
                  selectedGameSlug={editingEvent.game_slug || ''}
                  onSelectGame={(g) => {
                    if (g) {
                      setEditingEvent({
                        ...editingEvent,
                        game_name: g.name,
                        game_slug: g.slug,
                        game_icon: (g.icon_url && !g.icon_url.startsWith('/game_icons/')) ? g.icon_url : '/package-placeholder.svg',
                      });
                    }
                  }}
                  placeholder={t('admOpsBExt.ge_field1Placeholder')}
                />
                {editingEvent.game_slug && (
                  <div className="flex items-center gap-2 pt-1 text-[11px] text-muted-foreground">
                    <img
                      src={(editingEvent.game_icon && !editingEvent.game_icon.startsWith('/game_icons/')) ? editingEvent.game_icon : '/package-placeholder.svg'}
                      alt=""
                      className="w-5 h-5 rounded-md object-cover ring-1 ring-border"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.onerror = null;
                        target.src = '/package-placeholder.svg';
                      }}
                    />
                    <span>{t('admOpsBExt.ge_selectedGameLabel')} <strong>{editingEvent.game_name}</strong> (Slug: {editingEvent.game_slug})</span>
                  </div>
                )}
              </div>

              {/* Field 2: Event Title */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground flex items-center gap-1.5">
                  <span>{t('admOpsBExt.ge_field2Title')}</span>
                  <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  value={editingEvent.title || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, title: e.target.value })}
                  placeholder={t('admOpsBExt.ge_field2Placeholder')}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2 text-foreground font-semibold focus:outline-hidden focus:border-primary"
                />
              </div>

              {/* Field 3: Source (Type, Name, URL) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1.5">
                  <label className="font-bold text-foreground">{t('admOpsBExt.ge_fieldSourceType')}</label>
                  <select
                    value={editingEvent.source_type || 'FANPAGE'}
                    onChange={(e) =>
                      setEditingEvent({
                        ...editingEvent,
                        source_type: e.target.value as GameEventSourceType,
                      })
                    }
                    className="w-full bg-background border border-border rounded-xl px-2.5 py-2 text-foreground font-medium focus:outline-hidden focus:border-primary"
                  >
                    <option value="FANPAGE">{t('admOpsBExt.ge_optFanpage')}</option>
                    <option value="GROUP">{t('admOpsBExt.ge_optGroup')}</option>
                    <option value="WEB">{t('admOpsBExt.ge_optWeb')}</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-foreground">{t('admOpsBExt.ge_fieldSourceName')}</label>
                  <input
                    type="text"
                    value={editingEvent.source_name || ''}
                    onChange={(e) => setEditingEvent({ ...editingEvent, source_name: e.target.value })}
                    placeholder={t('admOpsBExt.ge_fieldSourceNamePlaceholder')}
                    className="w-full bg-background border border-border rounded-xl px-3 py-2 text-foreground focus:outline-hidden focus:border-primary"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="font-bold text-foreground flex items-center justify-between">
                    <span>{t('admOpsBExt.ge_fieldSourceUrl')}</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <div className="flex items-center gap-1">
                    <input
                      type="url"
                      value={editingEvent.source_url || ''}
                      onChange={(e) => setEditingEvent({ ...editingEvent, source_url: e.target.value })}
                      placeholder="https://..."
                      className="w-full bg-background border border-border rounded-xl px-3 py-2 text-foreground focus:outline-hidden focus:border-primary"
                    />
                    {editingEvent.source_url && (
                      <a
                        href={editingEvent.source_url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="p-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground border border-border shrink-0"
                        title={t('admOpsBExt.ge_openLinkTitle')}
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    )}
                  </div>
                </div>
              </div>

              {/* Field 4: Time (Start, End, No End Date) */}
              <div className="space-y-2 p-3 rounded-2xl bg-muted/30 border border-border/60">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-foreground">{t('admOpsBExt.ge_field3Time')}</span>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={!!editingEvent.is_no_end_date}
                      onChange={(e) =>
                        setEditingEvent({
                          ...editingEvent,
                          is_no_end_date: e.target.checked,
                        })
                      }
                      className="rounded border-border text-amber-500 focus:ring-0"
                    />
                    <span>{t('admOpsBExt.ge_fieldNoEndCheck')}</span>
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-[11px] text-muted-foreground">{t('admOpsBExt.ge_fieldStart')}</label>
                    <input
                      type="datetime-local"
                      value={toDateTimeLocal(editingEvent.start_time)}
                      onChange={(e) =>
                        setEditingEvent({
                          ...editingEvent,
                          start_time: e.target.value ? new Date(e.target.value).toISOString() : '',
                        })
                      }
                      className="w-full bg-background border border-border rounded-xl px-3 py-1.5 text-foreground focus:outline-hidden focus:border-primary font-mono text-[11px]"
                    />
                  </div>

                  {!editingEvent.is_no_end_date && (
                    <div className="space-y-1">
                      <label className="text-[11px] text-muted-foreground">{t('admOpsBExt.ge_fieldEnd')}</label>
                      <input
                        type="datetime-local"
                        value={toDateTimeLocal(editingEvent.end_time)}
                        onChange={(e) =>
                          setEditingEvent({
                            ...editingEvent,
                            end_time: e.target.value ? new Date(e.target.value).toISOString() : '',
                          })
                        }
                        className="w-full bg-background border border-border rounded-xl px-3 py-1.5 text-foreground focus:outline-hidden focus:border-primary font-mono text-[11px]"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Field 5: How to join */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span>{t('admOpsBExt.ge_field4Join')}</span>
                    <span className="text-rose-500">*</span>
                  </div>
                  <span className="text-[11px] text-muted-foreground italic">
                    {t('admOpsBExt.ge_field4Hint')}
                  </span>
                </label>
                <textarea
                  rows={2}
                  value={editingEvent.how_to_join || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, how_to_join: e.target.value })}
                  placeholder={t('admOpsBExt.ge_field4Placeholder')}
                  className="w-full bg-background border border-border rounded-xl p-3 text-foreground leading-relaxed focus:outline-hidden focus:border-primary resize-none"
                />
              </div>

              {/* Field 6: Related Code */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground flex items-center justify-between">
                  <span>{t('admOpsBExt.ge_field5Code')}</span>
                  <span className="text-[11px] text-amber-400 font-normal">
                    {t('admOpsBExt.ge_field5Hint')}
                  </span>
                </label>
                <input
                  type="text"
                  value={editingEvent.related_code || ''}
                  onChange={(e) => setEditingEvent({ ...editingEvent, related_code: e.target.value })}
                  placeholder={t('admOpsBExt.ge_field5Placeholder')}
                  className="w-full bg-background border border-border rounded-xl px-3 py-2 text-foreground font-mono focus:outline-hidden focus:border-primary"
                />
              </div>

              {/* Status Select */}
              <div className="flex items-center gap-3 pt-1">
                <label className="font-bold text-foreground">{t('admOpsBExt.ge_fieldPublishStatus')}</label>
                <select
                  value={editingEvent.status || 'PUBLISHED'}
                  onChange={(e) =>
                    setEditingEvent({
                      ...editingEvent,
                      status: e.target.value as GameEventStatus,
                    })
                  }
                  className="bg-background border border-border rounded-xl px-3 py-1.5 text-foreground font-bold focus:outline-hidden focus:border-primary"
                >
                  <option value="PUBLISHED">{t('admOpsBExt.ge_optPublished')}</option>
                  <option value="PENDING">{t('admOpsBExt.ge_optPending')}</option>
                </select>
              </div>
            </div>

            {/* Modal Footer */}
            <div className="flex items-center justify-end gap-2.5 pt-4 border-t border-border/80">
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-4 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-semibold text-xs transition-colors cursor-pointer"
              >
                {t('admOpsBExt.ge_btnCancel')}
              </button>

              <button
                type="button"
                disabled={isSaving}
                onClick={handleSaveEvent}
                className="flex items-center gap-1.5 px-5 py-2 rounded-xl bg-primary hover:bg-primary-dark text-white font-bold text-xs transition-all active:scale-95 cursor-pointer shadow-md disabled:opacity-50"
              >
                <Save className="w-4 h-4" />
                <span>{isSaving ? t('admOpsBExt.ge_saving') : t('admOpsBExt.ge_btnSave')}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
