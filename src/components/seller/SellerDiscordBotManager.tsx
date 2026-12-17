import React, { useState, useEffect, useCallback } from 'react';
import {
  MessageSquare,
  ShieldCheck,
  ShieldAlert,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
  Trash2,
  Zap,
  Bell,
  Lock,
  Sparkles,
  Server,
  KeyRound,
  Link2,
  EyeOff,
  Save,
} from 'lucide-react';
import { useLanguage, ensureDomainLocalePacks } from '../../context/LanguageContext';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';

interface SellerDiscordBotManagerProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

interface DiscordGuildLinkView {
  id: string;
  guild_id: string;
  guild_name: string;
  channel_id: string | null;
  panel_message_id: string | null;
  linked_at: string;
}

interface DiscordProductRow {
  id: string;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  in_stock_codes: number;
  channel_mode: 'BOT_CHAT_DIRECT' | 'STORE_LINK_REDIRECT';
  channel_reason: string;
}

type DiscordMode = 'PLATFORM_SHARED' | 'BYO_BOT' | 'BOTH';
type DiscordLang = 'vi' | 'en' | 'zh' | 'th' | 'lo' | 'ru';

export const SellerDiscordBotManager: React.FC<SellerDiscordBotManagerProps> = ({
  getHeaders,
  onShowToast,
}) => {
  const { t, language, formatCurrency } = useLanguage();

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [generatingCode, setGeneratingCode] = useState<boolean>(false);
  const [unlinkingGuildId, setUnlinkingGuildId] = useState<string | null>(null);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [testingWebhook, setTestingWebhook] = useState<boolean>(false);
  const [disconnecting, setDisconnecting] = useState<boolean>(false);
  const [showDisconnectModal, setShowDisconnectModal] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [canEdit, setCanEdit] = useState<boolean>(false);
  const [sellerIsPro, setSellerIsPro] = useState<boolean>(false);
  const [policy, setPolicy] = useState<{
    global_enabled: boolean;
    require_approval: boolean;
    byo_require_pro: boolean;
  }>({ global_enabled: true, require_approval: true, byo_require_pro: false });
  const [activeGateways, setActiveGateways] = useState<string[]>([]);
  const [bot, setBot] = useState<any>(null);
  const [products, setProducts] = useState<DiscordProductRow[]>([]);
  const [generatedLink, setGeneratedLink] = useState<{
    code: string;
    command: string;
    expires_at: string;
  } | null>(null);

  // Form fields
  const [mode, setMode] = useState<DiscordMode>('PLATFORM_SHARED');
  const [appIdInput, setAppIdInput] = useState<string>('');
  const [publicKeyInput, setPublicKeyInput] = useState<string>('');
  const [botTokenInput, setBotTokenInput] = useState<string>('');
  const [isEnabled, setIsEnabled] = useState<boolean>(true);
  const [defaultLang, setDefaultLang] = useState<DiscordLang>('vi');
  const [supportContact, setSupportContact] = useState<string>('');
  const [welcomeVi, setWelcomeVi] = useState<string>('');
  const [welcomeEn, setWelcomeEn] = useState<string>('');
  const [webhookUrlInput, setWebhookUrlInput] = useState<string>('');
  const [notifyNewOrder, setNotifyNewOrder] = useState<boolean>(true);
  const [notifyLowStock, setNotifyLowStock] = useState<boolean>(true);
  const [notifyNewDispute, setNotifyNewDispute] = useState<boolean>(true);

  const [feedbackBanner, setFeedbackBanner] = useState<{
    type: 'success' | 'error' | 'info';
    message: string;
  } | null>(null);

  useEffect(() => {
    ensureDomainLocalePacks(['seller'], language).catch(() => {});
  }, [language]);

  const notify = useCallback(
    (title: string, msg: string, type: 'success' | 'error' | 'info') => {
      setFeedbackBanner({ type, message: `${title}: ${msg}` });
      onShowToast?.(title, msg, type);
    },
    [onShowToast]
  );

  const copyText = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/discord-bot', {
        headers: getHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        setCanEdit(Boolean(data.can_edit));
        setSellerIsPro(Boolean(data.seller_is_pro));
        if (data.policy) setPolicy(data.policy);
        setActiveGateways(Array.isArray(data.active_gateways) ? data.active_gateways : []);
        const b = data.bot || null;
        setBot(b);
        setProducts(Array.isArray(data.products) ? data.products : []);
        if (b) {
          setMode((b.mode || 'PLATFORM_SHARED') as DiscordMode);
          setAppIdInput(b.application_id || '');
          setIsEnabled(b.is_enabled !== false);
          setDefaultLang((b.default_lang || 'vi') as DiscordLang);
          setSupportContact(b.support_contact || '');
          setWelcomeVi(b.welcome_message_vi || '');
          setWelcomeEn(b.welcome_message_en || '');
          setNotifyNewOrder(b.notify_new_order !== false);
          setNotifyLowStock(b.notify_low_stock !== false);
          setNotifyNewDispute(b.notify_new_dispute !== false);
        }
      } else {
        notify(t('sellerDiscordBot.loadErrorTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.loadErrorTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [getHeaders, notify, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleGenerateCode = async () => {
    if (!canEdit) return;
    setGeneratingCode(true);
    try {
      const res = await fetch('/api/seller/discord-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'generate_link_token' }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success && data.command) {
        setGeneratedLink({ code: data.code, command: data.command, expires_at: data.expires_at });
        notify(t('sellerDiscordBot.codeOkTitle'), t('sellerDiscordBot.codeOkDesc'), 'success');
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setGeneratingCode(false);
    }
  };

  const handleUnlinkGuild = async (guildId: string) => {
    if (!canEdit) return;
    setUnlinkingGuildId(guildId);
    try {
      const res = await fetch('/api/seller/discord-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'unlink_guild', guild_id: guildId }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        notify(t('sellerDiscordBot.unlinkOkTitle'), t('sellerDiscordBot.unlinkOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setUnlinkingGuildId(null);
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        mode,
        is_enabled: isEnabled,
        default_lang: defaultLang,
        support_contact: supportContact,
        welcome_message_vi: welcomeVi,
        welcome_message_en: welcomeEn,
        notify_new_order: notifyNewOrder,
        notify_low_stock: notifyLowStock,
        notify_new_dispute: notifyNewDispute,
      };
      if (appIdInput.trim()) payload.application_id = appIdInput.trim();
      if (publicKeyInput.trim()) payload.public_key = publicKeyInput.trim();
      if (botTokenInput.trim()) payload.bot_token = botTokenInput.trim();
      if (webhookUrlInput.trim()) payload.owner_webhook_url = webhookUrlInput.trim();

      const res = await fetch('/api/seller/discord-bot', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        setPublicKeyInput('');
        setBotTokenInput('');
        setWebhookUrlInput('');
        notify(t('sellerDiscordBot.saveOkTitle'), t('sellerDiscordBot.saveOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSyncCommands = async () => {
    if (!canEdit) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/seller/discord-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'sync_commands' }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (data.success) {
        notify(t('sellerDiscordBot.syncOkTitle'), t('sellerDiscordBot.syncOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleTestWebhook = async () => {
    if (!canEdit) return;
    setTestingWebhook(true);
    try {
      const res = await fetch('/api/seller/discord-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'test_owner_webhook' }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        notify(t('sellerDiscordBot.webhookOkTitle'), t('sellerDiscordBot.webhookOkDesc'), 'success');
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setTestingWebhook(false);
    }
  };

  const handleDisconnectByo = async () => {
    if (!canEdit) return;
    setDisconnecting(true);
    try {
      const res = await fetch('/api/seller/discord-bot', {
        method: 'DELETE',
        headers: getHeaders(),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        setShowDisconnectModal(false);
        setAppIdInput('');
        setPublicKeyInput('');
        setBotTokenInput('');
        notify(t('sellerDiscordBot.disconnectOkTitle'), t('sellerDiscordBot.disconnectOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerDiscordBot.saveErrTitle'), data.error || t('sellerDiscordBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerDiscordBot.saveErrTitle'), t('sellerDiscordBot.connectionError'), 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const getChannelReasonLabel = (reason: string): string => {
    const map: Record<string, string> = {
      AUTO_VAULT_READY: 'sellerDiscordBot.reasonAutoVault',
      EXTERNAL_LINK: 'sellerDiscordBot.reasonExternalLink',
      AFFILIATE_PRODUCT: 'sellerDiscordBot.reasonAffiliate',
      PHYSICAL_PRODUCT: 'sellerDiscordBot.reasonPhysical',
      HAS_VARIANTS: 'sellerDiscordBot.reasonVariants',
      REQUIRES_BUYER_NOTE: 'sellerDiscordBot.reasonBuyerNote',
      NO_DIRECT_GATEWAY: 'sellerDiscordBot.reasonNoGateway',
    };
    return t(map[reason] || 'sellerDiscordBot.reasonOther');
  };

  const renderStatusBadge = () => {
    if (!policy.global_enabled) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <ShieldAlert className="w-3.5 h-3.5" /> {t('sellerDiscordBot.statusGlobalOff')}
        </span>
      );
    }
    if (bot?.admin_locked) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <Lock className="w-3.5 h-3.5" /> {t('sellerDiscordBot.statusAdminLocked')}
        </span>
      );
    }
    if (bot?.byo_configured && bot?.approval_status === 'PENDING_APPROVAL') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5" /> {t('sellerDiscordBot.statusPendingApproval')}
        </span>
      );
    }
    if (bot?.byo_configured && bot?.approval_status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <ShieldAlert className="w-3.5 h-3.5" /> {t('sellerDiscordBot.statusRejected')}
        </span>
      );
    }
    if (bot?.byo_configured && !bot?.is_enabled) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <EyeOff className="w-3.5 h-3.5" /> {t('sellerDiscordBot.statusPaused')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" />{' '}
        {bot?.byo_configured ? t('sellerDiscordBot.statusActive') : t('sellerDiscordBot.statusReadyMode1')}
      </span>
    );
  };

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
        <RefreshCw className="w-4 h-4 animate-spin" />
        <span>{t('sellerDiscordBot.loading')}</span>
      </div>
    );
  }

  const guildLinks: DiscordGuildLinkView[] = Array.isArray(bot?.guild_links) ? bot.guild_links : [];
  const directCount = products.filter((p) => p.channel_mode === 'BOT_CHAT_DIRECT').length;
  const platStatus = bot?.platform_bot || { configured: false, invite_url: null };
  const byoLockedByPro = policy.byo_require_pro && !sellerIsPro;

  return (
    <div className="space-y-4 w-full min-w-0">
      {/* Header Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <MessageSquare className="w-5 h-5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{t('sellerDiscordBot.title')}</span>
              </h2>
              {renderStatusBadge()}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                <Sparkles className="w-3 h-3" /> {t('sellerDiscordBot.zeroVpsBadge')}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('sellerDiscordBot.subtitle')}</p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 shrink-0 self-start sm:self-auto"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t('sellerDiscordBot.refreshBtn')}</span>
          </button>
        </div>

        {/* Active Direct Gateways Strip */}
        {activeGateways.length > 0 ? (
          <div className="flex flex-wrap items-center gap-2 pt-1 text-xs">
            <span className="font-semibold text-slate-600 dark:text-slate-400">
              {t('sellerDiscordBot.activeGatewaysLabel')}
            </span>
            {activeGateways.map((gw) => (
              <span
                key={gw}
                className="px-2 py-0.5 rounded-lg font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:border-emerald-500/30"
              >
                {gw}
              </span>
            ))}
          </div>
        ) : (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('sellerDiscordBot.noActiveGatewaysWarn')}</span>
          </div>
        )}

        {!canEdit && (
          <div className="p-3 rounded-xl bg-slate-100 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 flex items-start gap-2">
            <Lock className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('sellerDiscordBot.readOnlyNotice')}</span>
          </div>
        )}

        {feedbackBanner && (
          <div
            role="status"
            className={`p-3 rounded-xl text-xs font-semibold border ${
              feedbackBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-300'
                : feedbackBanner.type === 'error'
                ? 'bg-rose-50 border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300'
                : 'bg-sky-50 border-sky-200 text-sky-800 dark:bg-sky-500/10 dark:border-sky-500/30 dark:text-sky-300'
            }`}
          >
            {feedbackBanner.message}
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('sellerDiscordBot.kpiLinkedGuilds')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{guildLinks.length}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('sellerDiscordBot.kpiDirectProducts')}
          </div>
          <div className="text-xl font-extrabold text-emerald-600 dark:text-emerald-400 mt-1">
            {directCount} / {products.length}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('sellerDiscordBot.kpiBotOrders')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">
            {Number(bot?.total_bot_orders || 0)}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
            {t('sellerDiscordBot.kpiBotRevenue')}
          </div>
          <div className="text-xl font-extrabold text-indigo-600 dark:text-indigo-400 mt-1 truncate">
            {formatCurrency(Number(bot?.total_bot_revenue_vnd || 0))}
          </div>
        </div>
      </div>

      {/* Mode 1: Platform Shared Bot + /link-shop */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Server className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <span>{t('sellerDiscordBot.mode1Title')}</span>
              </h3>
              <span
                className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${
                  platStatus.configured
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                }`}
              >
                {platStatus.configured
                  ? t('sellerDiscordBot.mode1ConfiguredBadge')
                  : t('sellerDiscordBot.mode1PendingConfigBadge')}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('sellerDiscordBot.mode1Desc')}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {platStatus.configured && platStatus.invite_url && (
              <a
                href={platStatus.invite_url}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span>{t('sellerDiscordBot.invitePlatformBtn')}</span>
              </a>
            )}
            <button
              type="button"
              disabled={!canEdit || generatingCode || !policy.global_enabled}
              onClick={handleGenerateCode}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white"
            >
              <Link2 className="w-3.5 h-3.5" />
              <span>
                {generatingCode ? t('sellerDiscordBot.generatingCode') : t('sellerDiscordBot.generateCodeBtn')}
              </span>
            </button>
          </div>
        </div>

        {!platStatus.configured && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400">
            {t('sellerDiscordBot.mode1PendingConfigHint')}
          </div>
        )}

        {generatedLink && (
          <div className="p-3.5 rounded-xl bg-indigo-50 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
            <div className="text-xs font-bold text-indigo-900 dark:text-indigo-200">
              {t('sellerDiscordBot.linkCodeReadyLabel')}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <code className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/40 text-xs font-mono font-bold text-indigo-700 dark:text-indigo-300 select-all">
                {generatedLink.command}
              </code>
              <button
                type="button"
                onClick={() => copyText('link_cmd', generatedLink.command)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-bold bg-indigo-600 hover:bg-indigo-700 text-white"
              >
                {copiedKey === 'link_cmd' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>
                  {copiedKey === 'link_cmd' ? t('sellerDiscordBot.copiedBtn') : t('sellerDiscordBot.copyBtn')}
                </span>
              </button>
            </div>
            <div className="text-[11px] text-indigo-700 dark:text-indigo-300">
              {t('sellerDiscordBot.linkCodeExpiresPrefix')}: {new Date(generatedLink.expires_at).toLocaleTimeString()}
            </div>
          </div>
        )}

        <p className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerDiscordBot.postPanelTip')}</p>

        {/* Linked Guilds Table */}
        <div className="space-y-2">
          <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-600 dark:text-slate-400">
            {t('sellerDiscordBot.linkedGuildsTitle')}
          </h4>
          {guildLinks.length === 0 ? (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
              {t('sellerDiscordBot.linkedGuildsEmpty')}
            </div>
          ) : (
            <div
              tabIndex={0}
              role="region"
              aria-label={t('sellerDiscordBot.linkedGuildsTitle')}
              className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"
            >
              <table className="table-fixed w-full text-xs">
                <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                  <tr>
                    <th scope="col" className="w-[34%] px-3 py-2 text-left font-bold">
                      {t('sellerDiscordBot.colGuildName')}
                    </th>
                    <th scope="col" className="w-[26%] px-3 py-2 text-left font-bold">
                      {t('sellerDiscordBot.colGuildId')}
                    </th>
                    <th scope="col" className="w-[24%] px-3 py-2 text-left font-bold">
                      {t('sellerDiscordBot.colLinkedAt')}
                    </th>
                    <th scope="col" className="w-[16%] px-3 py-2 text-right font-bold">
                      {t('sellerDiscordBot.colActions')}
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                  {guildLinks.map((g) => (
                    <tr key={g.guild_id}>
                      <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white truncate" title={g.guild_name}>
                        {g.guild_name}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-slate-600 dark:text-slate-400 truncate" title={g.guild_id}>
                        {g.guild_id}
                      </td>
                      <td className="px-3 py-2.5 text-slate-600 dark:text-slate-400 truncate">
                        {g.linked_at ? new Date(g.linked_at).toLocaleDateString() : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <button
                          type="button"
                          disabled={!canEdit || unlinkingGuildId === g.guild_id}
                          onClick={() => handleUnlinkGuild(g.guild_id)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-300 disabled:opacity-50"
                        >
                          <Trash2 className="w-3 h-3" />
                          <span>
                            {unlinkingGuildId === g.guild_id
                              ? t('sellerDiscordBot.unlinking')
                              : t('sellerDiscordBot.unlinkBtn')}
                          </span>
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {/* Mode 2 BYO Bot + Owner Webhook Form */}
      <form onSubmit={handleSave} className="space-y-4">
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t('sellerDiscordBot.mode2Title')}</span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-1">{t('sellerDiscordBot.mode2Desc')}</p>
            </div>
            {bot?.byo_configured && canEdit && (
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={syncing || !policy.global_enabled}
                  onClick={handleSyncCommands}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  <span>{syncing ? t('sellerDiscordBot.syncing') : t('sellerDiscordBot.syncCommandsBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setShowDisconnectModal(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 dark:text-rose-300"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('sellerDiscordBot.disconnectByoBtn')}</span>
                </button>
              </div>
            )}
          </div>

          {byoLockedByPro && (
            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-300 flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{t('sellerDiscordBot.proRequiredNotice')}</span>
            </div>
          )}

          {bot?.interactions_endpoint_url && (
            <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
              <div className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('sellerDiscordBot.endpointUrlLabel')}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <code className="text-xs font-mono text-sky-700 dark:text-sky-300 break-all">
                  {bot.interactions_endpoint_url}
                </code>
                <button
                  type="button"
                  onClick={() => copyText('byo_ep', bot.interactions_endpoint_url)}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
                >
                  {copiedKey === 'byo_ep' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>
                    {copiedKey === 'byo_ep' ? t('sellerDiscordBot.copiedBtn') : t('sellerDiscordBot.copyBtn')}
                  </span>
                </button>
              </div>
              <p className="text-[11px] text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{t('sellerDiscordBot.pingWhilePendingNote')}</span>
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('sellerDiscordBot.modeSelectLabel')}
              </label>
              <select
                value={mode}
                disabled={!canEdit}
                onChange={(e) => setMode(e.target.value as DiscordMode)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                <option value="PLATFORM_SHARED">{t('sellerDiscordBot.modePlatformOnly')}</option>
                <option value="BYO_BOT" disabled={byoLockedByPro}>
                  {t('sellerDiscordBot.modeByoOnly')}
                </option>
                <option value="BOTH" disabled={byoLockedByPro}>
                  {t('sellerDiscordBot.modeBoth')}
                </option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('sellerDiscordBot.defaultLangLabel')}
              </label>
              <select
                value={defaultLang}
                disabled={!canEdit}
                onChange={(e) => setDefaultLang(e.target.value as DiscordLang)}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              >
                <option value="vi">{'Ti\u1ebfng Vi\u1ec7t (vi)'}</option>
                <option value="en">English (en)</option>
                <option value="zh">中文 (zh)</option>
                <option value="th">ไทย · Thai (th)</option>
                <option value="lo">ລາວ · Lao (lo)</option>
                <option value="ru">Русский (ru)</option>
              </select>
            </div>

            {(mode === 'BYO_BOT' || mode === 'BOTH') && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('sellerDiscordBot.appIdLabel')}
                  </label>
                  <input
                    type="text"
                    value={appIdInput}
                    disabled={!canEdit || byoLockedByPro}
                    onChange={(e) => setAppIdInput(e.target.value)}
                    placeholder={t('sellerDiscordBot.appIdPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('sellerDiscordBot.publicKeyLabel')}
                  </label>
                  <input
                    type="text"
                    value={publicKeyInput}
                    disabled={!canEdit || byoLockedByPro}
                    onChange={(e) => setPublicKeyInput(e.target.value)}
                    placeholder={t('sellerDiscordBot.publicKeyPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                  {bot?.public_key_prefix && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {t('sellerDiscordBot.publicKeySavedPrefix')} <code>{bot.public_key_prefix}</code>
                    </div>
                  )}
                </div>

                <div className="md:col-span-2">
                  <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                    {t('sellerDiscordBot.botTokenLabel')}
                  </label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={botTokenInput}
                    disabled={!canEdit || byoLockedByPro}
                    onChange={(e) => setBotTokenInput(e.target.value)}
                    placeholder={t('sellerDiscordBot.botTokenPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                  />
                  {bot?.bot_token_prefix && (
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      {t('sellerDiscordBot.botTokenSavedPrefix')} <code>{bot.bot_token_prefix}</code>
                      {bot.commands_synced_at && (
                        <span className="ml-3">
                          {t('sellerDiscordBot.commandsSyncedAt')}{' '}
                          {new Date(bot.commands_synced_at).toLocaleString()}
                        </span>
                      )}
                    </div>
                  )}
                </div>

                <label className="md:col-span-2 flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {t('sellerDiscordBot.enableByoToggle')}
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    {...({ switch: '' } as any)}
                    disabled={!canEdit || byoLockedByPro}
                    checked={isEnabled}
                    onChange={(e) => setIsEnabled(e.target.checked)}
                    className="w-5 h-5 accent-indigo-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 shrink-0"
                  />
                </label>
              </>
            )}

            <div className="md:col-span-2">
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('sellerDiscordBot.supportContactLabel')}
              </label>
              <input
                type="text"
                value={supportContact}
                disabled={!canEdit}
                onChange={(e) => setSupportContact(e.target.value)}
                placeholder={t('sellerDiscordBot.supportContactPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('sellerDiscordBot.welcomeViLabel')}
              </label>
              <input
                type="text"
                value={welcomeVi}
                disabled={!canEdit}
                onChange={(e) => setWelcomeVi(e.target.value)}
                placeholder={t('sellerDiscordBot.welcomePlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
                {t('sellerDiscordBot.welcomeEnLabel')}
              </label>
              <input
                type="text"
                value={welcomeEn}
                disabled={!canEdit}
                onChange={(e) => setWelcomeEn(e.target.value)}
                placeholder={t('sellerDiscordBot.welcomePlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
              />
            </div>
          </div>
        </div>

        {/* Owner Alerts Webhook Card */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            <div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                <span>{t('sellerDiscordBot.webhookTitle')}</span>
              </h3>
              <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t('sellerDiscordBot.webhookDesc')}</p>
            </div>
            {bot?.has_owner_webhook && canEdit && (
              <button
                type="button"
                disabled={testingWebhook}
                onClick={handleTestWebhook}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 disabled:opacity-50 text-white shrink-0 self-start sm:self-auto"
              >
                <Zap className="w-3.5 h-3.5" />
                <span>
                  {testingWebhook ? t('sellerDiscordBot.testingWebhook') : t('sellerDiscordBot.testWebhookBtn')}
                </span>
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1">
              {t('sellerDiscordBot.webhookUrlLabel')}
            </label>
            <input
              type="url"
              value={webhookUrlInput}
              disabled={!canEdit}
              onChange={(e) => setWebhookUrlInput(e.target.value)}
              placeholder={t('sellerDiscordBot.webhookUrlPlaceholder')}
              className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-white dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
            />
            {bot?.owner_webhook_prefix && (
              <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {t('sellerDiscordBot.webhookSavedPrefix')} <code>{bot.owner_webhook_prefix}</code>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
            <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t('sellerDiscordBot.notifyNewOrder')}
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as any)}
                disabled={!canEdit}
                checked={notifyNewOrder}
                onChange={(e) => setNotifyNewOrder(e.target.checked)}
                className="w-5 h-5 accent-emerald-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t('sellerDiscordBot.notifyLowStock')}
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as any)}
                disabled={!canEdit}
                checked={notifyLowStock}
                onChange={(e) => setNotifyLowStock(e.target.checked)}
                className="w-5 h-5 accent-amber-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600 shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                {t('sellerDiscordBot.notifyNewDispute')}
              </span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as any)}
                disabled={!canEdit}
                checked={notifyNewDispute}
                onChange={(e) => setNotifyNewDispute(e.target.checked)}
                className="w-5 h-5 accent-rose-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600 shrink-0"
              />
            </label>
          </div>

          {canEdit && (
            <div className="flex justify-end pt-1">
              <button
                type="submit"
                disabled={saving || !policy.global_enabled}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl text-xs font-extrabold bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white shadow-sm"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? t('sellerDiscordBot.saving') : t('sellerDiscordBot.saveConfigBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </form>

      {/* Product Discord Channel Table */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
        <div>
          <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
            {t('sellerDiscordBot.productsTitle')}
          </h3>
          <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{t('sellerDiscordBot.productsDesc')}</p>
        </div>

        {products.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400">
            {t('sellerDiscordBot.productsEmpty')}
          </div>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-label={t('sellerDiscordBot.productsTitle')}
            className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800"
          >
            <table className="table-fixed w-full text-xs">
              <thead className="sticky top-0 bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300">
                <tr>
                  <th scope="col" className="w-[42%] px-3 py-2 text-left font-bold">
                    {t('sellerDiscordBot.colProduct')}
                  </th>
                  <th scope="col" className="w-[18%] px-3 py-2 text-right font-bold">
                    {t('sellerDiscordBot.colPrice')}
                  </th>
                  <th scope="col" className="w-[12%] px-3 py-2 text-right font-bold">
                    {t('sellerDiscordBot.colStock')}
                  </th>
                  <th scope="col" className="w-[28%] px-3 py-2 text-left font-bold">
                    {t('sellerDiscordBot.colChannel')}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 bg-white dark:bg-slate-900">
                {products.map((p) => (
                  <tr key={p.id}>
                    <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white truncate" title={p.name}>
                      {p.name}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-800 dark:text-slate-200 truncate">
                      {formatCurrency(p.price_core)}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-700 dark:text-slate-300">
                      {p.in_stock_codes}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-bold ${
                          p.channel_mode === 'BOT_CHAT_DIRECT'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                        }`}
                        title={getChannelReasonLabel(p.channel_reason)}
                      >
                        {p.channel_mode === 'BOT_CHAT_DIRECT'
                          ? t('sellerDiscordBot.channelDirect')
                          : t('sellerDiscordBot.channelWebLink')}
                      </span>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                        {getChannelReasonLabel(p.channel_reason)}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Native <dialog> Confirmation Modal for BYO Disconnect */}
      <AccessibleModalShell
        isOpen={showDisconnectModal}
        onClose={() => !disconnecting && setShowDisconnectModal(false)}
        disableDismiss={disconnecting}
        labelledBy="disconnect-discord-byo-title"
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4 text-slate-900 dark:text-white"
      >
        <h2 id="disconnect-discord-byo-title" className="text-base font-extrabold flex items-center gap-2">
          <AlertTriangle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0" />
          <span>{t('sellerDiscordBot.disconnectModalTitle')}</span>
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">{t('sellerDiscordBot.disconnectModalDesc')}</p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            autoFocus
            disabled={disconnecting}
            onClick={() => setShowDisconnectModal(false)}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
          >
            {t('sellerDiscordBot.cancelBtn')}
          </button>
          <button
            type="button"
            disabled={disconnecting}
            onClick={handleDisconnectByo}
            className="px-3.5 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 disabled:opacity-50 text-white"
          >
            {t('sellerDiscordBot.confirmDisconnectBtn')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default SellerDiscordBotManager;
