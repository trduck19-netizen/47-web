import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  Loader2,
  Play,
  QrCode,
  RefreshCw,
  Scissors,
  Send,
  ShieldAlert,
  ShieldCheck,
  Webhook,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import type { ThemePresetPalette } from './sellerPortalTheme';

interface SellerDailyBillingManagerProps {
  getHeaders: () => Record<string, string>;
  palette?: ThemePresetPalette;
  onNavigateTab?: (tab: 'sepay' | 'affiliate') => void;
}

function formatShortDateTime(iso: string | null | undefined, lang: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (isNaN(d.getTime())) return '—';
  return d.toLocaleString(getStorefrontLocaleTag(lang), {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const SellerDailyBillingManager: React.FC<SellerDailyBillingManagerProps> = ({
  getHeaders,
  onNavigateTab,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const formatAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);
  const [subTab, setSubTab] = useState<'subscriptions' | 'settings' | 'logs'>('subscriptions');
  const [loading, setLoading] = useState<boolean>(true);
  const [savingSettings, setSavingSettings] = useState<boolean>(false);
  const [testingAlert, setTestingAlert] = useState<boolean>(false);
  const [actionBusyId, setActionBusyId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const [subscriptions, setSubscriptions] = useState<any[]>([]);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [sepayStatus, setSepayStatus] = useState<any>(null);
  const [kpis, setKpis] = useState<any>({
    activeCount: 0,
    expiringSoonCount: 0,
    overdueCutRequiredCount: 0,
    confirmedCutCount: 0,
    unreadAlertsCount: 0,
  });

  // Editable alert settings form state
  const [channels, setChannels] = useState({ inApp: true, chat: true, telegram: false, webhook: true });
  const [events, setEvents] = useState({
    payment_verified: true,
    payment_mismatch: true,
    cycle_expiring_soon: true,
    overdue_cut_required: true,
    sepay_gateway_issue: true,
  });
  const [telegramChatId, setTelegramChatId] = useState<string>('');
  const [telegramBotTokenInput, setTelegramBotTokenInput] = useState<string>('');
  const [hasTelegramToken, setHasTelegramToken] = useState<boolean>(false);
  const [webhooks, setWebhooks] = useState<any[]>([]);
  const [selectedWebhookIds, setSelectedWebhookIds] = useState<string[]>([]);
  const [graceMinutes, setGraceMinutes] = useState<number>(60);
  const [remindMinutes, setRemindMinutes] = useState<number>(120);
  const [postpaidMaxUnpaid, setPostpaidMaxUnpaid] = useState<number>(1);
  const [cooldownMinutes, setCooldownMinutes] = useState<number>(30);

  const loadOverview = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/billing/overview', {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setSubscriptions(Array.isArray(data.subscriptions) ? data.subscriptions : []);
        setAlerts(Array.isArray(data.alerts) ? data.alerts : []);
        setWebhooks(Array.isArray(data.webhooks) ? data.webhooks : []);
        setSepayStatus(data.sepay_status || null);
        if (data.kpis) setKpis(data.kpis);
        if (data.settings) {
          setChannels(data.settings.channels || { inApp: true, chat: true, telegram: false, webhook: true });
          setEvents(
            data.settings.events || {
              payment_verified: true,
              payment_mismatch: true,
              cycle_expiring_soon: true,
              overdue_cut_required: true,
              sepay_gateway_issue: true,
            }
          );
          setTelegramChatId(String(data.settings.telegram_chat_id || ''));
          setHasTelegramToken(Boolean(data.settings.has_telegram_bot_token));
          setSelectedWebhookIds(Array.isArray(data.settings.webhook_ids) ? data.settings.webhook_ids : []);
          setGraceMinutes(Number(data.settings.default_grace_minutes || 60));
          setRemindMinutes(Number(data.settings.default_remind_before_minutes || 120));
          setPostpaidMaxUnpaid(Number(data.settings.postpaid_max_unpaid_cycles || 1));
          setCooldownMinutes(Number(data.settings.cooldown_minutes || 30));
        }
      }
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    loadOverview();
  }, [loadOverview]);

  const saveSettingsPayload = async (clearToken = false) => {
    setSavingSettings(true);
    setToastMsg(null);
    try {
      const res = await fetch('/api/seller/billing/alert-settings', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({
          channels,
          events,
          telegram_chat_id: telegramChatId,
          telegram_bot_token: telegramBotTokenInput.trim() || undefined,
          clear_telegram_bot_token: clearToken,
          webhook_ids: selectedWebhookIds,
          default_grace_minutes: graceMinutes,
          default_remind_before_minutes: remindMinutes,
          postpaid_max_unpaid_cycles: postpaidMaxUnpaid,
          cooldown_minutes: cooldownMinutes,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setTelegramBotTokenInput('');
        setHasTelegramToken(Boolean(data.settings?.has_telegram_bot_token));
        if (Array.isArray(data.webhooks)) {
          setWebhooks(data.webhooks);
        }
        setToastMsg({ text: t('sellerBilling.saveSettingsSuccess'), ok: true });
      } else {
        setToastMsg({ text: data?.error || t('sellerPanelsExt.genericError'), ok: false });
      }
    } finally {
      setSavingSettings(false);
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveSettingsPayload(false);
  };

  const handleClearTelegramToken = async () => {
    await saveSettingsPayload(true);
  };

  const handleTestAlert = async () => {
    setTestingAlert(true);
    setToastMsg(null);
    try {
      const res = await fetch('/api/seller/billing/test-alert', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({}),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        const sent = Array.isArray(data.sentChannels) && data.sentChannels.length > 0 ? data.sentChannels.join(', ') : 'in_app';
        setToastMsg({ text: t('sellerBilling.testAlertSuccess', { channels: sent }), ok: true });
        loadOverview();
      } else {
        setToastMsg({ text: data?.error || t('sellerPanelsExt.genericError'), ok: false });
      }
    } finally {
      setTestingAlert(false);
    }
  };

  const handleAckCut = async (subId: string) => {
    setActionBusyId(subId);
    setToastMsg(null);
    try {
      const res = await fetch(`/api/seller/billing/subscriptions/${encodeURIComponent(subId)}/ack-cut`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({}),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setToastMsg({ text: t('sellerBilling.ackCutSuccess'), ok: true });
        loadOverview();
      } else {
        setToastMsg({ text: data?.error || t('sellerPanelsExt.genericError'), ok: false });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleResume = async (subId: string) => {
    setActionBusyId(subId);
    setToastMsg(null);
    try {
      const res = await fetch(`/api/seller/billing/subscriptions/${encodeURIComponent(subId)}/resume`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({}),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setToastMsg({ text: t('sellerBilling.resumeSuccess'), ok: true });
        loadOverview();
      } else {
        setToastMsg({ text: data?.error || t('sellerPanelsExt.genericError'), ok: false });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleVerifySepay = async (subId: string) => {
    setActionBusyId(subId);
    setToastMsg(null);
    try {
      const res = await fetch(`/api/seller/billing/subscriptions/${encodeURIComponent(subId)}/verify-sepay`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.matched) {
        setToastMsg({ text: t('sellerBilling.verifyMatchedToast'), ok: true });
        loadOverview();
      } else if (res.ok && data?.checked === false) {
        setToastMsg({ text: t('sellerBilling.verifyNoTokenToast'), ok: false });
      } else {
        setToastMsg({ text: data?.message || t('sellerBilling.verifyNotFoundToast'), ok: false });
      }
    } finally {
      setActionBusyId(null);
    }
  };

  const handleMarkAllRead = async () => {
    await fetch('/api/seller/billing/alerts/read-all', { method: 'POST', headers: getHeaders() });
    loadOverview();
  };

  const sepayReady = Boolean(sepayStatus?.configured && sepayStatus?.is_enabled && !sepayStatus?.admin_locked);

  return (
    <div className="w-full max-w-full space-y-4">
      {/* Header + Action */}
      <div className="p-4 rounded-2xl bg-card border border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-base font-extrabold text-foreground flex items-center gap-2">
            <CalendarClock className="w-5 h-5 text-[#ee4d2d] shrink-0" />
            <span className="truncate">{t('sellerBilling.pageTitle')}</span>
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">{t('sellerBilling.pageSubtitle')}</p>
        </div>
        <button
          type="button"
          onClick={loadOverview}
          disabled={loading}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background hover:bg-muted text-xs font-bold cursor-pointer shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>{t('sellerBilling.refreshBtn')}</span>
        </button>
      </div>

      {/* Direct SePay Status Gate Banner */}
      {!loading && !sepayReady ? (
        <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-300 dark:border-amber-700/60 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <ShieldAlert className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-bold text-amber-900 dark:text-amber-200">
                {t('sellerBilling.sepayRequiredBannerTitle')}
              </div>
              <div className="text-[11px] text-amber-800 dark:text-amber-300 mt-0.5">
                {t('sellerBilling.sepayRequiredBannerDesc')}
              </div>
            </div>
          </div>
          {onNavigateTab && (
            <button
              type="button"
              onClick={() => onNavigateTab('sepay')}
              className="px-3 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold cursor-pointer shrink-0 inline-flex items-center gap-1.5"
            >
              <QrCode className="w-3.5 h-3.5" />
              <span>{t('sellerBilling.openSepayBtn')}</span>
            </button>
          )}
        </div>
      ) : sepayStatus ? (
        <div className="px-4 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/25 border border-emerald-200 dark:border-emerald-800/50 flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-bold text-emerald-700 dark:text-emerald-300">
            <ShieldCheck className="w-4 h-4" />
            <span>
              {t('sellerBilling.sepayConnectedBadge', {
                bank: sepayStatus.bank_name || t('sellerPanelsExt.bankFallback'),
                account: sepayStatus.account_number_masked || '',
              })}
            </span>
          </span>
          <span
            className={`text-[11px] font-semibold ${
              sepayStatus.has_api_token ? 'text-emerald-700 dark:text-emerald-300' : 'text-amber-700 dark:text-amber-300'
            }`}
          >
            {sepayStatus.has_api_token ? t('sellerBilling.sepayApiTokenReady') : t('sellerBilling.sepayApiTokenMissing')}
          </span>
        </div>
      ) : null}

      {/* KPI Row */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
        {[
          { label: t('sellerBilling.kpiActive'), val: kpis.activeCount, cls: 'text-emerald-600 dark:text-emerald-400' },
          { label: t('sellerBilling.kpiExpiringSoon'), val: kpis.expiringSoonCount, cls: 'text-amber-600 dark:text-amber-400' },
          { label: t('sellerBilling.kpiOverdueCut'), val: kpis.overdueCutRequiredCount, cls: 'text-rose-600 dark:text-rose-400' },
          { label: t('sellerBilling.kpiConfirmedCut'), val: kpis.confirmedCutCount, cls: 'text-slate-600 dark:text-slate-300' },
          { label: t('sellerBilling.kpiUnreadAlerts'), val: kpis.unreadAlertsCount, cls: 'text-[#ee4d2d]' },
        ].map((card) => (
          <div key={card.label} className="p-3 rounded-xl bg-card border border-border">
            <div className="text-[11px] text-muted-foreground font-semibold truncate">{card.label}</div>
            <div className={`text-xl font-black mt-0.5 ${card.cls}`}>{card.val}</div>
          </div>
        ))}
      </div>

      {toastMsg && (
        <div
          className={`px-3.5 py-2 rounded-xl text-xs font-semibold border ${
            toastMsg.ok
              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800'
              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300 border-rose-200 dark:border-rose-800'
          }`}
        >
          {toastMsg.text}
        </div>
      )}

      {/* Sub-Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 border-b border-border pb-2">
        {(
          [
            { id: 'subscriptions', label: t('sellerBilling.tabSubscriptions'), icon: CalendarClock },
            { id: 'settings', label: t('sellerBilling.tabAlertSettings'), icon: BellRing },
            { id: 'logs', label: t('sellerBilling.tabAlertLogs'), icon: Bell },
          ] as const
        ).map((tb) => {
          const Icon = tb.icon;
          return (
            <button
              key={tb.id}
              type="button"
              onClick={() => setSubTab(tb.id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition ${
                subTab === tb.id
                  ? 'bg-[#ee4d2d] text-white shadow-sm'
                  : 'bg-muted/60 text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tb.label}</span>
            </button>
          );
        })}
      </div>

      {/* SubTab 1: Subscriptions Table (Rule 9 table-fixed w-full = 100%) */}
      {subTab === 'subscriptions' && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          {loading && subscriptions.length === 0 ? (
            <div className="py-12 flex justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-[#ee4d2d]" />
            </div>
          ) : subscriptions.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">
              {t('sellerBilling.emptySubscriptions')}
            </div>
          ) : (
            <table className="table-fixed w-full text-xs">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="w-[28%] px-3 py-2.5 text-left font-bold truncate">{t('sellerBilling.colCustomerService')}</th>
                  <th className="w-[18%] px-3 py-2.5 text-left font-bold truncate">{t('sellerBilling.colModePrice')}</th>
                  <th className="w-[18%] px-3 py-2.5 text-left font-bold truncate">{t('sellerBilling.colPeriodDue')}</th>
                  <th className="w-[16%] px-3 py-2.5 text-left font-bold truncate">{t('sellerBilling.colStatus')}</th>
                  <th className="w-[20%] px-3 py-2.5 text-right font-bold truncate">{t('sellerBilling.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {subscriptions.map((sub) => {
                  const cyc = sub.latest_cycle;
                  const isBusy = actionBusyId === sub.id;
                  const statusCfg =
                    sub.status === 'OVERDUE_CUT_REQUIRED'
                      ? { label: t('sellerBilling.statusOverdueCut'), cls: 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300' }
                      : sub.status === 'EXPIRING_SOON'
                      ? { label: t('sellerBilling.statusExpiringSoon'), cls: 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300' }
                      : sub.status === 'SHOP_CONFIRMED_CUT'
                      ? { label: t('sellerBilling.statusShopCut'), cls: 'bg-slate-200 text-slate-700 dark:bg-slate-700 dark:text-slate-300' }
                      : { label: t('sellerBilling.statusActive'), cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300' };

                  return (
                    <tr key={sub.id} className="hover:bg-muted/30">
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-bold text-foreground truncate" title={sub.product_name || sub.product_id}>
                          {sub.product_name || sub.product_id}
                        </div>
                        <div
                          className="text-[11px] text-muted-foreground truncate mt-0.5"
                          title={sub.buyer_display_name || sub.buyer_username || sub.buyer_email}
                        >
                          {sub.buyer_display_name || sub.buyer_username || sub.buyer_email}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <div className="font-bold text-[#ee4d2d] truncate">
                          {formatAmount(Number(sub.unit_price_core || 0))}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                          {sub.billing_mode === 'POSTPAID_DAILY' ? t('sellerBilling.modePostpaid') : t('sellerBilling.modePrepaid')} ·{' '}
                          {t('sellerBilling.intervalHoursUnit', { hours: Number(sub.interval_hours || 24) })}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        {cyc ? (
                          <div className="font-mono text-[11px] font-bold text-foreground truncate" title={cyc.invoice_memo_code}>
                            {t('sellerBilling.cycleLabel', { no: cyc.cycle_no, code: cyc.invoice_memo_code })}
                          </div>
                        ) : null}
                        <div className="text-[11px] text-muted-foreground truncate mt-0.5">
                          {formatShortDateTime(sub.next_due_at, language)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 align-top">
                        <span className={`inline-block px-2 py-0.5 rounded-md text-[10px] font-bold truncate max-w-full ${statusCfg.cls}`}>
                          {statusCfg.label}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 align-top text-right">
                        <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleVerifySepay(sub.id)}
                            className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                          >
                            {t('sellerBilling.verifySepayBtn')}
                          </button>
                          {(sub.status === 'SHOP_CONFIRMED_CUT' || sub.status === 'OVERDUE_CUT_REQUIRED' || sub.status === 'PAUSED') && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleResume(sub.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Play className="w-2.5 h-2.5" />
                              <span>{t('sellerBilling.resumeBtn')}</span>
                            </button>
                          )}
                          {sub.status === 'OVERDUE_CUT_REQUIRED' && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleAckCut(sub.id)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                            >
                              <Scissors className="w-2.5 h-2.5" />
                              <span>{t('sellerBilling.ackCutBtn')}</span>
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* SubTab 2: Customizable Alert & Cut-Service Settings */}
      {subTab === 'settings' && (
        <form onSubmit={handleSaveSettings} className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Channels Card */}
            <div className="p-4 rounded-2xl bg-card border border-border space-y-3">
              <h3 className="text-sm font-bold text-foreground">{t('sellerBilling.alertChannelsTitle')}</h3>
              {(
                [
                  { key: 'inApp', title: t('sellerBilling.channelInApp'), desc: t('sellerBilling.channelInAppDesc') },
                  { key: 'chat', title: t('sellerBilling.channelChat'), desc: t('sellerBilling.channelChatDesc') },
                  { key: 'telegram', title: t('sellerBilling.channelTelegram'), desc: t('sellerBilling.channelTelegramDesc') },
                  { key: 'webhook', title: t('sellerBilling.channelWebhook'), desc: t('sellerBilling.channelWebhookDesc') },
                ] as const
              ).map((ch) => (
                <label
                  key={ch.key}
                  className="flex items-start gap-2.5 p-2.5 rounded-xl bg-muted/40 border border-border/70 cursor-pointer"
                >
                  <input
                    type="checkbox"
                    checked={channels[ch.key]}
                    onChange={(e) => setChannels((prev) => ({ ...prev, [ch.key]: e.target.checked }))}
                    className="w-4 h-4 mt-0.5 accent-[#ee4d2d]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-foreground">{ch.title}</div>
                    <div className="text-[11px] text-muted-foreground">{ch.desc}</div>
                  </div>
                </label>
              ))}

              {channels.telegram && (
                <div className="p-3 rounded-xl bg-background border border-border space-y-2 text-xs">
                  <div>
                    <label className="block font-semibold mb-1">{t('sellerBilling.telegramChatIdLabel')}</label>
                    <input
                      type="text"
                      value={telegramChatId}
                      onChange={(e) => setTelegramChatId(e.target.value)}
                      placeholder={t('sellerBilling.telegramChatIdPlaceholder')}
                      className="w-full px-3 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-1">
                      <label className="font-semibold">{t('sellerBilling.telegramBotTokenLabel')}</label>
                      {hasTelegramToken && (
                        <button
                          type="button"
                          onClick={handleClearTelegramToken}
                          className="text-[11px] text-rose-600 hover:underline cursor-pointer"
                        >
                          {t('sellerBilling.clearTokenBtn')}
                        </button>
                      )}
                    </div>
                    <input
                      type="password"
                      value={telegramBotTokenInput}
                      onChange={(e) => setTelegramBotTokenInput(e.target.value)}
                      placeholder={t('sellerBilling.telegramBotTokenPlaceholder')}
                      className="w-full px-3 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                </div>
              )}

              {channels.webhook && (
                <div className="p-3 rounded-xl bg-background border border-border space-y-2 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-foreground">{t('sellerBilling.webhookSelectTitle')}</span>
                    {onNavigateTab && (
                      <button
                        type="button"
                        onClick={() => onNavigateTab('affiliate')}
                        className="text-[11px] font-bold text-[#ee4d2d] hover:underline inline-flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Webhook className="w-3.5 h-3.5" />
                        <span>{t('sellerBilling.webhookManageBtn')}</span>
                      </button>
                    )}
                  </div>
                  {webhooks.length === 0 ? (
                    <p className="text-[11px] text-muted-foreground">{t('sellerBilling.webhookEmptyHint')}</p>
                  ) : (
                    <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                      {webhooks.map((hk) => {
                        const checked = selectedWebhookIds.includes(hk.id);
                        const evLabels = Array.isArray(hk.events) ? hk.events.join(', ') : 'order.paid';
                        return (
                          <label
                            key={hk.id}
                            className="flex items-start gap-2 p-2 rounded-lg bg-muted/40 border border-border/70 cursor-pointer"
                          >
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={(e) => {
                                const isCh = e.target.checked;
                                setSelectedWebhookIds((prev) =>
                                  isCh ? Array.from(new Set([...prev, hk.id])) : prev.filter((id) => id !== hk.id)
                                );
                              }}
                              className="w-3.5 h-3.5 mt-0.5 accent-[#ee4d2d]"
                            />
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5">
                                <span className="font-bold text-foreground truncate">{hk.name}</span>
                                {Number(hk.is_active) !== 1 && (
                                  <span className="px-1.5 py-0.2 rounded bg-slate-200 dark:bg-slate-700 text-[10px] text-muted-foreground">
                                    {t('sellerBilling.webhookInactiveTag')}
                                  </span>
                                )}
                              </div>
                              <div className="text-[10px] font-mono text-muted-foreground truncate" title={hk.webhook_url}>
                                {hk.webhook_url} · [{evLabels}]
                              </div>
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* 5 Event Groups + Timing Rules */}
            <div className="space-y-4">
              <div className="p-4 rounded-2xl bg-card border border-border space-y-2.5">
                <h3 className="text-sm font-bold text-foreground">{t('sellerBilling.alertEventsTitle')}</h3>
                {(
                  [
                    { key: 'payment_verified', title: t('sellerBilling.eventPaymentVerified'), desc: t('sellerBilling.eventPaymentVerifiedDesc') },
                    { key: 'payment_mismatch', title: t('sellerBilling.eventPaymentMismatch'), desc: t('sellerBilling.eventPaymentMismatchDesc') },
                    { key: 'cycle_expiring_soon', title: t('sellerBilling.eventExpiringSoon'), desc: t('sellerBilling.eventExpiringSoonDesc') },
                    { key: 'overdue_cut_required', title: t('sellerBilling.eventOverdueCut'), desc: t('sellerBilling.eventOverdueCutDesc') },
                    { key: 'sepay_gateway_issue', title: t('sellerBilling.eventSepayIssue'), desc: t('sellerBilling.eventSepayIssueDesc') },
                  ] as const
                ).map((ev) => (
                  <label
                    key={ev.key}
                    className="flex items-start gap-2.5 p-2 rounded-xl bg-muted/40 border border-border/70 cursor-pointer"
                  >
                    <input
                      type="checkbox"
                      checked={events[ev.key]}
                      onChange={(e) => setEvents((prev) => ({ ...prev, [ev.key]: e.target.checked }))}
                      className="w-4 h-4 mt-0.5 accent-[#ee4d2d]"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-bold text-foreground">{ev.title}</div>
                      <div className="text-[11px] text-muted-foreground">{ev.desc}</div>
                    </div>
                  </label>
                ))}
              </div>

              <div className="p-4 rounded-2xl bg-card border border-border space-y-3">
                <h3 className="text-sm font-bold text-foreground flex items-center gap-1.5">
                  <Clock className="w-4 h-4 text-[#ee4d2d]" />
                  <span>{t('sellerBilling.timingRulesTitle')}</span>
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
                  <div>
                    <label className="block font-semibold mb-1 truncate">{t('sellerBilling.graceMinutesLabel')}</label>
                    <input
                      type="number"
                      min={5}
                      max={4320}
                      value={graceMinutes}
                      onChange={(e) => setGraceMinutes(Number(e.target.value || 60))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1 truncate">{t('sellerBilling.remindMinutesLabel')}</label>
                    <input
                      type="number"
                      min={5}
                      max={2880}
                      value={remindMinutes}
                      onChange={(e) => setRemindMinutes(Number(e.target.value || 120))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1 truncate">{t('sellerBilling.postpaidMaxUnpaidLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={postpaidMaxUnpaid}
                      onChange={(e) => setPostpaidMaxUnpaid(Number(e.target.value || 1))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold mb-1 truncate">{t('sellerBilling.cooldownMinutesLabel')}</label>
                    <input
                      type="number"
                      min={1}
                      max={1440}
                      value={cooldownMinutes}
                      onChange={(e) => setCooldownMinutes(Number(e.target.value || 30))}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              disabled={testingAlert}
              onClick={handleTestAlert}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-border bg-card hover:bg-muted text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              <Send className="w-3.5 h-3.5" />
              <span>{t('sellerBilling.testAlertBtn')}</span>
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-1.5 px-5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold cursor-pointer disabled:opacity-50 shadow-sm"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              <span>{savingSettings ? t('sellerBilling.savingSettingsBtn') : t('sellerBilling.saveSettingsBtn')}</span>
            </button>
          </div>
        </form>
      )}

      {/* SubTab 3: Alert Logs Table (Rule 9 table-fixed w-full = 100%) */}
      {subTab === 'logs' && (
        <div className="rounded-2xl bg-card border border-border overflow-hidden">
          <div className="px-4 py-2.5 border-b border-border flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-foreground">{t('sellerBilling.tabAlertLogs')}</span>
            {alerts.some((a) => Number(a.is_read) === 0) && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-bold text-[#ee4d2d] hover:underline cursor-pointer"
              >
                {t('sellerBilling.markAllReadBtn')}
              </button>
            )}
          </div>
          {alerts.length === 0 ? (
            <div className="p-8 text-center text-xs text-muted-foreground">{t('sellerBilling.emptyAlertLogs')}</div>
          ) : (
            <table className="table-fixed w-full text-xs">
              <thead className="bg-muted/50 text-[11px] uppercase text-muted-foreground border-b border-border">
                <tr>
                  <th className="w-[16%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogTime')}</th>
                  <th className="w-[18%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogEvent')}</th>
                  <th className="w-[12%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogChannel')}</th>
                  <th className="w-[40%] px-3 py-2 text-left font-bold truncate">{t('sellerBilling.colLogDetail')}</th>
                  <th className="w-[14%] px-3 py-2 text-right font-bold truncate">{t('sellerBilling.colLogStatus')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {alerts.map((al) => (
                  <tr key={al.id} className={Number(al.is_read) === 0 ? 'bg-orange-50/40 dark:bg-orange-500/5' : ''}>
                    <td className="px-3 py-2 text-[11px] text-muted-foreground truncate">
                      {formatShortDateTime(al.created_at, language)}
                    </td>
                    <td className="px-3 py-2 font-bold text-foreground truncate" title={al.event_type}>
                      {al.event_type}
                    </td>
                    <td className="px-3 py-2 text-[11px] uppercase font-mono text-muted-foreground truncate">
                      {al.channel}
                    </td>
                    <td className="px-3 py-2 truncate" title={`${al.title}: ${al.message}`}>
                      <span className="font-semibold text-foreground">{al.title}</span>
                      <span className="text-muted-foreground"> — {al.message}</span>
                    </td>
                    <td className="px-3 py-2 text-right">
                      <span
                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-bold ${
                          al.delivery_status === 'SENT'
                            ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300'
                            : String(al.delivery_status || '').startsWith('SKIPPED')
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-500/20 dark:text-rose-300'
                        }`}
                        title={al.error_message || al.delivery_status}
                      >
                        {al.delivery_status === 'FAILED' && <AlertTriangle className="w-2.5 h-2.5" />}
                        <span>{al.delivery_status}</span>
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};

export default SellerDailyBillingManager;
