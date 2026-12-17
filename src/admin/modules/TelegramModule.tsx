import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Send,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  Server,
  Users,
  Bell,
  MessageSquare,
  ShieldCheck,
  Zap,
  ExternalLink,
  Clock,
  Radio,
  FileText,
  Sliders,
  Check,
  AlertTriangle,
  Eye,
  EyeOff,
  Save,
  KeyRound,
  Hash,
  Link,
  Bot,
  UserCheck,
  Dices,
  Inbox,
  SendHorizontal,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';

interface TelegramStats {
  total_linked_users: number;
  subscriptions_by_game: { game_slug: string; count: number }[];
  total_dm_sent_7d?: number;
  total_pending_dm?: number;
  recent_posts?: TelegramRecentPost[];
  recent_dms?: TelegramRecentPost[];
}

interface TelegramRecentPost {
  id: string;
  kind?: string;
  type?: string;
  ref_key?: string;
  title?: string;
  target?: string;
  chat_id?: string;
  thread_id?: number | null;
  message_id?: number | null;
  status?: string;
  error_message?: string;
  posted_at?: string;
  created_at?: string;
  content_snippet?: string;
}

interface WebhookInfoResult {
  url?: string;
  has_custom_certificate?: boolean;
  pending_update_count?: number;
  last_error_date?: number;
  last_error_message?: string;
  max_connections?: number;
  ip_address?: string;
}

interface ConfigStatus {
  has_token: boolean;
  has_group_id: boolean;
  has_admin_chat_id: boolean;
  has_webhook_secret: boolean;
  has_notify_key: boolean;
  bot_username: string | null;
  group_link: string | null;
  admin_chat_id_configured?: string;
}

export const TelegramModule: React.FC = () => {
  const { t, language } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [stats, setStats] = useState<TelegramStats>({
    total_linked_users: 0,
    subscriptions_by_game: [],
    total_dm_sent_7d: 0,
    total_pending_dm: 0,
  });
  const [recentPosts, setRecentPosts] = useState<TelegramRecentPost[]>([]);
  const [recentDms, setRecentDms] = useState<TelegramRecentPost[]>([]);
  const [webhookInfo, setWebhookInfo] = useState<WebhookInfoResult | null>(null);
  const [isSendingDigest, setIsSendingDigest] = useState(false);
  const [configStatus, setConfigStatus] = useState<ConfigStatus>({
    has_token: false,
    has_group_id: false,
    has_admin_chat_id: false,
    has_webhook_secret: false,
    has_notify_key: false,
    bot_username: null,
    group_link: null,
    admin_chat_id_configured: '',
  });

  // Connection Configuration Inputs
  const [botToken, setBotToken] = useState('');
  const [showBotToken, setShowBotToken] = useState(false);
  const [groupId, setGroupId] = useState('');
  const [botUsername, setBotUsername] = useState('');
  const [groupLink, setGroupLink] = useState('');
  const [adminChatId, setAdminChatId] = useState('');
  const [webhookSecret, setWebhookSecret] = useState('');
  const [notifyKey, setNotifyKey] = useState('');
  const [hasExistingToken, setHasExistingToken] = useState(false);

  const [isLoading, setIsLoading] = useState(false);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isSendingTest, setIsSendingTest] = useState(false);
  const [isUpdatingWebhook, setIsUpdatingWebhook] = useState(false);
  const [testMessage, setTestMessage] = useState(() => t('admGrowthExt.tgDefaultTestMsg'));
  const [testResult, setTestResult] = useState<{ success: boolean; message: string } | null>(null);
  const [actionNotice, setActionNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const getAuthHeaders = (): Record<string, string> => {
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token') ||
      '';
    const rawSyncKey =
      (sessionStorage.getItem('pine_admin_sync_key') ||
      localStorage.getItem('pine_admin_sync_key') ||
      '').trim();
    const syncKey = (rawSyncKey && rawSyncKey.length >= 16)
      ? rawSyncKey
      : '';

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Sync-Key': syncKey,
      'X-Admin-Key': syncKey,
      'X-Api-Key': syncKey,
    };
    if (token) headers['Authorization'] = `Bearer ${token}`;
    return headers;
  };

  const generateRandomHex = (length = 32): string => {
    if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
      throw new Error('WebCrypto API (crypto.getRandomValues) is required to generate secure Telegram keys. Failing closed.');
    }
    const bytes = new Uint8Array(Math.ceil(length / 2));
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, length);
  };

  const loadTelegramData = async () => {
    setIsLoading(true);
    setActionNotice(null);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch('/api/telegram/admin', {
        headers: getAuthHeaders(),
        signal: controller.signal,
      });
      clearTimeout(timer);
      const data: any = await res.json().catch(() => null);
      if (res.ok && data && data.success) {
        // Robust handling for both nested data.data and root level data
        const statsData = data.stats || data.data?.stats;
        const recentPostsData = statsData?.recent_posts || data.recent_posts || data.data?.recent_posts || [];
        const recentDmsData = statsData?.recent_dms || data.recent_dms || data.data?.recent_dms || [];
        const webhookData = data.webhook_info?.result || data.webhook_info || data.data?.webhook_info?.result || null;
        const configData = data.config || data.data?.config;
        const rawConfig = data.raw_config || data.data?.raw_config;

        if (statsData) {
          setStats({
            total_linked_users: statsData.total_linked_users ?? 0,
            subscriptions_by_game: statsData.subscriptions_by_game ?? [],
            total_dm_sent_7d: statsData.total_dm_sent_7d ?? 0,
            total_pending_dm: statsData.total_pending_dm ?? 0,
          });
        }
        setRecentPosts(recentPostsData);
        setRecentDms(recentDmsData);
        setWebhookInfo(webhookData);
        if (configData) {
          setConfigStatus({
            has_token: Boolean(configData.has_token),
            has_group_id: Boolean(configData.has_group_id),
            has_admin_chat_id: Boolean(configData.has_admin_chat_id),
            has_webhook_secret: Boolean(configData.has_webhook_secret),
            has_notify_key: Boolean(configData.has_notify_key),
            bot_username: configData.bot_username || null,
            group_link: configData.group_link || null,
            admin_chat_id_configured: configData.admin_chat_id_configured || '',
          });
        }

        // Fill form fields from saved raw config
        if (rawConfig) {
          setBotToken(rawConfig.bot_token || '');
          setHasExistingToken(Boolean(rawConfig.has_bot_token));
          setGroupId(rawConfig.group_id || '');
          setBotUsername(rawConfig.bot_username || '');
          setGroupLink(rawConfig.group_link || '');
          setAdminChatId(rawConfig.admin_chat_id || '');
          setWebhookSecret(rawConfig.webhook_secret || '');
          setNotifyKey(rawConfig.notify_key || '');
        }
      } else {
        const errorMsg = data?.error || data?.message || (res.status === 401 ? t('admGrowthExt.tgSessionExpired') : t('admGrowthExt.tgLoadErr'));
        setActionNotice({ type: 'error', message: errorMsg });
      }
    } catch (err: any) {
      clearTimeout(timer);
      const isAbort = err?.name === 'AbortError';
      setActionNotice({
        type: 'error',
        message: isAbort ? t('admGrowthExt.tgTimeoutErr') : (err.message || t('admGrowthExt.tgConnectErr'))
      });
    } finally {
      setIsLoading(false);
    }
  };

  const handleSendPendingDigest = async () => {
    setIsSendingDigest(true);
    setActionNotice(null);
    try {
      const res = await fetch('/api/telegram/send-pending-digest', {
        method: 'POST',
        headers: getAuthHeaders(),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setActionNotice({
          type: 'success',
          message: t('admGrowthExt.tgFlushDigestSuccess', {
            sent: data.sent || 0,
            errors: data.errors || 0,
            remaining: data.remaining || 0,
          }),
        });
        await loadTelegramData();
      } else {
        setActionNotice({
          type: 'error',
          message: data?.error || data?.message || t('admGrowthExt.tgFlushDigestFail'),
        });
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err.message || t('admGrowthExt.tgFlushNetErr') });
    } finally {
      setIsSendingDigest(false);
    }
  };

  useEffect(() => {
    loadTelegramData();
  }, []);

  const handleSaveConfig = async (autoSetWebhook = false) => {
    if (!botToken.trim() && !hasExistingToken) {
      setActionNotice({ type: 'error', message: t('admGrowthExt.tgTokenRequired') });
      return;
    }
    if (!groupId.trim()) {
      setActionNotice({ type: 'error', message: t('admGrowthExt.tgGroupIdRequired') });
      return;
    }

    setIsSavingConfig(true);
    setActionNotice(null);
    try {
      const res = await fetch('/api/telegram/admin', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'save_config',
          config: {
            bot_token: botToken,
            group_id: groupId,
            bot_username: botUsername,
            group_link: groupLink,
            admin_chat_id: adminChatId,
            webhook_secret: webhookSecret,
            notify_key: notifyKey,
          },
          auto_set_webhook: autoSetWebhook,
        }),
      });
      const data: any = await res.json();
      if (data.success) {
        const webhookFailed =
          autoSetWebhook &&
          data.webhook_result &&
          data.webhook_result.ok === false;
        if (webhookFailed) {
          setActionNotice({
            type: 'error',
            message:
              data.webhook_result.description ||
              data.webhook_result.error ||
              t('admGrowthExt.tgWebhookFail'),
          });
        } else {
          setActionNotice({
            type: 'success',
            message: autoSetWebhook
              ? t('admGrowthExt.tgSaveAndWebhookSuccess')
              : t('admGrowthExt.tgSaveSuccess'),
          });
        }
        await loadTelegramData();
      } else {
        setActionNotice({
          type: 'error',
          message: data.message || data.error || t('admGrowthExt.tgSaveFail'),
        });
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err.message || t('admGrowthExt.tgConnectErr') });
    } finally {
      setIsSavingConfig(false);
    }
  };

  const handleSendTest = async () => {
    if (!testMessage.trim()) return;
    setIsSendingTest(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/telegram/admin', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({
          action: 'send_test',
          message: testMessage.trim(),
        }),
      });
      const data: any = await res.json();
      if (data.success) {
        setTestResult({
          success: true,
          message: t('admGrowthExt.tgTestSuccess', {
            msgId: data.message_id || 'N/A',
            chatId: data.target_chat_id || '',
          }),
        });
        loadTelegramData();
      } else {
        setTestResult({
          success: false,
          message: data.message || data.error || t('admGrowthExt.tgTestFail'),
        });
      }
    } catch (err: any) {
      setTestResult({ success: false, message: err.message || t('admGrowthExt.tgNetErr') });
    } finally {
      setIsSendingTest(false);
    }
  };

  const handleUpdateWebhook = async () => {
    if (!(await appConfirm(t('admGrowthExt.tgConfirmWebhook')))) return;
    setIsUpdatingWebhook(true);
    try {
      const res = await fetch('/api/telegram/admin', {
        method: 'POST',
        headers: getAuthHeaders(),
        body: JSON.stringify({ action: 'set_webhook' }),
      });
      const data: any = await res.json();
      const webhookFailed =
        data.webhook_result && data.webhook_result.ok === false;
      if (data.success && !webhookFailed) {
        setActionNotice({
          type: 'success',
          message: t('admGrowthExt.tgWebhookSuccess'),
        });
        await loadTelegramData();
      } else {
        setActionNotice({
          type: 'error',
          message:
            data.webhook_result?.description ||
            data.message ||
            data.error ||
            t('admGrowthExt.tgWebhookFail'),
        });
      }
    } catch (err: any) {
      setActionNotice({ type: 'error', message: err.message || t('admGrowthExt.tgWebhookNetErr') });
    } finally {
      setIsUpdatingWebhook(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 rounded-2xl bg-card border border-border">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[#229ED9]/15 text-[#229ED9] flex items-center justify-center border border-[#229ED9]/30 shadow-sm shrink-0">
            <Send className="w-6 h-6" />
          </div>
          <div>
            <h2 className="text-lg font-heading font-bold text-foreground flex items-center gap-2">
              <span>{t('admGrowthExt.tgHeaderTitle')}</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-[#229ED9]/20 text-[#229ED9] border border-[#229ED9]/40">
                {t('admGrowthExt.tgHeaderBadge')}
              </span>
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t('admGrowthExt.tgHeaderSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadTelegramData}
            disabled={isLoading}
            className="px-3.5 py-2 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs flex items-center gap-1.5 transition-all cursor-pointer border border-border disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('admGrowthExt.tgRefreshBtn')}</span>
          </button>
        </div>
      </div>

      {actionNotice && (
        <div
          className={`p-4 rounded-xl border flex items-start gap-3 text-xs ${
            actionNotice.type === 'success'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
              : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
          }`}
        >
          {actionNotice.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="font-medium">{actionNotice.message}</span>
        </div>
      )}

      {/* 1. KHỐI CÀI ĐẶT THÔNG TIN KẾT NỐI (ĐIỀN TOKEN BOT & NHÓM CHAT TRỰC TIẾP TẠI ĐÂY) */}
      <div className="p-5 sm:p-6 rounded-3xl bg-card border-2 border-[#229ED9]/40 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-border/80 gap-2">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-xl bg-[#229ED9]/20 text-[#229ED9]">
              <Bot className="w-5 h-5" />
            </div>
            <div>
              <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
                <span>{t('admGrowthExt.tgConfigHeading')}</span>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-mono font-bold">
                  {t('admGrowthExt.tgDirectD1Badge')}
                </span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('admGrowthExt.tgConfigSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
          {/* 1. Bot Token */}
          <div className="space-y-1.5 md:col-span-2">
            <label className="font-bold text-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-[#229ED9]" />
                <span>{t('admGrowthExt.tgBotTokenLabel')}</span>
                <span className="text-rose-400">*</span>
              </span>
              {hasExistingToken && (
                <span className="text-[10px] text-emerald-400 font-mono font-bold">
                  {t('admGrowthExt.tgTokenSavedBadge')}
                </span>
              )}
            </label>
            <div className="relative">
              <input
                type={showBotToken ? 'text' : 'password'}
                value={botToken}
                onChange={(e) => setBotToken(e.target.value)}
                placeholder={hasExistingToken ? t('admGrowthExt.tgTokenSavedPlaceholder') : t('admGrowthExt.tgTokenPlaceholder')}
                className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
              />
              <button
                type="button"
                onClick={() => setShowBotToken(!showBotToken)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer p-1"
                title={showBotToken ? t('admGrowthExt.tgHideTokenTitle') : t('admGrowthExt.tgShowTokenTitle')}
              >
                {showBotToken ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgBotTokenHintPrefix')} <strong>@BotFather</strong>{t('admGrowthExt.tgBotTokenHintMid')} <code>/newbot</code> {t('admGrowthExt.tgBotTokenHintSuffix')}
            </p>
          </div>

          {/* 2. Group ID */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center gap-1.5">
              <Hash className="w-4 h-4 text-amber-400" />
              <span>{t('admGrowthExt.tgGroupIdLabel')}</span>
              <span className="text-rose-400">*</span>
            </label>
            <input
              type="text"
              value={groupId}
              onChange={(e) => setGroupId(e.target.value)}
              placeholder={t('admGrowthExt.tgGroupIdPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
            />
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgGroupIdHintPrefix')} <code>-100...</code>{t('admGrowthExt.tgGroupIdHintMid')} <strong>{t('admGrowthExt.tgGroupIdHintAdmin')}</strong> {t('admGrowthExt.tgGroupIdHintSuffix')}
            </p>
          </div>

          {/* 3. Bot Username */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center gap-1.5">
              <Bot className="w-4 h-4 text-primary-light" />
              <span>{t('admGrowthExt.tgBotUsernameLabel')}</span>
            </label>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground font-mono">@</span>
              <input
                type="text"
                value={botUsername.replace(/^@/, '')}
                onChange={(e) => setBotUsername(e.target.value.replace(/^@/, ''))}
                placeholder={t('admGrowthExt.tgBotUsernamePlaceholder')}
                className="w-full pl-8 pr-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
              />
            </div>
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgBotUsernameHint')}
            </p>
          </div>

          {/* 4. Group Link */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center gap-1.5">
              <Link className="w-4 h-4 text-sky-400" />
              <span>{t('admGrowthExt.tgGroupLinkLabel')}</span>
            </label>
            <input
              type="text"
              value={groupLink}
              onChange={(e) => setGroupLink(e.target.value)}
              placeholder={t('admGrowthExt.tgGroupLinkPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground text-xs focus:outline-none focus:border-[#229ED9]"
            />
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgGroupLinkHint')}
            </p>
          </div>

          {/* 5. Admin Chat ID */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center gap-1.5">
              <UserCheck className="w-4 h-4 text-emerald-400" />
              <span>{t('admGrowthExt.tgAdminChatIdLabel')}</span>
            </label>
            <input
              type="text"
              value={adminChatId}
              onChange={(e) => setAdminChatId(e.target.value)}
              placeholder={t('admGrowthExt.tgAdminChatIdPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
            />
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgAdminChatIdHintPrefix')} <strong>@userinfobot</strong> {t('admGrowthExt.tgAdminChatIdHintSuffix')}
            </p>
          </div>

          {/* 6. Webhook Secret Token */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-purple-400" />
                <span>{t('admGrowthExt.tgWebhookSecretLabel')}</span>
              </span>
              <button
                type="button"
                onClick={() => setWebhookSecret(generateRandomHex(32))}
                className="text-[10px] text-[#229ED9] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Dices className="w-3 h-3" />
                <span>{t('admGrowthExt.tgRandomGenBtn')}</span>
              </button>
            </label>
            <input
              type="text"
              value={webhookSecret}
              onChange={(e) => setWebhookSecret(e.target.value)}
              placeholder={t('admGrowthExt.tgWebhookSecretPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
            />
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgWebhookSecretHint')}
            </p>
          </div>

          {/* 7. Notify Key */}
          <div className="space-y-1.5">
            <label className="font-bold text-foreground flex items-center justify-between">
              <span className="flex items-center gap-1.5">
                <Zap className="w-4 h-4 text-amber-400" />
                <span>{t('admGrowthExt.tgNotifyKeyLabel')}</span>
              </span>
              <button
                type="button"
                onClick={() => setNotifyKey(`pine_tg_${generateRandomHex(24)}`)}
                className="text-[10px] text-[#229ED9] hover:underline flex items-center gap-1 cursor-pointer"
              >
                <Dices className="w-3 h-3" />
                <span>{t('admGrowthExt.tgRandomGenBtn')}</span>
              </button>
            </label>
            <input
              type="text"
              value={notifyKey}
              onChange={(e) => setNotifyKey(e.target.value)}
              placeholder={t('admGrowthExt.tgNotifyKeyPlaceholder')}
              className="w-full px-3.5 py-2.5 rounded-xl bg-muted/40 border border-border text-foreground font-mono text-xs focus:outline-none focus:border-[#229ED9]"
            />
            <p className="text-[11px] text-muted-foreground">
              {t('admGrowthExt.tgNotifyKeyHintPrefix')} <code>/api/telegram/notify</code>.
            </p>
          </div>
        </div>

        {/* Action Buttons for Configuration Form */}
        <div className="flex flex-col sm:flex-row items-center justify-end gap-3 pt-4 border-t border-border/80">
          <button
            type="button"
            onClick={() => handleSaveConfig(false)}
            disabled={isSavingConfig}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer border border-border disabled:opacity-50"
          >
            <Save className="w-4 h-4 text-primary-light" />
            <span>{isSavingConfig ? t('admGrowthExt.tgSavingBtn') : t('admGrowthExt.tgSaveBtn')}</span>
          </button>

          <button
            type="button"
            onClick={() => handleSaveConfig(true)}
            disabled={isSavingConfig}
            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-gradient-to-r from-[#229ED9] to-emerald-500 hover:from-[#1e8ec3] hover:to-emerald-600 text-white font-extrabold text-xs flex items-center justify-center gap-2 shadow-md transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <Zap className="w-4 h-4" />
            <span>{isSavingConfig ? t('admGrowthExt.tgProcessingBtn') : t('admGrowthExt.tgSaveActivateWebhookBtn')}</span>
          </button>
        </div>
      </div>

      {/* 6 Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 sm:gap-4">
        {/* Total Linked Users */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatLinkedTitle')}</span>
            <Users className="w-4 h-4 text-primary-light" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
            {stats.total_linked_users}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{t('admGrowthExt.tgStatLinkedSub')}</p>
        </div>

        {/* Subscribed Games */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatGamesTitle')}</span>
            <Bell className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
            {stats.subscriptions_by_game.length}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{t('admGrowthExt.tgStatGamesSub')}</p>
        </div>

        {/* DM Sent 7d */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatDm7dTitle')}</span>
            <SendHorizontal className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
            {stats.total_dm_sent_7d ?? 0}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{t('admGrowthExt.tgStatDm7dSub')}</p>
        </div>

        {/* Pending DM Queue */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatPendingDmTitle')}</span>
            <Inbox className="w-4 h-4 text-sky-400" />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-xl sm:text-2xl font-black text-foreground font-mono">
              {stats.total_pending_dm ?? 0}
            </span>
            {(stats.total_pending_dm ?? 0) > 0 && (
              <button
                type="button"
                onClick={handleSendPendingDigest}
                disabled={isSendingDigest}
                className="px-2 py-0.5 rounded-md bg-sky-500/20 text-sky-400 hover:bg-sky-500/30 font-bold text-[10px] transition-all cursor-pointer disabled:opacity-50"
                title={t('admGrowthExt.tgFlushNowTitle')}
              >
                {isSendingDigest ? t('admGrowthExt.tgSendingShort') : t('admGrowthExt.tgFlushNowBtn')}
              </button>
            )}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{t('admGrowthExt.tgStatPendingDmSub')}</p>
        </div>

        {/* Webhook Status */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatWebhookTitle')}</span>
            <Radio className="w-4 h-4 text-purple-400" />
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`w-2 h-2 rounded-full ${
                webhookInfo?.url ? 'bg-emerald-400 animate-pulse' : 'bg-amber-400'
              }`}
            />
            <span className="text-xs font-bold text-foreground truncate">
              {webhookInfo?.url ? t('admGrowthExt.tgWebhookRunning') : t('admGrowthExt.tgWebhookOff')}
            </span>
          </div>
          <p className="text-[10px] text-muted-foreground truncate" title={webhookInfo?.url || t('admGrowthExt.tgWebhookUrlNotSet')}>
            {webhookInfo?.url ? t('admGrowthExt.tgWebhookListening') : t('admGrowthExt.tgWebhookNeedsActivation')}
          </p>
        </div>

        {/* Pending Updates */}
        <div className="p-3.5 rounded-2xl bg-card border border-border space-y-1.5">
          <div className="flex items-center justify-between text-muted-foreground">
            <span className="text-[11px] font-medium">{t('admGrowthExt.tgStatQueueTitle')}</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl sm:text-2xl font-black text-foreground font-mono">
            {webhookInfo?.pending_update_count ?? 0}
          </div>
          <p className="text-[10px] text-muted-foreground truncate">{t('admGrowthExt.tgStatQueueSub')}</p>
        </div>
      </div>

      {/* Configuration & Environment Variables Audit Card */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <ShieldCheck className="w-4 h-4 text-emerald-400" />
            <h3 className="font-heading font-bold text-sm text-foreground">
              {t('admGrowthExt.tgParamsStatusHeading')}
            </h3>
          </div>
          <span className="text-[10px] text-muted-foreground">
            {t('admGrowthExt.tgParamsMergeHint')}
          </span>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2 text-xs">
          {[
            { key: 'bot_token', active: configStatus.has_token, label: 'Bot Token' },
            { key: 'group_id', active: configStatus.has_group_id, label: 'Group ID' },
            { key: 'bot_username', active: Boolean(configStatus.bot_username), label: 'Bot Username' },
            { key: 'group_link', active: Boolean(configStatus.group_link), label: 'Group Link' },
            { key: 'webhook_secret', active: configStatus.has_webhook_secret, label: 'Webhook Secret' },
            { key: 'admin_chat_id', active: configStatus.has_admin_chat_id, label: 'Admin Chat ID' },
            { key: 'notify_key', active: configStatus.has_notify_key, label: 'Notify Key' },
          ].map((item) => (
            <div
              key={item.key}
              className={`p-2.5 rounded-xl border flex flex-col justify-between gap-1.5 ${
                item.active
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-muted/40 border-border text-muted-foreground'
              }`}
            >
              <span className="text-[10px] font-mono font-bold truncate" title={item.key}>
                {item.label}
              </span>
              <div className="flex items-center gap-1">
                {item.active ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span className="text-[10px] font-bold">{t('admGrowthExt.tgParamSet')}</span>
                  </>
                ) : (
                  <>
                    <AlertTriangle className="w-3.5 h-3.5 text-amber-400" />
                    <span className="text-[10px]">{t('admGrowthExt.tgParamMissing')}</span>
                  </>
                )}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Webhook & Test Send Actions */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Send Test Action */}
        <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <MessageSquare className="w-4 h-4 text-[#229ED9]" />
              <h3 className="font-heading font-bold text-sm text-foreground">
                {t('admGrowthExt.tgTestCardHeading')}
              </h3>
            </div>
            <span className="text-[10px] px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-400 border border-amber-500/30 font-bold">
              {t('admGrowthExt.tgAdminOnlyBadge')}
            </span>
          </div>

          <p className="text-xs text-muted-foreground leading-relaxed">
            {t('admGrowthExt.tgTestCardDescPrefix')} <strong>{t('admGrowthExt.tgTestCardDescBold1')}</strong>{' '}
            {t('admGrowthExt.tgTestCardDescMid', { chatId: configStatus.admin_chat_id_configured || t('admGrowthExt.tgNotConfigured') })}{' '}
            <strong>{t('admGrowthExt.tgTestCardDescBold2')}</strong> {t('admGrowthExt.tgTestCardDescSuffix')}
          </p>

          <div className="space-y-2">
            <textarea
              value={testMessage}
              onChange={(e) => setTestMessage(e.target.value)}
              rows={3}
              placeholder={t('admGrowthExt.tgTestMsgPlaceholder')}
              className="w-full p-3 rounded-xl bg-muted/40 border border-border text-foreground text-xs focus:outline-none focus:border-[#229ED9] resize-none"
            />

            <button
              type="button"
              onClick={handleSendTest}
              disabled={isSendingTest || !testMessage.trim()}
              className="w-full py-2.5 px-4 rounded-xl bg-[#229ED9] hover:bg-[#1f8ec4] text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm disabled:opacity-50"
            >
              <Send className="w-4 h-4" />
              <span>{isSendingTest ? t('admGrowthExt.tgSendingToAdminBtn') : t('admGrowthExt.tgSendToAdminBtn')}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                testResult.success
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                  : 'bg-rose-500/10 border-rose-500/30 text-rose-400'
              }`}
            >
              {testResult.success ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span>{testResult.message}</span>
            </div>
          )}
        </div>

        {/* Webhook Management */}
        <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400" />
              <h3 className="font-heading font-bold text-sm text-foreground">
                {t('admGrowthExt.tgWebhookCardHeading')}
              </h3>
            </div>
            <span className="text-[10px] text-muted-foreground font-mono">
              /api/telegram/webhook
            </span>
          </div>

          <div className="p-3 rounded-xl bg-muted/40 border border-border space-y-2 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t('admGrowthExt.tgWebhookUrlLabel')}</span>
              <span className="font-mono text-foreground font-bold truncate max-w-[250px]">
                {webhookInfo?.url || t('admGrowthExt.tgWebhookNotActive')}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">{t('admGrowthExt.tgPendingUpdatesLabel')}</span>
              <span className="font-mono text-foreground">
                {webhookInfo?.pending_update_count ?? 0}
              </span>
            </div>
            {webhookInfo?.last_error_message && (
              <div className="pt-2 border-t border-border/60 text-rose-400">
                <span className="font-bold">{t('admGrowthExt.tgLastErrorLabel')} </span>
                <span>{webhookInfo.last_error_message}</span>
              </div>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleUpdateWebhook}
              disabled={isUpdatingWebhook}
              className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center justify-center gap-2 transition-all cursor-pointer shadow-sm disabled:opacity-50"
            >
              <Zap className="w-4 h-4" />
              <span>{isUpdatingWebhook ? t('admGrowthExt.tgConfiguringBtn') : t('admGrowthExt.tgUpdateWebhookBtn')}</span>
            </button>
            <button
              type="button"
              onClick={loadTelegramData}
              className="py-2.5 px-4 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs border border-border transition-all cursor-pointer"
            >
              {t('admGrowthExt.tgRecheckBtn')}
            </button>
          </div>
        </div>
      </div>

      {/* Top Subscribed Games Table */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <h3 className="font-heading font-bold text-sm text-foreground flex items-center justify-between">
          <span className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-400" />
            <span>{t('admGrowthExt.tgTopGamesHeading')}</span>
          </span>
          <span className="text-xs font-mono text-muted-foreground">
            {t('admGrowthExt.tgTopGamesCount', { count: stats.subscriptions_by_game.length })}
          </span>
        </h3>

        {stats.subscriptions_by_game.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs text-left">
              <thead>
                <tr className="border-b border-border/80 text-muted-foreground">
                  <th style={{ width: '15%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColRank')}</th>
                  <th style={{ width: '60%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColGameSlug')}</th>
                  <th style={{ width: '25%' }} className="py-2.5 px-3 text-right">{t('admGrowthExt.tgColSubCount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {stats.subscriptions_by_game.map((item, idx) => (
                  <tr key={item.game_slug} className="hover:bg-muted/30">
                    <td className="py-2.5 px-3 font-mono font-bold text-muted-foreground align-middle">
                      #{idx + 1}
                    </td>
                    <td className="py-2.5 px-3 font-bold text-foreground truncate align-middle" title={item.game_slug}>
                      {item.game_slug}
                    </td>
                    <td className="py-2.5 px-3 text-right font-mono font-bold text-primary-light align-middle">
                      {t('admGrowthExt.tgMembersCount', { count: item.count })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-4 text-center">
            {t('admGrowthExt.tgNoGameSubs')}
          </p>
        )}
      </div>

      {/* 20 Recent Personal DMs Log (Đợt 2) */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <h3 className="font-heading font-bold text-sm text-foreground flex items-center justify-between">
          <span className="flex items-center gap-2">
            <SendHorizontal className="w-4 h-4 text-emerald-400" />
            <span>{t('admGrowthExt.tgRecentDmHeading')}</span>
          </span>
          <span className="text-xs font-mono text-muted-foreground">{t('admGrowthExt.tgRecentDmBadge')}</span>
        </h3>

        {recentDms.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs text-left">
              <thead>
                <tr className="border-b border-border/80 text-muted-foreground">
                  <th style={{ width: '18%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColTime')}</th>
                  <th style={{ width: '16%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColMsgType')}</th>
                  <th style={{ width: '38%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColSummary')}</th>
                  <th style={{ width: '16%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColRecipient')}</th>
                  <th style={{ width: '12%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColRefKey')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {recentDms.map((dm) => (
                  <tr key={dm.id} className="hover:bg-muted/30">
                    <td className="py-2.5 px-3 text-muted-foreground font-mono truncate align-middle">
                      {dm.posted_at || dm.created_at ? new Date(dm.posted_at || dm.created_at!).toLocaleString(localeTag) : '—'}
                    </td>
                    <td className="py-2.5 px-3 align-middle">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/10 border border-emerald-500/30 text-emerald-400">
                        {dm.kind === 'personal_dm_digest' ? t('admGrowthExt.tgDmDigestBadge') : t('admGrowthExt.tgDmNewCodeBadge')}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-foreground truncate align-middle" title={dm.content_snippet || dm.title}>
                      {dm.content_snippet || dm.title || t('admGrowthExt.tgDmFallbackTitle', { id: dm.id })}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-muted-foreground truncate align-middle">
                      {dm.target || t('admGrowthExt.tgUserFallback')}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[10px] text-muted-foreground truncate align-middle" title={dm.ref_key}>
                      {dm.ref_key || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-6 text-center">
            {t('admGrowthExt.tgNoRecentDms')}
          </p>
        )}
      </div>

      {/* 20 Recent Posts Log (Group) */}
      <div className="p-5 rounded-2xl bg-card border border-border space-y-4">
        <h3 className="font-heading font-bold text-sm text-foreground flex items-center justify-between">
          <span className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary-light" />
            <span>{t('admGrowthExt.tgRecentPostsHeading')}</span>
          </span>
          <span className="text-xs font-mono text-muted-foreground">{t('admGrowthExt.tgAntiDupBadge')}</span>
        </h3>

        {recentPosts.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full table-fixed text-xs text-left">
              <thead>
                <tr className="border-b border-border/80 text-muted-foreground">
                  <th style={{ width: '18%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColTime')}</th>
                  <th style={{ width: '16%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColPostType')}</th>
                  <th style={{ width: '38%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColPostContent')}</th>
                  <th style={{ width: '16%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColDestination')}</th>
                  <th style={{ width: '12%' }} className="py-2.5 px-3">{t('admGrowthExt.tgColRefKey')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/40">
                {recentPosts.map((post) => (
                  <tr key={post.id} className="hover:bg-muted/30">
                    <td className="py-2.5 px-3 text-muted-foreground font-mono truncate align-middle">
                      {post.posted_at || post.created_at ? new Date(post.posted_at || post.created_at!).toLocaleString(localeTag) : '—'}
                    </td>
                    <td className="py-2.5 px-3 align-middle">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted border border-border text-foreground">
                        {post.kind || post.type || 'post'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 font-semibold text-foreground truncate align-middle" title={post.content_snippet || post.title}>
                      {post.content_snippet || post.title || t('admGrowthExt.tgPostFallbackTitle', { id: post.message_id || post.id })}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[11px] text-muted-foreground truncate align-middle">
                      {post.target || post.chat_id || t('admGrowthExt.tgGroupFallback')}
                    </td>
                    <td className="py-2.5 px-3 font-mono text-[10px] text-muted-foreground truncate align-middle" title={post.ref_key}>
                      {post.ref_key || '—'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground py-6 text-center">
            {t('admGrowthExt.tgNoRecentPosts')}
          </p>
        )}
      </div>
    </div>
  );
};
