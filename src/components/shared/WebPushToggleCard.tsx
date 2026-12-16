import React, { useEffect, useState } from 'react';
import { Bell, BellOff } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) outputArray[i] = rawData.charCodeAt(i);
  return outputArray;
}

function getSessionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
  } catch {
    return '';
  }
}

export const WebPushToggleCard: React.FC = () => {
  const { t } = useLanguage();
  const [supported, setSupported] = useState<boolean>(false);
  const [serverEnabled, setServerEnabled] = useState<boolean>(false);
  const [vapidKey, setVapidKey] = useState<string | null>(null);
  const [subscribed, setSubscribed] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);
  const [statusMsg, setStatusMsg] = useState<string>('');

  useEffect(() => {
    const ok = typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
    setSupported(ok);
    const token = getSessionToken();
    if (!ok || !token) return;

    fetch('/api/user/push-subscriptions/vapid-public-key', {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'same-origin',
    })
      .then((r) => r.json())
      .then((data: any) => {
        if (data?.success) {
          setServerEnabled(Boolean(data.enabled));
          setVapidKey(data.vapidPublicKey || null);
        }
      })
      .catch(() => {});

    navigator.serviceWorker.ready
      .then((reg) => reg.pushManager.getSubscription())
      .then((sub) => setSubscribed(Boolean(sub)))
      .catch(() => {});
  }, []);

  const handleToggle = async () => {
    const token = getSessionToken();
    if (!supported || !token) return;
    setBusy(true);
    setStatusMsg('');
    try {
      const reg = await navigator.serviceWorker.ready;
      if (subscribed) {
        const existing = await reg.pushManager.getSubscription();
        const endpoint = existing?.endpoint || '';
        if (existing) await existing.unsubscribe().catch(() => {});
        await fetch('/api/user/push-subscriptions', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          credentials: 'same-origin',
          body: JSON.stringify({ endpoint }),
        });
        setSubscribed(false);
        setStatusMsg(t('webPush.disabledOk'));
      } else {
        if (!serverEnabled || !vapidKey) {
          setStatusMsg(t('webPush.notConfigured'));
          return;
        }
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') {
          setStatusMsg(t('webPush.permissionDenied'));
          return;
        }
        const sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
        });
        const subJson = sub.toJSON();
        const res = await fetch('/api/user/push-subscriptions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          credentials: 'same-origin',
          body: JSON.stringify({
            endpoint: sub.endpoint,
            keys: subJson.keys || {},
          }),
        });
        if (res.ok) {
          setSubscribed(true);
          setStatusMsg(t('webPush.enabledOk'));
        } else {
          setStatusMsg(t('webPush.enableFailed'));
        }
      }
    } catch {
      setStatusMsg(t('webPush.enableFailed'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="p-3.5 rounded-2xl border border-border bg-card/70 space-y-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {subscribed ? (
            <Bell className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : (
            <BellOff className="w-4 h-4 text-muted-foreground shrink-0" />
          )}
          <span className="font-bold text-foreground truncate">{t('webPush.title')}</span>
        </div>
        <button
          type="button"
          disabled={busy || !supported}
          onClick={handleToggle}
          className={`px-3 py-1 rounded-lg font-bold transition cursor-pointer disabled:opacity-50 ${
            subscribed
              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border border-emerald-500/30'
              : 'bg-primary text-primary-foreground'
          }`}
        >
          {subscribed ? t('webPush.turnOff') : t('webPush.turnOn')}
        </button>
      </div>
      <p className="text-[11px] text-muted-foreground">
        {!supported
          ? t('webPush.unsupported')
          : serverEnabled
            ? t('webPush.subtitle')
            : t('webPush.notConfigured')}
      </p>
      {statusMsg && <p className="text-[11px] font-semibold text-primary">{statusMsg}</p>}
    </div>
  );
};

export default WebPushToggleCard;
