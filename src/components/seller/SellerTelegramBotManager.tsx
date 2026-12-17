import React, { useState, useEffect, useCallback, useMemo, Suspense } from 'react';
import {
  Send,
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
  ShoppingBag,
  EyeOff,
  Bell,
  Users,
  ShoppingCart,
  Lock,
  Sparkles,
  Search,
  Radar,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
import { lazyWithRetry } from '../../utils/lazyWithRetry';

const LazySellerDiscordBotManager = lazyWithRetry(() => import('./SellerDiscordBotManager'));
const LazySellerSourcingBotPanel = lazyWithRetry(() => import('./SellerSourcingBotPanel'));

type SellerBotChannelTab = 'telegram' | 'discord' | 'sourcing';

function readInitialSellerBotChannel(): SellerBotChannelTab {
  if (typeof window === 'undefined') return 'telegram';
  const h = String(window.location.hash || '').toLowerCase();
  if (h.includes('sourcing-bot') || h.includes('sourcing_bot')) return 'sourcing';
  if (h.includes('discord-bot') || h.includes('discord_bot')) return 'discord';
  return 'telegram';
}

interface SellerTelegramBotManagerProps {
  getHeaders: () => Record<string, string>;
  onRefreshSeller?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type ChannelFilter = 'all' | 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN';
type SellerBotLang = 'vi' | 'en' | 'zh' | 'th' | 'lo' | 'ru';
type SellerBotCheckoutMode = 'HYBRID_CHAT_FIRST' | 'CHAT_ONLY' | 'MINI_APP_ONLY';

function normalizeUiBotLang(raw: unknown): SellerBotLang {
  const s = String(raw || '').trim().toLowerCase().split(/[-_]/)[0];
  if (s === 'vi' || s === 'en' || s === 'zh' || s === 'th' || s === 'lo' || s === 'ru') return s;
  return 'en';
}

function normalizeUiCheckoutMode(raw: unknown): SellerBotCheckoutMode {
  const u = String(raw || '').trim().toUpperCase();
  if (u === 'CHAT_ONLY') return 'CHAT_ONLY';
  if (u === 'MINI_APP_ONLY') return 'MINI_APP_ONLY';
  return 'HYBRID_CHAT_FIRST';
}

interface BotProductRow {
  id: string;
  name: string;
  price_core: number;
  product_type: string;
  fulfillment_mode: string;
  billing_mode: string;
  real_stock: number;
  bot_visible: boolean;
  is_affiliate?: boolean;
  channel_mode: 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN';
  channel_reason: string;
  in_chat_eligible?: boolean;
  effective_channel_mode?: 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN';
  in_chat_reason?: string;
}

function computeProductChannelForMode(
  p: BotProductRow,
  checkoutMode: SellerBotCheckoutMode
): { mode: 'BOT_CHAT_DIRECT' | 'MINI_APP_REDIRECT' | 'HIDDEN'; reason: string } {
  if (!p.bot_visible || p.channel_mode === 'HIDDEN') {
    return { mode: 'HIDDEN', reason: 'HIDDEN_BY_SELLER' };
  }
  if (p.is_affiliate || p.channel_reason === 'AFFILIATE_PRODUCT') {
    return { mode: 'MINI_APP_REDIRECT', reason: 'AFFILIATE_PRODUCT' };
  }
  if (String(p.fulfillment_mode || '').toUpperCase() === 'EXTERNAL_LINK') {
    return { mode: 'MINI_APP_REDIRECT', reason: 'EXTERNAL_LINK_PRODUCT' };
  }
  if (String(p.billing_mode || 'ONE_TIME').toUpperCase() !== 'ONE_TIME') {
    return { mode: 'MINI_APP_REDIRECT', reason: 'SUBSCRIPTION_BILLING' };
  }
  if (checkoutMode === 'MINI_APP_ONLY') {
    return { mode: 'MINI_APP_REDIRECT', reason: 'BOT_MINI_APP_ONLY_MODE' };
  }
  return { mode: 'BOT_CHAT_DIRECT', reason: 'IN_CHAT_WIZARD_READY' };
}

export const SellerTelegramBotManager: React.FC<SellerTelegramBotManagerProps> = ({
  getHeaders,
  onRefreshSeller,
  onShowToast,
}) => {
  const { t, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [botChannel, setBotChannel] = useState<SellerBotChannelTab>(readInitialSellerBotChannel);

  useEffect(() => {
    const syncHash = () => {
      const h = String(window.location.hash || '').toLowerCase();
      if (h.includes('sourcing-bot') || h.includes('sourcing_bot')) {
        setBotChannel('sourcing');
      } else if (h.includes('discord-bot') || h.includes('discord_bot')) {
        setBotChannel('discord');
      } else if (h.includes('telegram-bot') || h.includes('telegram_bot')) {
        setBotChannel('telegram');
      }
    };
    window.addEventListener('hashchange', syncHash);
    return () => window.removeEventListener('hashchange', syncHash);
  }, []);

  const switchBotChannel = (next: SellerBotChannelTab) => {
    setBotChannel(next);
    if (typeof window !== 'undefined') {
      const targetHash =
        next === 'discord' ? '#/discord-bot' : next === 'sourcing' ? '#/sourcing-bot' : '#/telegram-bot';
      if (window.location.hash !== targetHash) {
        window.history.replaceState(null, '', targetHash);
      }
    }
  };

  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [syncing, setSyncing] = useState<boolean>(false);
  const [testingNotify, setTestingNotify] = useState<boolean>(false);
  const [disconnecting, setDisconnecting] = useState<boolean>(false);
  const [showDisconnectModal, setShowDisconnectModal] = useState<boolean>(false);
  const [togglingProductId, setTogglingProductId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [canEdit, setCanEdit] = useState<boolean>(false);
  const [policy, setPolicy] = useState<{ global_enabled: boolean; require_approval: boolean }>({
    global_enabled: true,
    require_approval: true,
  });
  const [paymentReadiness, setPaymentReadiness] = useState<{
    sepay_ready: boolean;
    momo_ready: boolean;
    universal_qr_ready?: boolean;
    crypto_ready?: boolean;
    alipay_ready?: boolean;
    core_wallet_supported: boolean;
  }>({ sepay_ready: false, momo_ready: false, core_wallet_supported: platformWalletEnabled });

  const [bot, setBot] = useState<any>(null);
  const [products, setProducts] = useState<BotProductRow[]>([]);
  const [_channelSummary, setChannelSummary] = useState({
    total: 0,
    bot_chat_direct: 0,
    mini_app_redirect: 0,
    hidden: 0,
  });
  const [stats, setStats] = useState({
    total_customers: 0,
    linked_customers: 0,
    active_stock_watches: 0,
    total_bot_orders: 0,
    total_bot_revenue_vnd: 0,
  });
  const [recentOrders, setRecentOrders] = useState<any[]>([]);

  // Form fields
  const [botTokenInput, setBotTokenInput] = useState<string>('');
  const [isEnabled, setIsEnabled] = useState<boolean>(true);
  const [defaultLang, setDefaultLang] = useState<SellerBotLang>('en');
  const [checkoutMode, setCheckoutMode] = useState<SellerBotCheckoutMode>('HYBRID_CHAT_FIRST');
  const [welcomeVi, setWelcomeVi] = useState<string>('');
  const [welcomeEn, setWelcomeEn] = useState<string>('');
  const [supportContact, setSupportContact] = useState<string>('');
  const [warrantyVi, setWarrantyVi] = useState<string>('');
  const [warrantyEn, setWarrantyEn] = useState<string>('');
  const [channelUrl, setChannelUrl] = useState<string>('');
  const [ownerChatId, setOwnerChatId] = useState<string>('');
  const [notifyNewOrder, setNotifyNewOrder] = useState<boolean>(true);
  const [notifyLowStock, setNotifyLowStock] = useState<boolean>(true);

  const [channelFilter, setChannelFilter] = useState<ChannelFilter>('all');
  const [productSearch, setProductSearch] = useState<string>('');
  const [feedbackBanner, setFeedbackBanner] = useState<{ type: 'success' | 'error' | 'info'; message: string } | null>(
    null
  );

  const notify = useCallback(
    (title: string, msg: string, type: 'success' | 'error' | 'info') => {
      setFeedbackBanner({ type, message: `${title}: ${msg}` });
      onShowToast?.(title, msg, type);
    },
    [onShowToast]
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/telegram-bot', {
        headers: getHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!data.success) {
        notify(t('sellerTelegramBot.loadErrorTitle'), data.error || t('sellerTelegramBot.loadErrorDesc'), 'error');
        return;
      }
      setCanEdit(Boolean(data.can_edit));
      if (data.policy) setPolicy(data.policy);
      if (data.payment_readiness) setPaymentReadiness(data.payment_readiness);
      setBot(data.bot || null);
      setProducts(Array.isArray(data.products) ? data.products : []);
      if (data.channel_summary) setChannelSummary(data.channel_summary);
      if (data.stats) setStats(data.stats);
      setRecentOrders(Array.isArray(data.recent_orders) ? data.recent_orders : []);

      if (data.bot) {
        setIsEnabled(Boolean(data.bot.is_enabled));
        setDefaultLang(normalizeUiBotLang(data.bot.lang_code || data.bot.default_lang));
        setCheckoutMode(normalizeUiCheckoutMode(data.bot.checkout_mode));
        setWelcomeVi(String(data.bot.welcome_message_vi || ''));
        setWelcomeEn(String(data.bot.welcome_message_en || ''));
        setSupportContact(String(data.bot.support_contact || ''));
        setWarrantyVi(String(data.bot.warranty_note_vi || ''));
        setWarrantyEn(String(data.bot.warranty_note_en || ''));
        setChannelUrl(String(data.bot.channel_url || ''));
        setOwnerChatId(String(data.bot.owner_notify_chat_id || ''));
        setNotifyNewOrder(Boolean(data.bot.notify_new_order));
        setNotifyLowStock(Boolean(data.bot.notify_low_stock));
      }
    } catch {
      notify(t('sellerTelegramBot.loadErrorTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setLoading(false);
    }
  }, [getHeaders, notify, t]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit) return;
    setSaving(true);
    setFeedbackBanner(null);
    try {
      const payload: Record<string, any> = {
        is_enabled: isEnabled,
        default_lang: defaultLang,
        lang_code: defaultLang,
        checkout_mode: checkoutMode,
        welcome_message_vi: welcomeVi,
        welcome_message_en: welcomeEn,
        support_contact: supportContact,
        warranty_note_vi: warrantyVi,
        warranty_note_en: warrantyEn,
        channel_url: channelUrl,
        owner_notify_chat_id: ownerChatId,
        notify_new_order: notifyNewOrder,
        notify_low_stock: notifyLowStock,
      };
      if (botTokenInput.trim()) {
        payload.bot_token = botTokenInput.trim();
      }
      const res = await fetch('/api/seller/telegram-bot', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!data.success) {
        notify(t('sellerTelegramBot.saveErrorTitle'), data.error || t('sellerTelegramBot.saveErrorDesc'), 'error');
        return;
      }
      setBotTokenInput('');
      setBot(data.bot);
      const pendingApproval = data.bot?.approval_status === 'PENDING_APPROVAL';
      notify(
        t('sellerTelegramBot.saveSuccessTitle'),
        pendingApproval
          ? t('sellerTelegramBot.savePendingApprovalDesc')
          : t('sellerTelegramBot.saveActiveDesc'),
        'success'
      );
      await loadData();
    } catch {
      notify(t('sellerTelegramBot.saveErrorTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestNotify = async () => {
    if (!canEdit || !bot?.configured) return;
    setTestingNotify(true);
    try {
      const res = await fetch('/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'test_owner_notify', owner_notify_chat_id: ownerChatId }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        notify(t('sellerTelegramBot.testNotifyOkTitle'), t('sellerTelegramBot.testNotifyOkDesc'), 'success');
      } else {
        notify(t('sellerTelegramBot.testNotifyErrTitle'), data.error || t('sellerTelegramBot.testNotifyErrDesc'), 'error');
      }
    } catch {
      notify(t('sellerTelegramBot.testNotifyErrTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setTestingNotify(false);
    }
  };

  const handleSyncWebhook = async () => {
    if (!canEdit || !bot?.configured) return;
    setSyncing(true);
    try {
      const res = await fetch('/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({ action: 'sync_webhook' }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        notify(t('sellerTelegramBot.syncOkTitle'), t('sellerTelegramBot.syncOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerTelegramBot.syncErrTitle'), data.error || t('sellerTelegramBot.syncErrDesc'), 'error');
      }
    } catch {
      notify(t('sellerTelegramBot.syncErrTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setSyncing(false);
    }
  };

  const handleDisconnect = async () => {
    if (!canEdit) return;
    setDisconnecting(true);
    try {
      const res = await fetch('/api/seller/telegram-bot', {
        method: 'DELETE',
        headers: getHeaders(),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success) {
        setShowDisconnectModal(false);
        setBotTokenInput('');
        notify(t('sellerTelegramBot.disconnectOkTitle'), t('sellerTelegramBot.disconnectOkDesc'), 'success');
        await loadData();
      } else {
        notify(t('sellerTelegramBot.disconnectErrTitle'), data.error || t('sellerTelegramBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerTelegramBot.disconnectErrTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setDisconnecting(false);
    }
  };

  const handleToggleProductVisibility = async (prod: BotProductRow) => {
    if (!canEdit) return;
    setTogglingProductId(prod.id);
    try {
      const res = await fetch('/api/seller/telegram-bot/actions', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          action: 'toggle_product_visibility',
          product_id: prod.id,
          bot_visible: !prod.bot_visible,
        }),
        signal: AbortSignal.timeout(12000),
      });
      const data = await res.json();
      if (data.success && data.product) {
        setProducts((prev) => prev.map((p) => (p.id === prod.id ? data.product : p)));
        if (data.channel_summary) setChannelSummary(data.channel_summary);
      } else {
        notify(t('sellerTelegramBot.saveErrorTitle'), data.error || t('sellerTelegramBot.connectionError'), 'error');
      }
    } catch {
      notify(t('sellerTelegramBot.saveErrorTitle'), t('sellerTelegramBot.connectionError'), 'error');
    } finally {
      setTogglingProductId(null);
    }
  };

  const copyText = (key: string, val: string) => {
    if (!val) return;
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey((cur) => (cur === key ? null : cur)), 1800);
  };

  const productsWithEffectiveMode = useMemo(() => {
    return products.map((p) => {
      const eff = computeProductChannelForMode(p, checkoutMode);
      return {
        ...p,
        display_channel_mode: eff.mode,
        display_channel_reason: eff.reason,
      };
    });
  }, [products, checkoutMode]);

  const channelSummary = useMemo(() => {
    return {
      total: productsWithEffectiveMode.length,
      bot_chat_direct: productsWithEffectiveMode.filter((p) => p.display_channel_mode === 'BOT_CHAT_DIRECT').length,
      mini_app_redirect: productsWithEffectiveMode.filter((p) => p.display_channel_mode === 'MINI_APP_REDIRECT').length,
      hidden: productsWithEffectiveMode.filter((p) => p.display_channel_mode === 'HIDDEN').length,
    };
  }, [productsWithEffectiveMode]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return productsWithEffectiveMode.filter((p) => {
      if (channelFilter !== 'all' && p.display_channel_mode !== channelFilter) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.id.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [productsWithEffectiveMode, channelFilter, productSearch]);

  const hasAnyDirectGatewayReady =
    paymentReadiness.sepay_ready ||
    paymentReadiness.momo_ready ||
    Boolean(paymentReadiness.universal_qr_ready) ||
    Boolean(paymentReadiness.crypto_ready) ||
    Boolean(paymentReadiness.alipay_ready);

  const getChannelReasonLabel = (reason: string): string => {
    const keyMap: Record<string, string> = {
      AUTO_VAULT_READY: 'sellerTelegramBot.reasonAutoVault',
      IN_CHAT_WIZARD_READY: 'sellerTelegramBotExt.reasonInChatWizardReady',
      BOT_MINI_APP_ONLY_MODE: 'sellerTelegramBotExt.reasonMiniAppOnlyMode',
      EXTERNAL_LINK_PRODUCT: 'sellerTelegramBotExt.reasonExternalLink',
      HIDDEN_BY_SELLER: 'sellerTelegramBot.reasonHidden',
      AFFILIATE_PRODUCT: 'sellerTelegramBot.reasonAffiliate',
      PHYSICAL_PRODUCT: 'sellerTelegramBot.reasonPhysical',
      HAS_VARIANTS: 'sellerTelegramBot.reasonVariants',
      REQUIRES_BUYER_NOTE: 'sellerTelegramBot.reasonBuyerNote',
      MANUAL_FULFILLMENT: 'sellerTelegramBot.reasonManual',
      SUBSCRIPTION_BILLING: 'sellerTelegramBot.reasonSubscription',
    };
    return t(keyMap[reason] || 'sellerTelegramBot.reasonMiniAppDefault');
  };

  const renderStatusBadge = () => {
    if (!policy.global_enabled) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <ShieldAlert className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusGlobalOff')}
        </span>
      );
    }
    if (!bot?.configured) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <Send className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusNotConnected')}
        </span>
      );
    }
    if (bot.admin_locked) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <Lock className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusAdminLocked')}
        </span>
      );
    }
    if (bot.approval_status === 'PENDING_APPROVAL') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
          <AlertTriangle className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusPendingApproval')}
        </span>
      );
    }
    if (bot.approval_status === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
          <ShieldAlert className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusRejected')}
        </span>
      );
    }
    if (!bot.is_enabled) {
      return (
        <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
          <EyeOff className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusPaused')}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300">
        <CheckCircle2 className="w-3.5 h-3.5" /> {t('sellerTelegramBot.statusActive')}
      </span>
    );
  };

  const renderChannelSwitcher = () => {
    const channelOrder: SellerBotChannelTab[] = ['telegram', 'discord', 'sourcing'];
    return (
      <div
        role="tablist"
        {...({ focusgroup: 'tablist nomemory' } as any)}
        aria-label={t('sellerDiscordBot.channelSwitcherLabel')}
        onKeyDown={(e) => {
          if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
            e.preventDefault();
            const idx = channelOrder.indexOf(botChannel);
            const nextIdx =
              e.key === 'ArrowRight'
                ? (idx + 1) % channelOrder.length
                : (idx - 1 + channelOrder.length) % channelOrder.length;
            switchBotChannel(channelOrder[nextIdx]);
          }
        }}
        className="flex items-center gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 w-fit max-w-full overflow-x-auto"
      >
        <button
          type="button"
          role="tab"
          id="seller-bot-tab-telegram"
          aria-selected={botChannel === 'telegram'}
          {...(botChannel === 'telegram' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => switchBotChannel('telegram')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'telegram'
              ? 'bg-white dark:bg-slate-800 text-sky-700 dark:text-sky-300 border-sky-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Send className="w-3.5 h-3.5 shrink-0" />
          <span>{t('sellerDiscordBot.tabTelegram')}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="seller-bot-tab-discord"
          aria-selected={botChannel === 'discord'}
          {...(botChannel === 'discord' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => switchBotChannel('discord')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'discord'
              ? 'bg-white dark:bg-slate-800 text-indigo-700 dark:text-indigo-300 border-indigo-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <MessageSquare className="w-3.5 h-3.5 shrink-0" />
          <span>{t('sellerDiscordBot.tabDiscord')}</span>
        </button>
        <button
          type="button"
          role="tab"
          id="seller-bot-tab-sourcing"
          aria-selected={botChannel === 'sourcing'}
          {...(botChannel === 'sourcing' ? ({ focusgroupstart: '' } as any) : {})}
          onClick={() => switchBotChannel('sourcing')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-extrabold whitespace-nowrap border-b-2 transition-colors ${
            botChannel === 'sourcing'
              ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-300 border-emerald-600 shadow-sm'
              : 'text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white'
          }`}
        >
          <Radar className="w-3.5 h-3.5 shrink-0" />
          <span>{t('sellerSourcingBot.tabSourcing')}</span>
        </button>
      </div>
    );
  };

  if (botChannel === 'sourcing') {
    return (
      <div className="space-y-4 w-full min-w-0">
        {renderChannelSwitcher()}
        <div role="tabpanel" aria-labelledby="seller-bot-tab-sourcing">
          <Suspense
            fallback={
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t('sellerSourcingBot.loading')}</span>
              </div>
            }
          >
            <LazySellerSourcingBotPanel
              getHeaders={getHeaders}
              onRefreshSeller={onRefreshSeller}
              onShowToast={onShowToast}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  if (botChannel === 'discord') {
    return (
      <div className="space-y-4 w-full min-w-0">
        {renderChannelSwitcher()}
        <div role="tabpanel" aria-labelledby="seller-bot-tab-discord">
          <Suspense
            fallback={
              <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <RefreshCw className="w-4 h-4 animate-spin" />
                <span>{t('sellerDiscordBot.loading')}</span>
              </div>
            }
          >
            <LazySellerDiscordBotManager
              getHeaders={getHeaders}
              onRefreshSeller={onRefreshSeller}
              onShowToast={onShowToast}
            />
          </Suspense>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="space-y-4 w-full min-w-0">
        {renderChannelSwitcher()}
        <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <RefreshCw className="w-4 h-4 animate-spin" />
          <span>{t('sellerTelegramBot.loading')}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 w-full min-w-0">
      {renderChannelSwitcher()}
      <div role="tabpanel" aria-labelledby="seller-bot-tab-telegram" className="space-y-4 w-full min-w-0">
      {/* Header & Zero-VPS Banner */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Send className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                <span>{t('sellerTelegramBot.title')}</span>
              </h2>
              {renderStatusBadge()}
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300">
                <Sparkles className="w-3 h-3" /> {t('sellerTelegramBot.zeroVpsBadge')}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              {!platformWalletEnabled || !paymentReadiness.core_wallet_supported
                ? t('sellerTelegramBot.subtitleNoWallet')
                : t('sellerTelegramBot.subtitle')}
            </p>
          </div>
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 transition-colors shrink-0"
          >
            <RefreshCw className="w-3.5 h-3.5" /> {t('sellerTelegramBot.refreshBtn')}
          </button>
        </div>

        {/* Alerts */}
        {feedbackBanner && (
          <div
            role="status"
            className={`mt-3 p-3 rounded-xl text-xs font-medium border ${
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

        {!canEdit && (
          <div className="mt-3 p-3 rounded-xl text-xs bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-300">
            {t('sellerTelegramBot.readOnlyStaffNotice')}
          </div>
        )}

        {Boolean(bot?.admin_locked) && (
          <div className="mt-3 p-3 rounded-xl text-xs bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300">
            <strong>{t('sellerTelegramBot.adminLockedAlertTitle')}:</strong> {bot.admin_lock_reason || t('sellerTelegramBot.adminLockedDefaultReason')}
          </div>
        )}

        {bot?.approval_status === 'REJECTED' && bot?.approval_note && (
          <div className="mt-3 p-3 rounded-xl text-xs bg-rose-50 border border-rose-200 text-rose-800 dark:bg-rose-500/10 dark:border-rose-500/30 dark:text-rose-300">
            <strong>{t('sellerTelegramBot.rejectedReasonLabel')}:</strong> {bot.approval_note}
          </div>
        )}

        {!hasAnyDirectGatewayReady && (
          <div className="mt-3 p-3 rounded-xl text-xs bg-amber-50 border border-amber-200 text-amber-800 dark:bg-amber-500/10 dark:border-amber-500/30 dark:text-amber-300 flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              {!platformWalletEnabled || !paymentReadiness.core_wallet_supported
                ? `${t('sellerTelegramBot.noDirectPaymentWarningNoWallet')} ${t('pw.botDirectNote')}`
                : t('sellerTelegramBot.noDirectPaymentWarning')}
            </span>
          </div>
        )}
        {(!platformWalletEnabled || !paymentReadiness.core_wallet_supported) && hasAnyDirectGatewayReady && (
          <div className="mt-3 p-3 rounded-xl text-xs bg-sky-50 border border-sky-200 text-sky-800 dark:bg-sky-500/10 dark:border-sky-500/30 dark:text-sky-300 flex items-start gap-2">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{t('pw.botDirectNote')}</span>
          </div>
        )}
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Zap className="w-3.5 h-3.5 text-amber-500" /> {t('sellerTelegramBot.kpiChatProducts')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{channelSummary.bot_chat_direct}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerTelegramBot.kpiChatProductsSub')}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <ShoppingBag className="w-3.5 h-3.5 text-indigo-500" /> {t('sellerTelegramBot.kpiMiniAppProducts')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{channelSummary.mini_app_redirect}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerTelegramBot.kpiMiniAppProductsSub')}</div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <Users className="w-3.5 h-3.5 text-sky-500" /> {t('sellerTelegramBot.kpiCustomers')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{stats.total_customers}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {!platformWalletEnabled || !paymentReadiness.core_wallet_supported
              ? t('sellerTelegramBot.kpiWatchesSub', { count: stats.active_stock_watches || 0 })
              : `${t('sellerTelegramBot.kpiLinkedSub', { count: stats.linked_customers })} · ${t('sellerTelegramBot.kpiWatchesSub', { count: stats.active_stock_watches || 0 })}`}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
            <ShoppingCart className="w-3.5 h-3.5 text-emerald-500" /> {t('sellerTelegramBot.kpiOrders')}
          </div>
          <div className="text-xl font-extrabold text-slate-900 dark:text-white mt-1">{stats.total_bot_orders}</div>
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {formatCurrency(Math.round(stats.total_bot_revenue_vnd))}
          </div>
        </div>
      </div>

      {/* Main Config Form (BotFather + Storefront Customization) */}
      <form onSubmit={handleSave} className="grid grid-cols-1 xl:grid-cols-2 gap-4">
        {/* Left: BotFather Connection & Security */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              <span>{t('sellerTelegramBot.connectionSectionTitle')}</span>
            </h3>
            {bot?.bot_username && (
              <a
                href={`https://t.me/${encodeURIComponent(bot.bot_username)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-bold text-sky-600 hover:underline dark:text-sky-400"
              >
                @{bot.bot_username} <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>

          <ol className="text-xs text-slate-600 dark:text-slate-400 space-y-1 list-decimal list-inside bg-slate-50 dark:bg-slate-950 p-3 rounded-xl border border-slate-200/70 dark:border-slate-800">
            <li>{t('sellerTelegramBot.step1')}</li>
            <li>{t('sellerTelegramBot.step2')}</li>
            <li>
              {policy.require_approval ? t('sellerTelegramBot.step3WithApproval') : t('sellerTelegramBot.step3AutoActive')}
            </li>
          </ol>

          <div>
            <label htmlFor="seller-tg-bot-token" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {t('sellerTelegramBot.botTokenLabel')}
            </label>
            <input
              id="seller-tg-bot-token"
              type="password"
              autoComplete="off"
              disabled={!canEdit || Boolean(bot?.admin_locked)}
              value={botTokenInput}
              onChange={(e) => setBotTokenInput(e.target.value)}
              placeholder={
                bot?.configured
                  ? t('sellerTelegramBot.botTokenKeepPlaceholder', { prefix: bot.bot_token_prefix || '***' })
                  : '123456789:AAHxxxxxxxxxxxxxxxxxxxxxxxxxxxxx'
              }
              className="w-full px-3 py-2 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-sky-500 disabled:opacity-60"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">{t('sellerTelegramBot.botTokenSecurityHint')}</p>
          </div>

          {bot?.mini_app_url && (
            <div className="space-y-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">{t('sellerTelegramBot.miniAppUrlLabel')}</span>
                <button
                  type="button"
                  onClick={() => copyText('miniapp', bot.mini_app_url)}
                  className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-600 dark:text-sky-400"
                >
                  {copiedKey === 'miniapp' ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                  {copiedKey === 'miniapp' ? t('sellerTelegramBot.copied') : t('sellerTelegramBot.copy')}
                </button>
              </div>
              <div className="text-[11px] font-mono text-slate-700 dark:text-slate-300 truncate" title={bot.mini_app_url}>
                {bot.mini_app_url}
              </div>
            </div>
          )}

          {/* Wave 2 Quick Guide: /stock, /stock_block, Restock Watch & Order Issue Button */}
          <div
            data-testid="seller-tg-wave2-tools"
            className="p-3 rounded-xl bg-sky-50/70 dark:bg-sky-950/30 border border-sky-200/80 dark:border-sky-800/60 space-y-1.5 text-[11px] text-slate-700 dark:text-slate-300"
          >
            <div className="font-extrabold text-sky-800 dark:text-sky-300 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              <span>{t('sellerTelegramBot.wave2Title')}</span>
            </div>
            <ul className="space-y-1 list-disc list-inside text-[11px]">
              <li>{t('sellerTelegramBot.wave2StockTip')}</li>
              <li>{t('sellerTelegramBot.wave2RestockTip', { count: stats.active_stock_watches || 0 })}</li>
              <li>{t('sellerTelegramBot.wave2ReportTip')}</li>
            </ul>
          </div>

          {/* Switch: Enable Bot */}
          <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
            <div className="min-w-0">
              <div className="text-xs font-bold text-slate-900 dark:text-white">{t('sellerTelegramBot.enableBotLabel')}</div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400">{t('sellerTelegramBot.enableBotDesc')}</div>
            </div>
            <input
              type="checkbox"
              role="switch"
              {...({ switch: '' } as any)}
              disabled={!canEdit || Boolean(bot?.admin_locked)}
              checked={isEnabled}
              onChange={(e) => setIsEnabled(e.target.checked)}
              className="w-5 h-5 accent-sky-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 shrink-0"
            />
          </label>

          {/* Action buttons */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {canEdit && (
              <button
                type="submit"
                disabled={saving || Boolean(bot?.admin_locked)}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-sky-600 hover:bg-sky-700 text-white disabled:opacity-50 transition-colors"
              >
                {saving ? t('sellerTelegramBot.savingBtn') : t('sellerTelegramBot.saveBtn')}
              </button>
            )}
            {canEdit && bot?.configured && bot?.approval_status === 'APPROVED' && !bot?.admin_locked && (
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncWebhook}
                className="px-3 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white disabled:opacity-50 transition-colors"
              >
                {syncing ? t('sellerTelegramBot.syncingBtn') : t('sellerTelegramBot.syncWebhookBtn')}
              </button>
            )}
            {canEdit && bot?.configured && !bot?.admin_locked && (
              <button
                type="button"
                onClick={() => setShowDisconnectModal(true)}
                className="inline-flex items-center gap-1 px-3 py-2 rounded-xl text-xs font-bold bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:hover:bg-rose-500/25 dark:text-rose-300 transition-colors ml-auto"
              >
                <Trash2 className="w-3.5 h-3.5" /> {t('sellerTelegramBot.disconnectBtn')}
              </button>
            )}
          </div>
        </div>

        {/* Right: Greeting, Support & Owner Notifications */}
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
          <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-4 h-4 text-amber-500" />
            <span>{t('sellerTelegramBot.customizeSectionTitle')}</span>
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="seller-tg-lang" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.defaultLangLabel')}
              </label>
              <select
                id="seller-tg-lang"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={defaultLang}
                onChange={(e) => setDefaultLang(normalizeUiBotLang(e.target.value))}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              >
                <option value="en">{t('sellerPanelsExt.botLangEn')}</option>
                <option value="vi">{t('sellerPanelsExt.botLangVi')}</option>
                <option value="zh">{t('sellerPanelsExt.botLangZh')}</option>
                <option value="th">{t('sellerPanelsExt.botLangTh')}</option>
                <option value="lo">{t('sellerPanelsExt.botLangLo')}</option>
                <option value="ru">{t('sellerPanelsExt.botLangRu')}</option>
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {t('sellerTelegramBotExt.sixLangAutoDetectHint')}
              </p>
            </div>
            <div>
              <label htmlFor="seller-tg-checkout-mode" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBotExt.checkoutModeLabel')}
              </label>
              <select
                id="seller-tg-checkout-mode"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={checkoutMode}
                onChange={(e) => setCheckoutMode(normalizeUiCheckoutMode(e.target.value))}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              >
                <option value="HYBRID_CHAT_FIRST">{t('sellerTelegramBotExt.checkoutModeHybrid')}</option>
                <option value="CHAT_ONLY">{t('sellerTelegramBotExt.checkoutModeChatOnly')}</option>
                <option value="MINI_APP_ONLY">{t('sellerTelegramBotExt.checkoutModeMiniAppOnly')}</option>
              </select>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                {checkoutMode === 'CHAT_ONLY'
                  ? t('sellerTelegramBotExt.checkoutModeHintChatOnly')
                  : checkoutMode === 'MINI_APP_ONLY'
                    ? t('sellerTelegramBotExt.checkoutModeHintMiniAppOnly')
                    : t('sellerTelegramBotExt.checkoutModeHintHybrid')}
              </p>
            </div>
          </div>

          <div>
            <label htmlFor="seller-tg-owner-chat" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
              {t('sellerTelegramBot.ownerChatIdLabel')}
            </label>
            <div className="flex gap-1.5">
              <input
                id="seller-tg-owner-chat"
                type="text"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={ownerChatId}
                onChange={(e) => setOwnerChatId(e.target.value)}
                placeholder="123456789"
                className="w-full min-w-0 px-3 py-2 rounded-xl text-xs font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
              {canEdit && bot?.configured && !bot?.admin_locked && bot?.approval_status !== 'REJECTED' && (
                <button
                  type="button"
                  disabled={testingNotify}
                  onClick={handleTestNotify}
                  className="px-2.5 py-2 rounded-xl text-xs font-bold bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 shrink-0"
                >
                  {testingNotify ? '...' : t('sellerTelegramBot.testBtn')}
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="seller-tg-welcome-vi" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.welcomeViLabel')}
              </label>
              <textarea
                id="seller-tg-welcome-vi"
                rows={2}
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={welcomeVi}
                onChange={(e) => setWelcomeVi(e.target.value)}
                placeholder={t('sellerTelegramBot.welcomeViPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="seller-tg-welcome-en" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.welcomeEnLabel')}
              </label>
              <textarea
                id="seller-tg-welcome-en"
                rows={2}
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={welcomeEn}
                onChange={(e) => setWelcomeEn(e.target.value)}
                placeholder={t('sellerTelegramBot.welcomeEnPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="seller-tg-support" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.supportContactLabel')}
              </label>
              <input
                id="seller-tg-support"
                type="text"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={supportContact}
                onChange={(e) => setSupportContact(e.target.value)}
                placeholder={t('sellerPanelsExt.tgSupportContactPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="seller-tg-channel" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.channelUrlLabel')}
              </label>
              <input
                id="seller-tg-channel"
                type="url"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={channelUrl}
                onChange={(e) => setChannelUrl(e.target.value)}
                placeholder={t('sellerPanelsExt.tgChannelUrlPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="seller-tg-warranty-vi" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.warrantyViLabel')}
              </label>
              <input
                id="seller-tg-warranty-vi"
                type="text"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={warrantyVi}
                onChange={(e) => setWarrantyVi(e.target.value)}
                placeholder={t('sellerTelegramBot.warrantyViPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
            <div>
              <label htmlFor="seller-tg-warranty-en" className="block text-xs font-bold text-slate-700 dark:text-slate-200 mb-1">
                {t('sellerTelegramBot.warrantyEnLabel')}
              </label>
              <input
                id="seller-tg-warranty-en"
                type="text"
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                value={warrantyEn}
                onChange={(e) => setWarrantyEn(e.target.value)}
                placeholder={t('sellerTelegramBot.warrantyEnPlaceholder')}
                className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('sellerTelegramBot.notifyNewOrderLabel')}</span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as any)}
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                checked={notifyNewOrder}
                onChange={(e) => setNotifyNewOrder(e.target.checked)}
                className="w-4 h-4 accent-emerald-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-emerald-600"
              />
            </label>
            <label className="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 cursor-pointer">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200">{t('sellerTelegramBot.notifyLowStockLabel')}</span>
              <input
                type="checkbox"
                role="switch"
                {...({ switch: '' } as any)}
                disabled={!canEdit || Boolean(bot?.admin_locked)}
                checked={notifyLowStock}
                onChange={(e) => setNotifyLowStock(e.target.checked)}
                className="w-4 h-4 accent-amber-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-amber-600"
              />
            </label>
          </div>
        </div>
      </form>

      {/* Product Channel Routing Table (Explicitly showing WHERE each item is sold and WHY) */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
          <div>
            <h3 id="seller-tg-products-heading" className="text-sm font-extrabold text-slate-900 dark:text-white">
              {t('sellerTelegramBot.productsSectionTitle')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('sellerTelegramBot.productsSectionDesc')}
            </p>
          </div>
          <div className="relative w-full lg:w-64">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={productSearch}
              onChange={(e) => setProductSearch(e.target.value)}
              placeholder={t('sellerTelegramBot.searchProductPlaceholder')}
              className="w-full pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
            />
          </div>
        </div>

        {/* Channel Filter Tabs */}
        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'all', label: `${t('sellerTelegramBot.filterAll')} (${channelSummary.total})` },
              { id: 'BOT_CHAT_DIRECT', label: `⚡ ${t('sellerTelegramBot.filterChatBot')} (${channelSummary.bot_chat_direct})` },
              { id: 'MINI_APP_REDIRECT', label: `🛒 ${t('sellerTelegramBot.filterMiniApp')} (${channelSummary.mini_app_redirect})` },
              { id: 'HIDDEN', label: `🚫 ${t('sellerTelegramBot.filterHidden')} (${channelSummary.hidden})` },
            ] as Array<{ id: ChannelFilter; label: string }>
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setChannelFilter(tab.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                channelFilter === tab.id
                  ? 'bg-sky-600 text-white shadow-sm'
                  : 'bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Accessible Scrollable Table (table-fixed w-full, total 100%) */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="seller-tg-products-heading"
          className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          {filteredProducts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('sellerTelegramBot.noMatchingProducts')}
            </div>
          ) : (
            <table className="table-fixed w-full min-w-[680px] lg:min-w-0 text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="w-[34%] px-3 py-2.5">{t('sellerTelegramBot.colProduct')}</th>
                  <th className="w-[14%] px-3 py-2.5">{t('sellerTelegramBot.colPrice')}</th>
                  <th className="w-[10%] px-3 py-2.5">{t('sellerTelegramBot.colStock')}</th>
                  <th className="w-[30%] px-3 py-2.5">{t('sellerTelegramBot.colChannelPurpose')}</th>
                  <th className="w-[12%] px-3 py-2.5 text-right">{t('sellerTelegramBot.colShowOnBot')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {filteredProducts.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="px-3 py-2.5">
                      <div className="font-bold text-slate-900 dark:text-white truncate" title={p.name}>
                        {p.name}
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {p.product_type === 'physical'
                          ? t('sellerTelegramBot.typePhysical')
                          : t('sellerTelegramBot.typeDigital')}{' '}
                        · {p.fulfillment_mode}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 font-bold text-slate-900 dark:text-white truncate">
                      {formatCurrency(Math.round(p.price_core))}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`font-bold ${
                          p.real_stock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {p.real_stock}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      {p.display_channel_mode === 'BOT_CHAT_DIRECT' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300">
                          <Zap className="w-3 h-3 shrink-0" />{' '}
                          {p.display_channel_reason === 'IN_CHAT_WIZARD_READY'
                            ? t('sellerTelegramBotExt.badgeChatWizard')
                            : t('sellerTelegramBot.badgeChatBot')}
                        </span>
                      ) : p.display_channel_mode === 'MINI_APP_REDIRECT' ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300">
                          <ShoppingBag className="w-3 h-3 shrink-0" /> {t('sellerTelegramBot.badgeMiniApp')}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-bold bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          <EyeOff className="w-3 h-3 shrink-0" /> {t('sellerTelegramBot.badgeHidden')}
                        </span>
                      )}
                      <div
                        className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5"
                        title={getChannelReasonLabel(p.display_channel_reason)}
                      >
                        {getChannelReasonLabel(p.display_channel_reason)}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <input
                        type="checkbox"
                        role="switch"
                        {...({ switch: '' } as any)}
                        aria-label={t('sellerTelegramBot.toggleProductAria', { name: p.name })}
                        disabled={!canEdit || Boolean(bot?.admin_locked) || togglingProductId === p.id}
                        checked={p.bot_visible}
                        onChange={() => handleToggleProductVisibility(p)}
                        className="w-4 h-4 accent-sky-600 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-600 disabled:opacity-50"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Recent Bot Orders */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
        <h3 id="seller-tg-orders-heading" className="text-sm font-extrabold text-slate-900 dark:text-white">
          {t('sellerTelegramBot.recentOrdersTitle')}
        </h3>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="seller-tg-orders-heading"
          className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-x-auto"
        >
          {recentOrders.length === 0 ? (
            <div className="p-5 text-center text-xs text-slate-500 dark:text-slate-400">
              {t('sellerTelegramBot.noBotOrdersYet')}
            </div>
          ) : (
            <table className="table-fixed w-full min-w-[640px] lg:min-w-0 text-left border-collapse">
              <thead className="bg-slate-50 dark:bg-slate-950 text-[11px] font-bold uppercase text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-slate-800">
                <tr>
                  <th className="w-[22%] px-3 py-2">{t('sellerTelegramBot.colOrderCode')}</th>
                  <th className="w-[30%] px-3 py-2">{t('sellerTelegramBot.colProduct')}</th>
                  <th className="w-[16%] px-3 py-2">{t('sellerTelegramBot.colPrice')}</th>
                  <th className="w-[16%] px-3 py-2">{t('sellerTelegramBot.colOrderStatus')}</th>
                  <th className="w-[16%] px-3 py-2">{t('sellerTelegramBot.colTelegramDelivery')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800 text-xs">
                {recentOrders.map((o) => (
                  <tr key={o.order_id}>
                    <td className="px-3 py-2 font-mono font-bold text-slate-800 dark:text-slate-200 truncate" title={o.order_code}>
                      {o.order_code}
                    </td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300 truncate" title={o.product_name}>
                      {o.product_name}
                    </td>
                    <td className="px-3 py-2 font-bold text-slate-900 dark:text-white truncate">
                      {formatCurrency(Math.round(Number(o.price_core || 0)))}
                    </td>
                    <td className="px-3 py-2 truncate font-semibold text-slate-700 dark:text-slate-300">{o.status}</td>
                    <td className="px-3 py-2 truncate font-semibold text-sky-700 dark:text-sky-300">
                      {o.delivery_notify_status}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {/* Destructive Disconnect Confirmation Native <dialog> Modal */}
      <AccessibleModalShell
        isOpen={showDisconnectModal}
        onClose={() => setShowDisconnectModal(false)}
        disableDismiss={disconnecting}
        labelledBy="seller-tg-disconnect-title"
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
      >
        <h2 id="seller-tg-disconnect-title" className="text-base font-extrabold text-slate-900 dark:text-white">
          {t('sellerTelegramBot.disconnectConfirmTitle')}
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
          {t('sellerTelegramBot.disconnectConfirmDesc', { username: bot?.bot_username || '' })}
        </p>
        <div className="flex items-center justify-end gap-2 pt-2">
          <button
            type="button"
            autoFocus
            disabled={disconnecting}
            onClick={() => setShowDisconnectModal(false)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-100 hover:bg-slate-200 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
          >
            {t('sellerTelegramBot.cancelBtn')}
          </button>
          <button
            type="button"
            disabled={disconnecting}
            onClick={handleDisconnect}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-rose-600 hover:bg-rose-700 text-white disabled:opacity-50"
          >
            {disconnecting ? '...' : t('sellerTelegramBot.confirmDisconnectBtn')}
          </button>
        </div>
      </AccessibleModalShell>
      </div>
    </div>
  );
};

export default SellerTelegramBotManager;
