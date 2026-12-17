import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Mail,
  Send,
  Settings,
  Users,
  History,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ShieldCheck,
  Search,
  Trash2,
  Eye,
  EyeOff,
  RefreshCw,
  Gift,
  Flame,
  Gamepad2,
  Sparkles,
  ExternalLink,
  Download,
  X,
} from 'lucide-react';
import { buildCyberpunkEmailHtml, EmailProviderConfig, DEFAULT_EMAIL_CONFIG } from '../../../functions/api/notifications/_emailHelper';
import { dataService } from '../../services/dataService';
import type { GameItem } from '../../types/game';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface SubscriberItem {
  id: string;
  email: string;
  userId?: string | null;
  notifyFollowedCodes: boolean;
  notifyGiveaways: boolean;
  notifySales: boolean;
  subscribedGames: string[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

interface EmailLogItem {
  id: string;
  type: 'CODE_DROP' | 'GIVEAWAY' | 'FLASH_SALE' | 'BROADCAST' | 'TEST';
  title: string;
  subject: string;
  recipientCount: number;
  successCount: number;
  status: 'SENT' | 'FAILED';
  sentBy: string;
  errorMessage?: string;
  createdAt: string;
}

export interface EmailNotificationModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const EmailNotificationModule: React.FC<EmailNotificationModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [activeTab, setActiveTab] = useState<'subscribers' | 'broadcast' | 'settings' | 'logs'>('subscribers');

  // Subscribers State
  const [subscribers, setSubscribers] = useState<SubscriberItem[]>([]);
  const [subSearch, setSubSearch] = useState('');
  const [isLoadingSubs, setIsLoadingSubs] = useState(false);

  // Settings State
  const [config, setConfig] = useState<EmailProviderConfig>(DEFAULT_EMAIL_CONFIG);
  const [showApiKey, setShowApiKey] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [testEmail, setTestEmail] = useState('');
  const [isSendingTest, setIsSendingTest] = useState(false);

  // Broadcast State
  const [broadcastType, setBroadcastType] = useState<'BROADCAST' | 'GIVEAWAY' | 'FLASH_SALE' | 'CODE_DROP'>('BROADCAST');
  const [targetGroup, setTargetGroup] = useState<'ALL' | 'GIVEAWAY' | 'SALE' | 'GAME'>('ALL');
  const [selectedGameSlug, setSelectedGameSlug] = useState('');
  const [emailSubject, setEmailSubject] = useState(() => t('admGrowthExt.emlDefaultSubject'));
  const [emailTitle, setEmailTitle] = useState(() => t('admGrowthExt.emlDefaultTitle'));
  const [emailDescription, setEmailDescription] = useState(() => t('admGrowthExt.emlDefaultDesc'));
  const [ctaText, setCtaText] = useState(() => t('admGrowthExt.emlDefaultCta'));
  const [ctaUrl, setCtaUrl] = useState('https://universal-mall-shop.pages.dev');
  const [isSendingBroadcast, setIsSendingBroadcast] = useState(false);
  const [allGames, setAllGames] = useState<GameItem[]>([]);

  // Logs State
  const [logs, setLogs] = useState<EmailLogItem[]>([]);
  const [isLoadingLogs, setIsLoadingLogs] = useState(false);

  // Toast / Status Message
  const [statusMsg, setStatusMsg] = useState<{ text: string; type: 'success' | 'error' | 'info' } | null>(null);

  const getAdminHeaders = (): HeadersInit => {
    const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    const syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    if (syncKey) headers['X-Sync-Key'] = syncKey;
    return headers;
  };

  const showStatus = (text: string, type: 'success' | 'error' | 'info') => {
    setStatusMsg({ text, type });
    if (onShowToast) {
      onShowToast(text, undefined, type);
    }
    setTimeout(() => setStatusMsg(null), 5000);
  };

  // 1. Fetch subscribers list
  const fetchSubscribers = async () => {
    setIsLoadingSubs(true);
    try {
      const res = await fetch('/api/notifications/subscribers', { headers: getAdminHeaders() });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.subscribers)) {
        setSubscribers(data.subscribers);
      }
    } catch (err) {
      console.warn('[Fetch Subscribers]', err);
    } finally {
      setIsLoadingSubs(false);
    }
  };

  // 2. Fetch email configuration
  const fetchConfig = async () => {
    try {
      const res = await fetch('/api/notifications/settings', { headers: getAdminHeaders() });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success && data.config) {
        setConfig(data.config);
      }
    } catch (err) {
      console.warn('[Fetch Config]', err);
    }
  };

  // 3. Fetch delivery logs
  const fetchLogs = async () => {
    setIsLoadingLogs(true);
    try {
      const res = await fetch('/api/notifications/logs', { headers: getAdminHeaders() });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success && Array.isArray(data.logs)) {
        setLogs(data.logs);
      }
    } catch (err) {
      console.warn('[Fetch Logs]', err);
    } finally {
      setIsLoadingLogs(false);
    }
  };

  useEffect(() => {
    setAllGames(dataService.getGames());
    fetchSubscribers();
    fetchConfig();
    fetchLogs();
  }, []);

  // Delete subscriber
  const handleDeleteSub = async (id: string, email: string) => {
    if (!(await appConfirm(t('admGrowthExt.emlConfirmDeleteSub', { email }), { tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/notifications/subscribers?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: getAdminHeaders(),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        showStatus(t('admGrowthExt.emlDeletedSub', { email }), 'success');
        setSubscribers((prev) => prev.filter((s) => s.id !== id));
      } else {
        showStatus(data?.message || t('admGrowthExt.emlDeleteSubErr'), 'error');
      }
    } catch {
      showStatus(t('admGrowthExt.emlDeleteNetErr'), 'error');
    }
  };

  // Save configuration
  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSavingConfig(true);
    try {
      const res = await fetch('/api/notifications/settings', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify(config),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        showStatus(t('admGrowthExt.emlConfigSaved'), 'success');
        if (data.config) setConfig(data.config);
      } else {
        showStatus(data?.message || t('admGrowthExt.emlConfigSaveErr'), 'error');
      }
    } catch {
      showStatus(t('admGrowthExt.emlConfigSaveNetErr'), 'error');
    } finally {
      setIsSavingConfig(false);
    }
  };

  // Send test email
  const handleSendTestEmail = async () => {
    if (!testEmail || !testEmail.includes('@')) {
      showStatus(t('admGrowthExt.emlInvalidTestEmail'), 'error');
      return;
    }
    setIsSendingTest(true);
    try {
      const res = await fetch('/api/notifications/send', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          type: 'TEST',
          testEmail: testEmail.trim(),
          title: t('admGrowthExt.emlTestTitle'),
          subject: t('admGrowthExt.emlTestSubject'),
          description: t('admGrowthExt.emlTestDesc'),
          ctaText: t('admGrowthExt.emlTestCta'),
          ctaUrl: 'https://universal-mall-shop.pages.dev',
        }),
      });

      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        showStatus(t('admGrowthExt.emlTestSentSuccess', { email: testEmail }), 'success');
        fetchLogs();
      } else {
        showStatus(data?.message || t('admGrowthExt.emlTestSentFail'), 'error');
      }
    } catch {
      showStatus(t('admGrowthExt.emlTestNetErr'), 'error');
    } finally {
      setIsSendingTest(false);
    }
  };

  // Send broadcast
  const handleSendBroadcast = async () => {
    const targetDesc =
      targetGroup === 'ALL'
        ? t('admGrowthExt.emlTargetAll')
        : targetGroup === 'GIVEAWAY'
        ? t('admGrowthExt.emlTargetGiveaway')
        : targetGroup === 'SALE'
        ? t('admGrowthExt.emlTargetSale')
        : t('admGrowthExt.emlTargetGame', { slug: selectedGameSlug });

    if (!(await appConfirm(t('admGrowthExt.emlConfirmBroadcast', { type: broadcastType, target: targetDesc })))) {
      return;
    }

    setIsSendingBroadcast(true);
    try {
      const selectedGame = allGames.find((g) => g.slug === selectedGameSlug);
      const res = await fetch('/api/notifications/send', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          type: broadcastType,
          targetGroup,
          gameSlug: selectedGameSlug,
          gameName: selectedGame?.name,
          title: emailTitle,
          subject: emailSubject,
          description: emailDescription,
          ctaText,
          ctaUrl,
        }),
      });

      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        showStatus(t('admGrowthExt.emlBroadcastSuccess', { success: data.successCount, total: data.recipientCount }), 'success');
        fetchLogs();
      } else {
        showStatus(data?.message || t('admGrowthExt.emlBroadcastFail'), 'error');
      }
    } catch {
      showStatus(t('admGrowthExt.emlBroadcastNetErr'), 'error');
    } finally {
      setIsSendingBroadcast(false);
    }
  };

  // Filter subscribers by search query
  const filteredSubs = subscribers.filter((s) => {
    if (!subSearch) return true;
    const q = subSearch.toLowerCase();
    return s.email.toLowerCase().includes(q) || s.subscribedGames.some((g) => g.toLowerCase().includes(q));
  });

  // KPI Calculations
  const totalSubs = subscribers.filter((s) => s.isActive).length;
  const codeSubs = subscribers.filter((s) => s.isActive && s.notifyFollowedCodes).length;
  const gwSubs = subscribers.filter((s) => s.isActive && s.notifyGiveaways).length;
  const saleSubs = subscribers.filter((s) => s.isActive && s.notifySales).length;

  return (
    <div className="space-y-6">
      {/* Status Alert Banner */}
      {statusMsg && (
        <div
          className={`p-3.5 rounded-xl border flex items-center justify-between text-xs font-bold animate-fade-in ${
            statusMsg.type === 'success'
              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
              : statusMsg.type === 'error'
              ? 'bg-rose-500/15 text-rose-300 border-rose-500/30'
              : 'bg-secondary/15 text-secondary border-secondary/30'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMsg.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
            <span>{statusMsg.text}</span>
          </div>
          <button onClick={() => setStatusMsg(null)} className="text-muted-foreground hover:text-foreground" aria-label={t('common.close')}>
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* 4 KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-cyber-card">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admGrowthExt.emlKpiTotalTitle')}</span>
            <Users className="w-4 h-4 text-secondary" />
          </div>
          <div className="text-2xl font-black font-display text-foreground">{totalSubs}</div>
          <p className="text-[11px] text-muted-foreground mt-1">{t('admGrowthExt.emlKpiTotalSub')}</p>
        </div>

        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-cyber-card">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admGrowthExt.emlKpiCodeTitle')}</span>
            <Gamepad2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-black font-display text-emerald-400">{codeSubs}</div>
          <p className="text-[11px] text-muted-foreground mt-1">{t('admGrowthExt.emlKpiCodeSub')}</p>
        </div>

        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-cyber-card">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admGrowthExt.emlKpiGwTitle')}</span>
            <Gift className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-black font-display text-amber-400">{gwSubs}</div>
          <p className="text-[11px] text-muted-foreground mt-1">{t('admGrowthExt.emlKpiGwSub')}</p>
        </div>

        <div className="bg-card border border-border/80 rounded-2xl p-4 shadow-cyber-card">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">{t('admGrowthExt.emlKpiSaleTitle')}</span>
            <Flame className="w-4 h-4 text-rose-400" />
          </div>
          <div className="text-2xl font-black font-display text-rose-400">{saleSubs}</div>
          <p className="text-[11px] text-muted-foreground mt-1">{t('admGrowthExt.emlKpiSaleSub')}</p>
        </div>
      </div>

      {/* Main Tabs Navigation */}
      <div className="flex items-center gap-2 border-b border-border/80 pb-2 overflow-x-auto scrollbar-none">
        <button
          onClick={() => setActiveTab('subscribers')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'subscribers'
              ? 'bg-secondary text-white shadow-neon-teal'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>{t('admGrowthExt.emlTabSubs', { count: filteredSubs.length })}</span>
        </button>

        <button
          onClick={() => setActiveTab('broadcast')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'broadcast'
              ? 'bg-secondary text-white shadow-neon-teal'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
        >
          <Send className="w-4 h-4" />
          <span>{t('admGrowthExt.emlTabBroadcast')}</span>
        </button>

        <button
          onClick={() => setActiveTab('settings')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'settings'
              ? 'bg-secondary text-white shadow-neon-teal'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
        >
          <Settings className="w-4 h-4" />
          <span>{t('admGrowthExt.emlTabSettings')}</span>
          {!config.isEnabled && (
            <span className="w-2 h-2 rounded-full bg-amber-400" title={t('admGrowthExt.emlNotActivatedTitle')} />
          )}
        </button>

        <button
          onClick={() => setActiveTab('logs')}
          className={`px-4 py-2 rounded-xl text-xs sm:text-sm font-bold flex items-center gap-2 transition-all cursor-pointer ${
            activeTab === 'logs'
              ? 'bg-secondary text-white shadow-neon-teal'
              : 'text-muted-foreground hover:text-foreground hover:bg-muted'
          }`}
        >
          <History className="w-4 h-4" />
          <span>{t('admGrowthExt.emlTabLogs', { count: logs.length })}</span>
        </button>
      </div>

      {/* TAB 1: SUBSCRIBERS */}
      {activeTab === 'subscribers' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                value={subSearch}
                onChange={(e) => setSubSearch(e.target.value)}
                placeholder={t('admGrowthExt.emlSubSearchPlaceholder')}
                className="w-full pl-10 pr-4 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
              />
            </div>
            <button
              onClick={fetchSubscribers}
              disabled={isLoadingSubs}
              className="px-3.5 py-2 rounded-xl bg-card border border-border text-xs font-bold text-foreground hover:border-secondary flex items-center gap-1.5 cursor-pointer self-start sm:self-auto"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingSubs ? 'animate-spin' : ''}`} />
              <span>{t('admGrowthExt.emlRefreshBtn')}</span>
            </button>
          </div>

          <div className="bg-card border border-border/80 rounded-2xl overflow-hidden shadow-cyber-card">
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground uppercase text-[10px] font-bold">
                  <tr>
                    <th className="w-[24%] p-3.5">{t('admGrowthExt.emlColEmail')}</th>
                    <th className="w-[22%] p-3.5">{t('admGrowthExt.emlColPrefs')}</th>
                    <th className="w-[22%] p-3.5">{t('admGrowthExt.emlColGames')}</th>
                    <th className="w-[12%] p-3.5">{t('admGrowthExt.emlColStatus')}</th>
                    <th className="w-[12%] p-3.5">{t('admGrowthExt.emlColSubDate')}</th>
                    <th className="w-[8%] p-3.5 text-right">{t('admGrowthExt.emlColActions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono">
                  {filteredSubs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground font-sans">
                        {t('admGrowthExt.emlSubsEmpty')}
                      </td>
                    </tr>
                  ) : (
                    filteredSubs.map((sub) => (
                      <tr key={sub.id} className="hover:bg-muted/20 transition-colors">
                        <td className="p-3.5 font-bold text-foreground font-sans truncate" title={sub.email}>
                          {sub.email}
                          {sub.userId && (
                            <span className="ml-1.5 text-[9px] px-1.5 py-0.2 rounded bg-secondary/15 text-secondary border border-secondary/30">
                              {t('admGrowthExt.emlBadgeMember')}
                            </span>
                          )}
                        </td>
                        <td className="p-3.5 font-sans">
                          <div className="flex flex-wrap gap-1">
                            {sub.notifyFollowedCodes && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30 font-bold">
                                {t('admGrowthExt.emlBadgeCodeGame')}
                              </span>
                            )}
                            {sub.notifyGiveaways && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-400 border border-amber-500/30 font-bold">
                                {t('admGrowthExt.emlBadgeGiveaway')}
                              </span>
                            )}
                            {sub.notifySales && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 font-bold">
                                {t('admGrowthExt.emlBadgeSale')}
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="p-3.5 font-sans">
                          {sub.subscribedGames.length === 0 ? (
                            <span className="text-muted-foreground italic text-[11px]">-</span>
                          ) : (
                            <div className="flex flex-wrap gap-1 max-w-xs">
                              {sub.subscribedGames.map((slug) => (
                                <span
                                  key={slug}
                                  className="text-[10px] px-1.5 py-0.2 rounded bg-muted border border-border text-slate-700 dark:text-slate-300"
                                >
                                  {slug}
                                </span>
                              ))}
                            </div>
                          )}
                        </td>
                        <td className="p-3.5 font-sans">
                          {sub.isActive ? (
                            <span className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400 animate-pulse" />
                              {t('admGrowthExt.emlStatusActive')}
                            </span>
                          ) : (
                            <span className="text-[10px] text-muted-foreground">{t('admGrowthExt.emlStatusUnsub')}</span>
                          )}
                        </td>
                        <td className="p-3.5 text-slate-600 dark:text-slate-400 text-[11px] truncate">
                          {sub.createdAt ? new Date(sub.createdAt).toLocaleDateString(localeTag) : '-'}
                        </td>
                        <td className="p-3.5 text-right font-sans">
                          <button
                            type="button"
                            onClick={() => handleDeleteSub(sub.id, sub.email)}
                            className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-500/15 transition-all cursor-pointer"
                            title={t('admGrowthExt.emlDeleteSubTitle')}
                            aria-label={t('admGrowthExt.emlDeleteSubTitle')}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: BROADCAST */}
      {activeTab === 'broadcast' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Left Column: Broadcast composition form */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-cyber-card space-y-4">
              <h3 className="font-heading font-black text-sm text-foreground flex items-center gap-2">
                <Send className="w-4 h-4 text-secondary" />
                <span>{t('admGrowthExt.emlBroadcastHeading')}</span>
              </h3>

              {/* Notification type */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlBroadcastTypeLabel')}</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'BROADCAST', label: t('admGrowthExt.emlTypeBroadcast'), icon: Sparkles, color: 'text-secondary' },
                    { id: 'CODE_DROP', label: t('admGrowthExt.emlTypeCodeDrop'), icon: Gamepad2, color: 'text-emerald-400' },
                    { id: 'GIVEAWAY', label: t('admGrowthExt.emlTypeGiveaway'), icon: Gift, color: 'text-amber-400' },
                    { id: 'FLASH_SALE', label: t('admGrowthExt.emlTypeFlashSale'), icon: Flame, color: 'text-rose-400' },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setBroadcastType(item.id as any)}
                      className={`p-2.5 rounded-xl border text-xs font-bold flex items-center gap-2 transition-all cursor-pointer ${
                        broadcastType === item.id
                          ? 'bg-secondary/15 border-secondary text-foreground shadow-sm'
                          : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted'
                      }`}
                    >
                      <item.icon className={`w-4 h-4 ${item.color}`} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Target recipient segment */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlTargetGroupLabel')}</label>
                <select
                  value={targetGroup}
                  onChange={(e) => setTargetGroup(e.target.value as any)}
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                >
                  <option value="ALL">{t('admGrowthExt.emlOptTargetAll', { count: totalSubs })}</option>
                  <option value="GIVEAWAY">{t('admGrowthExt.emlOptTargetGw', { count: gwSubs })}</option>
                  <option value="SALE">{t('admGrowthExt.emlOptTargetSale', { count: saleSubs })}</option>
                  <option value="GAME">{t('admGrowthExt.emlOptTargetGame')}</option>
                </select>
              </div>

              {/* When GAME segment is selected */}
              {targetGroup === 'GAME' && (
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlSelectGameLabel')}</label>
                  <select
                    value={selectedGameSlug}
                    onChange={(e) => setSelectedGameSlug(e.target.value)}
                    className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                  >
                    <option value="">{t('admGrowthExt.emlSelectGamePlaceholder')}</option>
                    {allGames.map((g) => (
                      <option key={g.slug} value={g.slug}>
                        {g.name} ({g.publisher || t('admGrowthExt.emlPublisherFallback')})
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* Email subject */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  {t('admGrowthExt.emlSubjectLabel')}
                </label>
                <input
                  type="text"
                  value={emailSubject}
                  onChange={(e) => setEmailSubject(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                />
              </div>

              {/* In-email display heading */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  {t('admGrowthExt.emlH1Label')}
                </label>
                <input
                  type="text"
                  value={emailTitle}
                  onChange={(e) => setEmailTitle(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                />
              </div>

              {/* Email body content */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  {t('admGrowthExt.emlBodyLabel')}
                </label>
                <textarea
                  rows={4}
                  value={emailDescription}
                  onChange={(e) => setEmailDescription(e.target.value)}
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary resize-none"
                />
              </div>

              {/* CTA Link */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlCtaTextLabel')}</label>
                  <input
                    type="text"
                    value={ctaText}
                    onChange={(e) => setCtaText(e.target.value)}
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlCtaUrlLabel')}</label>
                  <input
                    type="text"
                    value={ctaUrl}
                    onChange={(e) => setCtaUrl(e.target.value)}
                    className="w-full px-3.5 py-2 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2">
                <button
                  type="button"
                  disabled={isSendingBroadcast}
                  onClick={handleSendBroadcast}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-secondary to-blue-600 hover:from-secondary/90 hover:to-blue-500 shadow-neon-teal transition-all flex items-center gap-2 cursor-pointer active:scale-95 disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>{isSendingBroadcast ? t('admGrowthExt.emlSendingBroadcastBtn') : t('admGrowthExt.emlSendBroadcastBtn')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* Right Column: Live Email Preview */}
          <div className="lg:col-span-6 space-y-4">
            <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-cyber-card space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-heading font-black text-sm text-foreground flex items-center gap-2">
                  <Eye className="w-4 h-4 text-emerald-400" />
                  <span>{t('admGrowthExt.emlPreviewHeading')}</span>
                </h3>
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-400 border border-emerald-500/30">
                  {t('admGrowthExt.emlDarkModeBadge')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">
                {t('admGrowthExt.emlPreviewDesc')}
              </p>

              {/* Iframe preview */}
              <div className="rounded-xl overflow-hidden border border-border/80 bg-black min-h-[460px] shadow-inner">
                <iframe
                  title={t('admGrowthExt.emlPreviewIframeTitle')}
                  srcDoc={buildCyberpunkEmailHtml({
                    type: broadcastType,
                    title: emailTitle,
                    description: emailDescription,
                    gameName: selectedGameSlug ? allGames.find((g) => g.slug === selectedGameSlug)?.name : undefined,
                    ctaText,
                    ctaUrl,
                  })}
                  className="w-full h-[520px] border-0"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: SETTINGS */}
      {activeTab === 'settings' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 space-y-4">
            <form onSubmit={handleSaveConfig} className="bg-card border border-border/80 rounded-2xl p-5 shadow-cyber-card space-y-4">
              <h3 className="font-heading font-black text-sm text-foreground flex items-center gap-2">
                <Settings className="w-4 h-4 text-secondary" />
                <span>{t('admGrowthExt.emlProviderHeading')}</span>
              </h3>

              {/* Enable/Disable email delivery */}
              <div className="p-3.5 rounded-xl bg-muted/30 border border-border flex items-center justify-between">
                <div>
                  <div className="font-bold text-xs text-foreground">{t('admGrowthExt.emlEnableEmailTitle')}</div>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    {t('admGrowthExt.emlEnableEmailDesc')}
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.isEnabled}
                    onChange={(e) => setConfig({ ...config, isEnabled: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-secondary"></div>
                </label>
              </div>

              {/* Select email provider */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">{t('admGrowthExt.emlSelectProviderLabel')}</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, provider: 'resend' })}
                    className={`p-3 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer ${
                      config.provider === 'resend'
                        ? 'bg-secondary/15 border-secondary text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground'
                    }`}
                  >
                    <div className="text-secondary font-black">{t('admGrowthExt.emlResendTitle')}</div>
                    <div className="text-[10px] text-muted-foreground mt-1">
                      {t('admGrowthExt.emlResendDesc')}
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfig({ ...config, provider: 'brevo' })}
                    className={`p-3 rounded-xl border text-xs font-bold text-left transition-all cursor-pointer ${
                      config.provider === 'brevo'
                        ? 'bg-secondary/15 border-secondary text-foreground'
                        : 'bg-muted/30 border-border text-muted-foreground'
                    }`}
                  >
                    <div className="text-secondary font-black">{t('admGrowthExt.emlBrevoTitle')}</div>
                    <div className="text-[10px] text-muted-foreground mt-1">
                      {t('admGrowthExt.emlBrevoDesc')}
                    </div>
                  </button>
                </div>
              </div>

              {/* API Key */}
              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  API Key ({config.provider === 'resend' ? 're_...' : 'xkeysib-...'}) <span className="text-rose-500">*</span>
                </label>
                <div className="relative">
                  <input
                    type={showApiKey ? 'text' : 'password'}
                    required
                    value={config.apiKey}
                    onChange={(e) => setConfig({ ...config, apiKey: e.target.value })}
                    placeholder={config.provider === 'resend' ? 're_123456789...' : 'xkeysib-...'}
                    className="w-full pr-10 pl-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Sender email address */}
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                    {t('admGrowthExt.emlSenderEmailLabel')}
                  </label>
                  <input
                    type="email"
                    value={config.senderEmail}
                    onChange={(e) => setConfig({ ...config, senderEmail: e.target.value })}
                    placeholder="notifications@codegame.shop"
                    className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                    {t('admGrowthExt.emlSenderNameLabel')}
                  </label>
                  <input
                    type="text"
                    value={config.senderName}
                    onChange={(e) => setConfig({ ...config, senderName: e.target.value })}
                    placeholder={t('admGrowthExt.emlSenderNamePlaceholder')}
                    className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                  />
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end">
                <button
                  type="submit"
                  disabled={isSavingConfig}
                  className="px-5 py-2.5 rounded-xl text-xs font-bold text-white bg-secondary hover:bg-secondary/90 shadow-neon-teal transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{isSavingConfig ? t('admGrowthExt.emlSavingBtn') : t('admGrowthExt.emlSaveConfigBtn')}</span>
                </button>
              </div>
            </form>
          </div>

          {/* Test Send Box */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-card border border-border/80 rounded-2xl p-5 shadow-cyber-card space-y-4">
              <h3 className="font-heading font-black text-sm text-foreground flex items-center gap-2">
                <Mail className="w-4 h-4 text-emerald-400" />
                <span>{t('admGrowthExt.emlTestBoxHeading')}</span>
              </h3>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t('admGrowthExt.emlTestBoxDesc')}
              </p>

              <div>
                <label className="block text-xs font-bold text-muted-foreground mb-1.5">
                  {t('admGrowthExt.emlTestEmailLabel')}
                </label>
                <input
                  type="email"
                  value={testEmail}
                  onChange={(e) => setTestEmail(e.target.value)}
                  placeholder="admin@gmail.com"
                  className="w-full px-3.5 py-2.5 bg-muted/40 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-secondary"
                />
              </div>

              <button
                type="button"
                disabled={isSendingTest || !config.apiKey}
                onClick={handleSendTestEmail}
                className="w-full py-2.5 rounded-xl text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-500 shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                <span>{isSendingTest ? t('admGrowthExt.emlSendingTestBtn') : t('admGrowthExt.emlSendTestBtn')}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: LOGS */}
      {activeTab === 'logs' && (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-xs text-muted-foreground">
              {t('admGrowthExt.emlLogsIntro')}
            </p>
            <button
              onClick={fetchLogs}
              disabled={isLoadingLogs}
              className="px-3 py-1.5 rounded-xl bg-card border border-border text-xs font-bold text-foreground hover:border-secondary flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isLoadingLogs ? 'animate-spin' : ''}`} />
              <span>{t('admGrowthExt.emlReloadBtn')}</span>
            </button>
          </div>

          <div className="bg-card border border-border/80 rounded-2xl overflow-hidden shadow-cyber-card">
            <div className="overflow-x-auto">
              <table className="w-full table-fixed text-left text-xs">
                <thead className="bg-muted/40 border-b border-border/80 text-muted-foreground uppercase text-[10px] font-bold">
                  <tr>
                    <th className="w-[18%] p-3.5">{t('admGrowthExt.emlLogColTime')}</th>
                    <th className="w-[14%] p-3.5">{t('admGrowthExt.emlLogColType')}</th>
                    <th className="w-[34%] p-3.5">{t('admGrowthExt.emlLogColSubject')}</th>
                    <th className="w-[11%] p-3.5">{t('admGrowthExt.emlLogColRecipients')}</th>
                    <th className="w-[11%] p-3.5">{t('admGrowthExt.emlLogColSuccess')}</th>
                    <th className="w-[12%] p-3.5">{t('admGrowthExt.emlLogColStatus')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60 font-mono text-[11px]">
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="p-8 text-center text-muted-foreground font-sans text-xs">
                        {t('admGrowthExt.emlLogsEmpty')}
                      </td>
                    </tr>
                  ) : (
                    logs.map((log) => (
                      <tr key={log.id} className="hover:bg-muted/20 transition-colors">
                        <td className="p-3.5 text-slate-600 dark:text-slate-400 truncate">
                          {log.createdAt ? new Date(log.createdAt).toLocaleString(localeTag) : '-'}
                        </td>
                        <td className="p-3.5 font-sans font-bold truncate">
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted border border-border">
                            {log.type}
                          </span>
                        </td>
                        <td className="p-3.5 font-sans text-foreground font-bold truncate" title={log.subject}>
                          {log.subject}
                        </td>
                        <td className="p-3.5 text-slate-700 dark:text-slate-300">{log.recipientCount}</td>
                        <td className="p-3.5 text-emerald-700 dark:text-emerald-400 font-bold">{log.successCount}</td>
                        <td className="p-3.5 font-sans">
                          {log.status === 'SENT' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border border-emerald-500/30">
                              {t('admGrowthExt.emlLogStatusSent')}
                            </span>
                          ) : (
                            <span
                              className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-400 border border-rose-500/30 cursor-help"
                              title={log.errorMessage || t('admGrowthExt.emlLogErrFallback')}
                            >
                              {t('admGrowthExt.emlLogStatusFailed')}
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
        </div>
      )}
    </div>
  );
};
