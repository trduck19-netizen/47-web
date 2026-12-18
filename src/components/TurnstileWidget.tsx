import React, { useEffect, useRef, useState } from 'react';
import { useLanguage } from '../context/LanguageContext';
import { normalizeStorefrontLang } from '../i18n/storefrontMultilangText';

const TURNSTILE_LOCALE_MAP: Record<string, string> = {
  en: 'en',
  vi: 'vi',
  zh: 'zh-cn',
  th: 'th',
  ru: 'ru',
  lo: 'auto',
};

interface TurnstileWidgetProps {
  scope?: 'register' | 'admin' | 'guest_login';
  onTokenChange: (token: string) => void;
  onEnabledChange?: (enabled: boolean) => void;
  onError?: (message: string) => void;
  resetTrigger?: number;
  theme?: 'dark' | 'light' | 'auto';
  className?: string;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  scope,
  onTokenChange,
  onEnabledChange,
  onError,
  resetTrigger = 0,
  theme = 'dark',
  className = '',
}) => {
  const { t, language } = useLanguage();
  const turnstileLang = TURNSTILE_LOCALE_MAP[normalizeStorefrontLang(language)] || 'auto';
  const envSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
  const [runtimeSiteKey, setRuntimeSiteKey] = useState<string>('');
  const siteKey = runtimeSiteKey || envSiteKey;
  const loadFailedMsgRef = useRef('');
  loadFailedMsgRef.current = t('sfCoreExt.turnstileLoadFailed');

  const [serverEnabled, setServerEnabled] = useState<boolean | null>(null);
  const [serverSecretConfigured, setServerSecretConfigured] = useState<boolean | null>(null);
  const [sdkReady, setSdkReady] = useState(false);
  const notConfiguredMsgRef = useRef('');
  notConfiguredMsgRef.current = t('authModal.turnstileNotConfigured');
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);

  const onTokenChangeRef = useRef(onTokenChange);
  const onEnabledChangeRef = useRef(onEnabledChange);
  const onErrorRef = useRef(onError);
  onTokenChangeRef.current = onTokenChange;
  onEnabledChangeRef.current = onEnabledChange;
  onErrorRef.current = onError;

  // Query backend flag to check if Turnstile verification is currently active
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);

    const configUrl = scope
      ? `/api/auth/turnstile-config?scope=${encodeURIComponent(scope)}`
      : '/api/auth/turnstile-config';
    fetch(configUrl, { signal: controller.signal })
      .then((res) => res.json())
      .then((data: any) => {
        if (!active) return;
        const nextRuntimeKey = typeof data?.siteKey === 'string' ? data.siteKey.trim() : '';
        if (nextRuntimeKey) {
          setRuntimeSiteKey(nextRuntimeKey);
        }
        const effectiveKey = nextRuntimeKey || envSiteKey;
        const enabled = data && typeof data.enabled === 'boolean' ? data.enabled : Boolean(effectiveKey);
        const secretOk = typeof data?.secretConfigured === 'boolean' ? data.secretConfigured : true;
        setServerEnabled(enabled);
        setServerSecretConfigured(secretOk);
        onEnabledChangeRef.current?.(enabled);
        if (!enabled) {
          onTokenChangeRef.current('');
        } else if (!effectiveKey || !secretOk) {
          onTokenChangeRef.current('');
          onErrorRef.current?.(notConfiguredMsgRef.current);
        }
      })
      .catch(() => {
        if (!active) return;
        setServerEnabled(false);
        onEnabledChangeRef.current?.(false);
      })
      .finally(() => clearTimeout(timer));

    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [envSiteKey, scope]);

  // Load Cloudflare Turnstile SDK only when enabled & siteKey present
  useEffect(() => {
    if (serverEnabled !== true || !siteKey) return;

    if ((window as any).turnstile) {
      setSdkReady(true);
      return;
    }

    const existingScript = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => setSdkReady(true);
      script.onerror = () => {
        onErrorRef.current?.(loadFailedMsgRef.current);
      };
      document.head.appendChild(script);
    } else {
      const interval = setInterval(() => {
        if ((window as any).turnstile) {
          setSdkReady(true);
          clearInterval(interval);
        }
      }, 200);
      return () => clearInterval(interval);
    }
  }, [serverEnabled, siteKey]);

  // Render widget explicitly
  useEffect(() => {
    if (serverEnabled !== true || !sdkReady || !siteKey) return;

    const timer = setTimeout(() => {
      const el = containerRef.current;
      if (!el || !(window as any).turnstile) return;

      onTokenChangeRef.current('');

      if (widgetIdRef.current) {
        try {
          (window as any).turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }

      try {
        const id = (window as any).turnstile.render(el, {
          sitekey: siteKey,
          theme,
          language: turnstileLang,
          callback: (token: string) => {
            onTokenChangeRef.current(token);
          },
          'expired-callback': () => {
            onTokenChangeRef.current('');
          },
          'error-callback': () => {
            onTokenChangeRef.current('');
          },
        });
        widgetIdRef.current = id;
      } catch (err) {
        console.error('[Turnstile] Render error:', err);
      }
    }, 50);

    return () => {
      clearTimeout(timer);
      if (widgetIdRef.current && (window as any).turnstile) {
        try {
          (window as any).turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [serverEnabled, sdkReady, siteKey, theme, turnstileLang]);

  // Reset widget when parent triggers reset
  useEffect(() => {
    if (resetTrigger > 0 && widgetIdRef.current && (window as any).turnstile) {
      try {
        (window as any).turnstile.reset(widgetIdRef.current);
      } catch {}
      onTokenChangeRef.current('');
    }
  }, [resetTrigger]);

  if (serverEnabled !== true) {
    return null;
  }

  if (!siteKey || serverSecretConfigured === false) {
    return (
      <div
        role="alert"
        data-testid="turnstile-misconfigured-banner"
        className={`p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs text-center ${className}`}
      >
        {t('authModal.turnstileNotConfigured')}
      </div>
    );
  }

  return (
    <div className={`flex justify-center my-2 min-h-[65px] ${className}`}>
      <div ref={containerRef} />
    </div>
  );
};
