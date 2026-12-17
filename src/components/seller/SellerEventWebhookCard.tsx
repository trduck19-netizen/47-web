import React, { useState, useEffect, useCallback } from 'react';
import {
  Activity,
  AlertTriangle,
  Check,
  Copy,
  RefreshCw,
  Send,
  Shield,
  Trash2,
  Zap,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { appConfirm } from '../../utils/appDialog';

const ALL_WEBHOOK_EVENTS = [
  'order.paid',
  'order.disputed',
  'stock.low',
  'message.received',
] as const;

type WebhookEventType = (typeof ALL_WEBHOOK_EVENTS)[number];

interface WebhookLogItem {
  id: string;
  event_type: string;
  event_id: string;
  http_status: number | null;
  duration_ms: number | null;
  outcome: string;
  error_summary: string | null;
  created_at: string;
}

interface WebhookConfigState {
  id: string;
  target_url: string;
  events: WebhookEventType[];
  signing_secret_prefix: string;
  is_active: boolean;
  consecutive_failures: number;
  circuit_open_until: string | null;
  circuit_open: boolean;
  last_status_code: number | null;
  last_error: string | null;
  last_delivered_at: string | null;
}

interface SellerEventWebhookCardProps {
  getHeaders: () => Record<string, string>;
}

export const SellerEventWebhookCard: React.FC<SellerEventWebhookCardProps> = ({ getHeaders }) => {
  const { t } = useLanguage();

  const [config, setConfig] = useState<WebhookConfigState | null>(null);
  const [logs, setLogs] = useState<WebhookLogItem[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [targetUrl, setTargetUrl] = useState<string>('');
  const [selectedEvents, setSelectedEvents] = useState<WebhookEventType[]>(['order.paid']);
  const [isActive, setIsActive] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testing, setTesting] = useState<boolean>(false);
  const [deleting, setDeleting] = useState<boolean>(false);
  const [oneTimeSecret, setOneTimeSecret] = useState<string | null>(null);
  const [copiedSecret, setCopiedSecret] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadWebhook = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/event-webhook?logs_limit=10', {
        headers: getHeaders(),
        cache: 'no-store',
      });
      const data: any = await res.json().catch(() => ({}));
      if (data.success) {
        const wh: WebhookConfigState | null = data.webhook || null;
        setConfig(wh);
        setLogs(Array.isArray(data.logs) ? data.logs.slice(0, 10) : []);
        if (wh) {
          setTargetUrl(wh.target_url || '');
          setSelectedEvents(
            Array.isArray(wh.events) && wh.events.length > 0 ? (wh.events as WebhookEventType[]) : ['order.paid']
          );
          setIsActive(Boolean(wh.is_active));
        }
      }
    } catch {
      // keep UI resilient
    } finally {
      setLoading(false);
    }
  }, [getHeaders]);

  useEffect(() => {
    void loadWebhook();
    return () => {
      setOneTimeSecret(null);
    };
  }, [loadWebhook]);

  const toggleEvent = (ev: WebhookEventType) => {
    setSelectedEvents((prev) => (prev.includes(ev) ? prev.filter((item) => item !== ev) : [...prev, ev]));
  };

  const copySecretText = async (secret: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(secret);
      } else {
        const ta = document.createElement('textarea');
        ta.value = secret;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    } catch {}
  };

  const handleSave = async (rotateSecret = false) => {
    setStatusMsg(null);
    if (selectedEvents.length === 0) {
      setStatusMsg({ type: 'error', text: t('sellerEventWebhook.selectEventErr') });
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/seller/event-webhook', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({
          target_url: targetUrl.trim(),
          events: selectedEvents,
          is_active: isActive,
          rotate_secret: rotateSecret,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setConfig(data.webhook || null);
        if (Array.isArray(data.logs)) setLogs(data.logs.slice(0, 10));
        if (typeof data.signing_secret === 'string' && data.signing_secret) {
          setOneTimeSecret(data.signing_secret);
          setCopiedSecret(false);
        }
        setStatusMsg({ type: 'success', text: t('sellerEventWebhook.savedMsg') });
      } else {
        setStatusMsg({ type: 'error', text: data.error || t('common.error') });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: String(err?.message || err) });
    } finally {
      setSaving(false);
    }
  };

  const handleTest = async () => {
    setStatusMsg(null);
    setTesting(true);
    try {
      const res = await fetch('/api/seller/event-webhook', {
        method: 'POST',
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (data.webhook) setConfig(data.webhook);
      if (Array.isArray(data.logs)) setLogs(data.logs.slice(0, 10));
      const tr = data.test_result;
      if (data.success && tr?.delivered) {
        setStatusMsg({
          type: 'success',
          text: t('sellerEventWebhook.testSuccessMsg', {
            status: tr.httpStatus ?? 200,
            ms: tr.durationMs ?? 0,
          }),
        });
      } else {
        setStatusMsg({
          type: 'error',
          text: t('sellerEventWebhook.testFailMsg', {
            error: tr?.error || data.error || 'HTTP_ERROR',
          }),
        });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: String(err?.message || err) });
    } finally {
      setTesting(false);
    }
  };

  const handleDelete = async () => {
    const ok = await appConfirm(t('sellerEventWebhook.deleteConfirm'), { tone: 'danger' });
    if (!ok) return;
    setDeleting(true);
    setStatusMsg(null);
    try {
      const res = await fetch('/api/seller/event-webhook', {
        method: 'DELETE',
        headers: getHeaders(),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        setConfig(null);
        setTargetUrl('');
        setSelectedEvents(['order.paid']);
        setOneTimeSecret(null);
        setStatusMsg({ type: 'success', text: t('sellerEventWebhook.deletedMsg') });
      } else {
        setStatusMsg({ type: 'error', text: data.error || t('common.error') });
      }
    } catch (err: any) {
      setStatusMsg({ type: 'error', text: String(err?.message || err) });
    } finally {
      setDeleting(false);
    }
  };

  const eventLabels: Record<WebhookEventType, string> = {
    'order.paid': t('sellerEventWebhook.eventOrderPaid'),
    'order.disputed': t('sellerEventWebhook.eventOrderDisputed'),
    'stock.low': t('sellerEventWebhook.eventStockLow'),
    'message.received': t('sellerEventWebhook.eventMessageReceived'),
  };

  return (
    <div
      data-testid="seller-event-webhook-card"
      className="p-5 rounded-2xl bg-slate-50 dark:bg-slate-950/50 border border-slate-200 dark:border-slate-800 space-y-4 min-w-0"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-0.5">
          <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Zap className="w-4 h-4 text-primary shrink-0" />
            <span>{t('sellerEventWebhook.title')}</span>
          </h4>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {t('sellerEventWebhook.subtitle')}
          </p>
        </div>
        {Boolean(config?.circuit_open) && (
          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 text-[11px] font-bold">
            <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
            <span>{t('sellerEventWebhook.circuitOpenBadge')}</span>
          </span>
        )}
      </div>

      {statusMsg && (
        <div
          role="status"
          className={`px-3 py-2 rounded-xl text-xs font-medium border ${
            statusMsg.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-500/10 text-emerald-800 dark:text-emerald-200 border-emerald-200 dark:border-emerald-500/30'
              : 'bg-rose-50 dark:bg-rose-500/10 text-rose-800 dark:text-rose-200 border-rose-200 dark:border-rose-500/30'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {oneTimeSecret && (
        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 space-y-2">
          <div className="text-xs font-bold text-amber-900 dark:text-amber-200 flex items-center gap-1.5">
            <Shield className="w-4 h-4 shrink-0" />
            <span>{t('sellerEventWebhook.secretOnceTitle')}</span>
          </div>
          <p className="text-[11px] text-amber-800 dark:text-amber-300">
            {t('sellerEventWebhook.secretOnceDesc')}
          </p>
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 pt-1">
            <input
              type="text"
              readOnly
              value={oneTimeSecret}
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-amber-300 dark:border-amber-500/40 font-mono text-xs text-slate-900 dark:text-emerald-300 select-all"
            />
            <button
              type="button"
              onClick={() => copySecretText(oneTimeSecret)}
              className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              {copiedSecret ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
              <span>{copiedSecret ? t('sellerEventWebhook.copiedBtn') : t('sellerEventWebhook.copySecretBtn')}</span>
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div className="py-4 text-center text-xs text-slate-500 animate-pulse">{t('common.loading')}</div>
      ) : (
        <div className="space-y-3 text-xs">
          <div className="space-y-1">
            <label className="block font-bold text-slate-800 dark:text-slate-200">
              {t('sellerEventWebhook.urlLabel')}
            </label>
            <input
              type="url"
              value={targetUrl}
              onChange={(e) => setTargetUrl(e.target.value)}
              placeholder={t('sellerEventWebhook.urlPlaceholder')}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-white font-mono text-xs focus:outline-none focus:border-primary"
            />
          </div>

          <div className="space-y-1.5">
            <span className="block font-bold text-slate-800 dark:text-slate-200">
              {t('sellerEventWebhook.eventsLabel')}
            </span>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {ALL_WEBHOOK_EVENTS.map((ev) => (
                <label
                  key={ev}
                  className="flex items-center gap-2 p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer hover:border-primary/40"
                >
                  <input
                    type="checkbox"
                    checked={selectedEvents.includes(ev)}
                    onChange={() => toggleEvent(ev)}
                    className="rounded border-slate-300 dark:border-slate-700 text-primary focus:ring-0"
                  />
                  <span className="text-slate-800 dark:text-slate-200 truncate">{eventLabels[ev]}</span>
                </label>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <label className="inline-flex items-center gap-2 cursor-pointer font-semibold text-slate-700 dark:text-slate-300">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="rounded border-slate-300 dark:border-slate-700 text-primary focus:ring-0"
              />
              <span>{t('sellerEventWebhook.activeLabel')}</span>
            </label>
            {config?.signing_secret_prefix && (
              <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                {t('sellerEventWebhook.secretPrefixLabel')}: {config.signing_secret_prefix}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="button"
              data-testid="seller-event-webhook-save-btn"
              disabled={saving || !targetUrl.trim()}
              onClick={() => handleSave(false)}
              className="px-3.5 py-2 rounded-xl bg-primary hover:opacity-95 text-primary-foreground font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
              <span>{saving ? t('sellerEventWebhook.savingBtn') : t('sellerEventWebhook.saveBtn')}</span>
            </button>

            {config && (
              <>
                <button
                  type="button"
                  data-testid="seller-event-webhook-test-btn"
                  disabled={testing}
                  onClick={handleTest}
                  className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 font-bold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {testing ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                  <span>{testing ? t('sellerEventWebhook.testingBtn') : t('sellerEventWebhook.testBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={saving}
                  onClick={() => handleSave(true)}
                  className="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t('sellerEventWebhook.rotateBtn')}</span>
                </button>

                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="ml-auto px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 hover:bg-rose-100 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-semibold text-xs inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>{t('sellerEventWebhook.deleteBtn')}</span>
                </button>
              </>
            )}
          </div>

          {/* Last 10 Delivery Logs */}
          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5 text-primary" />
                <span>{t('sellerEventWebhook.logsTitle')}</span>
              </span>
              <button
                type="button"
                onClick={() => void loadWebhook()}
                className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg hover:bg-slate-200/70 dark:hover:bg-slate-800 text-slate-500 cursor-pointer"
                aria-label={t('common.refresh')}
              >
                <RefreshCw className="w-3.5 h-3.5" />
              </button>
            </div>
            {logs.length === 0 ? (
              <div className="py-3 text-center text-[11px] text-slate-500 dark:text-slate-400 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800">
                {t('sellerEventWebhook.noLogs')}
              </div>
            ) : (
              <div className="space-y-1.5 max-h-56 overflow-y-auto pr-0.5">
                {logs.slice(0, 10).map((lg) => {
                  const isOk = lg.outcome === 'DELIVERED';
                  return (
                    <div
                      key={lg.id}
                      className="px-3 py-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]"
                    >
                      <div className="flex items-center gap-2 min-w-0 flex-wrap">
                        <span
                          className={`px-1.5 py-0.5 rounded font-bold text-[10px] ${
                            isOk
                              ? 'bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-rose-100 dark:bg-rose-500/15 text-rose-700 dark:text-rose-300'
                          }`}
                        >
                          {lg.outcome}
                        </span>
                        <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                          {lg.event_type}
                        </span>
                        {lg.http_status != null && (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            HTTP {lg.http_status}
                          </span>
                        )}
                        {lg.duration_ms != null && (
                          <span className="font-mono text-slate-500 dark:text-slate-400">
                            {lg.duration_ms}ms
                          </span>
                        )}
                        {lg.error_summary && (
                          <span className="text-rose-600 dark:text-rose-400 truncate max-w-[240px]" title={lg.error_summary}>
                            {lg.error_summary}
                          </span>
                        )}
                      </div>
                      <span className="font-mono text-[10px] text-slate-400 shrink-0">
                        {String(lg.created_at || '').slice(0, 19).replace('T', ' ')}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};

export default SellerEventWebhookCard;
