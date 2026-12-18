import React, { useState, useEffect, useRef } from 'react';
import { AccessibleModalShell } from './ui/AccessibleModalShell';
import {
  X,
  User,
  Lock,
  Mail,
  Eye,
  EyeOff,
  CheckCircle2,
  AlertCircle,
  KeyRound,
  RefreshCw,
  Fingerprint,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { authService } from '../services/authService';
import { isWebAuthnSupported, loginWithPasskeyFlow, type PasskeyErrorCode } from '../utils/webauthnClient';
import { calculatePasswordStrength, isValidUsername, isValidEmail } from '../utils/cryptoUtils';
import type { UserProfile } from '../types/game';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getStorefrontLangPrefix } from '../i18n/storefrontMultilangText';
import { CinematicAuthShell } from './auth/CinematicAuthShell';

const ENV_GOOGLE_CLIENT_ID = String(import.meta.env.VITE_GOOGLE_CLIENT_ID || '').trim();
const GOOGLE_CLIENT_ID_SUFFIX = '.apps.googleusercontent.com';
function isValidGoogleClientIdFrontend(id: string): boolean {
  const clean = String(id || '').trim();
  return (
    clean.endsWith(GOOGLE_CLIENT_ID_SUFFIX) &&
    !/\s/.test(clean) &&
    clean.slice(0, -GOOGLE_CLIENT_ID_SUFFIX.length).length >= 4
  );
}

interface AuthModalProps {
  isOpen: boolean;
  onClose: (reason?: 'cancel' | 'success') => void;
  onSuccess: (user: UserProfile) => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
  const { brand } = useBrand();
  const [tab, setTab] = useState<'login' | 'register' | 'forgot'>('login');

  // Login Form
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [showLoginPassword, setShowLoginPassword] = useState(false);

  // Register Form
  const [regUsername, setRegUsername] = useState('');
  const [regDisplayName, setRegDisplayName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regConfirmPassword, setRegConfirmPassword] = useState('');
  const [showRegPassword, setShowRegPassword] = useState(false);
  const [agreeTerms, setAgreeTerms] = useState(true);

  // Forgot Password Form
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotOtp, setForgotOtp] = useState('');
  const [forgotNewPassword, setForgotNewPassword] = useState('');
  const [forgotStep, setForgotStep] = useState<1 | 2>(1);

  // UI States
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Turnstile & Google OAuth runtime configuration states
  const envTurnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
  const [runtimeTurnstileSiteKey, setRuntimeTurnstileSiteKey] = useState<string>('');
  const [runtimeGoogleClientId, setRuntimeGoogleClientId] = useState<string>('');
  const turnstileSiteKey = runtimeTurnstileSiteKey || envTurnstileSiteKey;
  const googleClientId = runtimeGoogleClientId || ENV_GOOGLE_CLIENT_ID;
  const IS_GOOGLE_OAUTH_ENABLED = isValidGoogleClientIdFrontend(googleClientId);
  const [isLoginTurnstileEnabled, setIsLoginTurnstileEnabled] = useState<boolean>(false);
  const [isRegisterTurnstileEnabled, setIsRegisterTurnstileEnabled] = useState<boolean>(false);
  const [loginTurnstileToken, setLoginTurnstileToken] = useState('');
  const [regTurnstileToken, setRegTurnstileToken] = useState('');
  const loginWidgetIdRef = useRef<string | null>(null);
  const regWidgetIdRef = useRef<string | null>(null);
  const [isTurnstileLoaded, setIsTurnstileLoaded] = useState(false);
  const [isTurnstileConfigLoading, setIsTurnstileConfigLoading] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    setIsTurnstileConfigLoading(true);
    fetch('/api/auth/turnstile-config')
      .then((res) => res.json())
      .then((data: any) => {
        if (!active || !data) return;
        if (typeof data.siteKey === 'string' && data.siteKey.trim()) {
          setRuntimeTurnstileSiteKey(data.siteKey.trim());
        }
        if (typeof data.googleClientId === 'string' && data.googleClientId.trim()) {
          setRuntimeGoogleClientId(data.googleClientId.trim());
        }
        if (typeof data.guestLoginEnabled === 'boolean') {
          setIsLoginTurnstileEnabled(data.guestLoginEnabled);
        }
        const regEnabled =
          typeof data.registerEnabled === 'boolean'
            ? data.registerEnabled
            : typeof data.enabled === 'boolean'
              ? data.enabled
              : false;
        setIsRegisterTurnstileEnabled(regEnabled);
      })
      .catch(() => {
        if (active) {
          setIsLoginTurnstileEnabled(false);
          setIsRegisterTurnstileEnabled(false);
        }
      })
      .finally(() => {
        if (active) {
          setIsTurnstileConfigLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [isOpen]);

  useEffect(() => {
    if (isOpen) {
      setErrorMessage(null);
    }
  }, [isOpen, tab]);

  // Load Cloudflare Turnstile script dynamically
  useEffect(() => {
    if (!isOpen || !(isLoginTurnstileEnabled || isRegisterTurnstileEnabled) || !turnstileSiteKey) return;

    if ((window as any).turnstile) {
      setIsTurnstileLoaded(true);
      return;
    }

    const existingScript = document.querySelector('script[src*="challenges.cloudflare.com/turnstile"]');
    if (!existingScript) {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = () => setIsTurnstileLoaded(true);
      script.onerror = () => {
        console.error('[Turnstile] Failed to load SDK');
        setErrorMessage(t('authStrict.k1'));
      };
      document.head.appendChild(script);
    } else {
      const interval = setInterval(() => {
        if ((window as any).turnstile) {
          setIsTurnstileLoaded(true);
          clearInterval(interval);
        }
      }, 200);
      return () => clearInterval(interval);
    }
  }, [isOpen, isLoginTurnstileEnabled, isRegisterTurnstileEnabled, turnstileSiteKey, language]);

  // Load Google Identity Services SDK dynamically (when build-time or runtime Google Client ID is configured)
  useEffect(() => {
    if (!isOpen || !IS_GOOGLE_OAUTH_ENABLED || typeof document === 'undefined') return;
    const scriptId = 'google-jssdk';
    if (!document.getElementById(scriptId)) {
      const script = document.createElement('script');
      script.id = scriptId;
      script.src = 'https://accounts.google.com/gsi/client';
      script.async = true;
      script.defer = true;
      document.head.appendChild(script);
    }
  }, [isOpen, IS_GOOGLE_OAUTH_ENABLED]);

  const googleLoginBtnRef = useRef<HTMLDivElement | null>(null);
  const googleRegBtnRef = useRef<HTMLDivElement | null>(null);
  const errorBannerRef = useRef<HTMLDivElement | null>(null);
  const [isPasskeyLoading, setIsPasskeyLoading] = useState(false);
  const passkeySupported = isWebAuthnSupported();

  useEffect(() => {
    if (errorMessage && errorBannerRef.current) {
      errorBannerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }, [errorMessage]);

  const mapPasskeyLoginError = (code?: PasskeyErrorCode, fallback?: string): string => {
    switch (code) {
      case 'CANCELLED_OR_NOT_FOUND':
        return t('passkeyUi.errCancelledOrEmpty');
      case 'NOT_FOUND_ON_SERVER':
        return t('passkeyUi.errNotFoundOnServer');
      case 'ADMIN_FORBIDDEN':
        return t('passkeyUi.errAdminForbidden');
      case 'SECURITY_ERROR':
        return t('passkeyUi.errSecurityContext');
      case 'UNSUPPORTED':
        return t('passkeyUi.unsupported');
      default:
        return fallback || t('passkeyUi.loginFailed');
    }
  };

  const handlePasskeyLogin = async () => {
    setIsPasskeyLoading(true);
    setErrorMessage(null);
    try {
      const res = await loginWithPasskeyFlow(loginIdentifier.trim() || undefined);
      if (!res.success || !res.token) {
        setErrorMessage(mapPasskeyLoginError(res.errorCode, res.error));
        return;
      }
      const meRes = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${res.token}` },
        credentials: 'same-origin',
      }).catch(() => null);
      const meJson: any = meRes && meRes.ok ? await meRes.json().catch(() => null) : null;
      const memberData = meJson?.member || res.member || {};
      const finalUser: UserProfile = {
        id: String(memberData.id || ''),
        username: String(memberData.username || ''),
        displayName: String(memberData.display_name || memberData.username || ''),
        email: String(memberData.email || ''),
        role: (memberData.role || 'MEMBER') as any,
        avatar_url: memberData.avatar_url,
        wallet_balance: Number(memberData.balance || 0),
        session_token: res.token,
        created_at: memberData.created_at || new Date().toISOString(),
        last_login: new Date().toISOString(),
      };
      authService.saveSession(finalUser, res.token, true);
      onShowToast(t('passkeyUi.loginSuccessTitle'), t('passkeyUi.loginSuccessDesc'), 'success');
      onSuccess(finalUser);
      onClose('success');
    } catch {
      setErrorMessage(t('passkeyUi.errCancelledOrEmpty'));
    } finally {
      setIsPasskeyLoading(false);
    }
  };

  const handleGoogleLogin = async (response: any) => {
    const credential = response?.credential;
    if (!credential) return;

    setIsLoading(true);
    setErrorMessage(null);

    try {
      const res = await authService.loginWithGoogle(credential);
      if (res.success && res.user) {
        onShowToast(t('authStrict.k2'), res.message, 'success');
        onSuccess(res.user);
        onClose('success');
      } else {
        setErrorMessage(res.message || t('authStrict.k3'));
      }
    } catch (err: any) {
      setErrorMessage(err?.message || t('authStrict.k4'));
    } finally {
      setIsLoading(false);
    }
  };

  // Render official Google Identity Services button (works on Safari/Firefox/Incognito where One Tap prompt() is suppressed)
  useEffect(() => {
    if (!isOpen || !IS_GOOGLE_OAUTH_ENABLED || (tab !== 'login' && tab !== 'register')) return;
    let attempts = 0;
    const renderIfReady = () => {
      const gsi = (window as any)?.google?.accounts?.id;
      const targetEl = tab === 'login' ? googleLoginBtnRef.current : googleRegBtnRef.current;
      if (!gsi || !targetEl) return false;
      try {
        gsi.initialize({
          client_id: googleClientId,
          callback: handleGoogleLogin,
        });
        targetEl.innerHTML = '';
        gsi.renderButton(targetEl, {
          theme: 'outline',
          size: 'large',
          shape: 'pill',
          width: Math.min(360, targetEl.clientWidth || 320),
          text: tab === 'login' ? 'signin_with' : 'signup_with',
          locale: language,
        });
        return true;
      } catch {
        return false;
      }
    };
    if (renderIfReady()) return;
    const timer = window.setInterval(() => {
      attempts += 1;
      if (renderIfReady() || attempts >= 15) {
        window.clearInterval(timer);
      }
    }, 300);
    return () => window.clearInterval(timer);
  }, [isOpen, IS_GOOGLE_OAUTH_ENABLED, googleClientId, tab, language]);

  const handleGoogleButtonClick = () => {
    if (typeof window === 'undefined') return;
    if (!IS_GOOGLE_OAUTH_ENABLED) {
      onShowToast(
        t('authStrict.k5'),
        t('authStrict.k6'),
        'info'
      );
      return;
    }

    if ((window as any).google?.accounts?.id) {
      (window as any).google.accounts.id.initialize({
        client_id: googleClientId,
        callback: handleGoogleLogin,
      });
      (window as any).google.accounts.id.prompt();
    }
  };

  // Render Turnstile widget for Login Tab
  useEffect(() => {
    if (!isOpen || !isLoginTurnstileEnabled || !isTurnstileLoaded || !turnstileSiteKey || tab !== 'login') return;

    const timer = setTimeout(() => {
      const container = document.getElementById('turnstile-login-container');
      if (!container || !(window as any).turnstile) return;

      setLoginTurnstileToken('');
      if (loginWidgetIdRef.current) {
        try {
          (window as any).turnstile.remove(loginWidgetIdRef.current);
        } catch {}
        loginWidgetIdRef.current = null;
      }

      try {
        const id = (window as any).turnstile.render('#turnstile-login-container', {
          sitekey: turnstileSiteKey,
          theme: 'auto',
          callback: (token: string) => {
            setLoginTurnstileToken(token);
            setErrorMessage(null);
          },
          'expired-callback': () => {
            setLoginTurnstileToken('');
          },
          'error-callback': () => {
            setLoginTurnstileToken('');
            setErrorMessage(t('authStrict.k7'));
          },
        });
        loginWidgetIdRef.current = id;
      } catch (e) {
        console.error('[Turnstile] Render error login:', e);
      }
    }, 100);

    return () => {
      clearTimeout(timer);
      if (loginWidgetIdRef.current && (window as any).turnstile) {
        try {
          (window as any).turnstile.remove(loginWidgetIdRef.current);
        } catch {}
        loginWidgetIdRef.current = null;
      }
    };
  }, [isOpen, isLoginTurnstileEnabled, isTurnstileLoaded, turnstileSiteKey, tab, language]);

  // Render Turnstile widget for Register Tab
  useEffect(() => {
    if (!isOpen || !isRegisterTurnstileEnabled || !isTurnstileLoaded || !turnstileSiteKey || tab !== 'register') return;

    const timer = setTimeout(() => {
      const container = document.getElementById('turnstile-register-container');
      if (!container || !(window as any).turnstile) return;

      setRegTurnstileToken('');
      if (regWidgetIdRef.current) {
        try {
          (window as any).turnstile.remove(regWidgetIdRef.current);
        } catch {}
        regWidgetIdRef.current = null;
      }

      try {
        const id = (window as any).turnstile.render('#turnstile-register-container', {
          sitekey: turnstileSiteKey,
          theme: 'auto',
          callback: (token: string) => {
            setRegTurnstileToken(token);
            setErrorMessage(null);
          },
          'expired-callback': () => {
            setRegTurnstileToken('');
          },
          'error-callback': () => {
            setRegTurnstileToken('');
            setErrorMessage(t('authStrict.k8'));
          },
        });
        regWidgetIdRef.current = id;
      } catch (e) {
        console.error('[Turnstile] Render error register:', e);
      }
    }, 100);

    return () => {
      clearTimeout(timer);
      if (regWidgetIdRef.current && (window as any).turnstile) {
        try {
          (window as any).turnstile.remove(regWidgetIdRef.current);
        } catch {}
        regWidgetIdRef.current = null;
      }
    };
  }, [isOpen, isRegisterTurnstileEnabled, isTurnstileLoaded, turnstileSiteKey, tab, language]);

  if (!isOpen) return null;

  // Real-time password evaluation
  const passwordStrength = calculatePasswordStrength(tab === 'register' ? regPassword : forgotNewPassword);
  const localizedStrengthLabel =
    passwordStrength.score <= 0
      ? t('auth.strengthVeryWeak')
      : passwordStrength.score === 1
      ? t('auth.strengthWeak')
      : passwordStrength.score === 2
      ? t('auth.strengthMedium')
      : passwordStrength.score === 3
      ? t('auth.strengthStrong')
      : t('auth.strengthMax');
  const isConfirmPasswordMatch = regPassword.length > 0 && regPassword === regConfirmPassword;

  // Handle Login Submit
  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!loginIdentifier.trim()) {
      setErrorMessage(t('authStrict.k9'));
      return;
    }

    if (isTurnstileConfigLoading) {
      setErrorMessage(t('common.loading'));
      return;
    }

    if (isLoginTurnstileEnabled && turnstileSiteKey && !loginTurnstileToken) {
      setErrorMessage(t('authStrict.k10'));
      return;
    }

    setIsLoading(true);
    const res = await authService.login({
      identifier: loginIdentifier,
      password: loginPassword,
      rememberMe,
      turnstileToken: loginTurnstileToken,
    });
    setIsLoading(false);

    if (res.success && res.user) {
      confetti({
        particleCount: 50,
        spread: 60,
        origin: { y: 0.6 },
        colors: ['#6366F1', '#10B981', '#F59E0B'],
      });
      onSuccess(res.user);
      onShowToast(
        t('authStrict.k11'),
        t('authStrict.welcomeBack', { name: res.user.displayName || res.user.username }),
        'success'
      );
      onClose('success');
    } else {
      if (loginWidgetIdRef.current && (window as any).turnstile) {
        try {
          (window as any).turnstile.reset(loginWidgetIdRef.current);
        } catch {}
        setLoginTurnstileToken('');
      }
      setErrorMessage(res.message || t('authStrict.k12'));
    }
  };

  // Handle Register Submit
  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (isTurnstileConfigLoading) {
      setErrorMessage(t('common.loading'));
      return;
    }

    const userCheck = isValidUsername(regUsername);
    if (!userCheck.valid) {
      const cleanUser = regUsername.trim();
      if (cleanUser.length < 3) {
        setErrorMessage(t('auth.usernameTooShort'));
      } else if (cleanUser.length > 25) {
        setErrorMessage(t('auth.usernameTooLong'));
      } else {
        setErrorMessage(t('auth.usernameInvalidChars'));
      }
      return;
    }

    if (!isValidEmail(regEmail)) {
      setErrorMessage(t('authStrict.k14'));
      return;
    }

    if (regPassword.length < 8) {
      setErrorMessage(t('authStrict.k15'));
      return;
    }

    if (regPassword !== regConfirmPassword) {
      setErrorMessage(t('authStrict.k16'));
      return;
    }

    if (!agreeTerms) {
      setErrorMessage(t('authStrict.k17'));
      return;
    }

    if (isRegisterTurnstileEnabled && turnstileSiteKey && !regTurnstileToken) {
      setErrorMessage(t('authStrict.k18'));
      return;
    }

    setIsLoading(true);
    const res = await authService.register({
      username: regUsername,
      displayName: regDisplayName || regUsername,
      email: regEmail,
      password: regPassword,
      turnstileToken: regTurnstileToken,
    });
    setIsLoading(false);

    if (res.success && res.user) {
      confetti({
        particleCount: 60,
        spread: 70,
        origin: { y: 0.6 },
        colors: ['#10B981', '#6366F1', '#F59E0B'],
      });
      onSuccess(res.user);
      onShowToast(
        t('authStrict.k19'),
        t('authStrict.accountActivated', { username: res.user.username }),
        'success'
      );
      onClose('success');
    } else {
      if (regWidgetIdRef.current && (window as any).turnstile) {
        try {
          (window as any).turnstile.reset(regWidgetIdRef.current);
        } catch {}
        setRegTurnstileToken('');
      }
      setErrorMessage(res.message || t('authStrict.k20'));
    }
  };

  // Handle Forgot Password Step 1: Request OTP
  const handleRequestOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!forgotIdentifier.trim()) {
      setErrorMessage(t('authStrict.k21'));
      return;
    }

    setIsLoading(true);
    const res = await authService.requestResetOtp(forgotIdentifier);
    setIsLoading(false);

    if (res.success) {
      setForgotStep(2);
      onShowToast(t('authStrict.k22'), res.message || t('authStrict.k23'), 'info');
    } else {
      setErrorMessage(res.message || t('authStrict.k24'));
    }
  };

  // Handle Forgot Password Step 2: Verify OTP & Reset
  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!forgotOtp.trim()) {
      setErrorMessage(t('authStrict.k25'));
      return;
    }

    if (forgotNewPassword.length < 8) {
      setErrorMessage(t('authStrict.k26'));
      return;
    }

    setIsLoading(true);
    const res = await authService.confirmPasswordReset(forgotIdentifier, forgotOtp, forgotNewPassword);
    setIsLoading(false);

    if (res.success) {
      onShowToast(t('authStrict.k27'), res.message, 'success');
      setTab('login');
      setLoginIdentifier(forgotIdentifier);
      setForgotStep(1);
    } else {
      setErrorMessage(res.message || t('authStrict.k28'));
    }
  };

  if (typeof document === 'undefined') return null;

  const shellHeading =
    tab === 'login'
      ? brand.shortName || brand.brandName || t('authStrict.k29')
      : tab === 'register'
        ? t('authStrict.k30')
        : t('authStrict.k31');

  const shellSubtitle =
    tab === 'login'
      ? t('authStrict.k32')
      : tab === 'register'
        ? t('authStrict.k33')
        : t('authStrict.k34');

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={() => onClose('cancel')}
      labelledBy="auth-modal-title"
      backdropTone="dark"
      containerClassName="p-0 items-stretch justify-stretch animate-fade-in"
      panelClassName="w-full h-dvh max-w-none rounded-none border-0 bg-black overflow-y-auto shadow-none"
    >
      <CinematicAuthShell
        mode="storefront"
        titleId="auth-modal-title"
        badgeText={t('cinematicAuth.memberGateChip')}
        heading={shellHeading}
        subtitle={shellSubtitle}
        compact={tab === 'register'}
        panelAccentMode={tab}
        onClose={() => onClose('cancel')}
        closeLabel={t('authStrict.k35')}
      >
        {/* Sharp-edge Login / Register Tab Switcher */}
        <div className="cinematic-auth-tabs" role="tablist" aria-label={t('authStrict.k29')}>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'login'}
            data-active={tab === 'login' ? 'true' : 'false'}
            onClick={() => {
              setTab('login');
              setErrorMessage(null);
            }}
            className="cinematic-auth-tab"
          >
            {t('authStrict.k37')}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'register'}
            data-active={tab === 'register' ? 'true' : 'false'}
            onClick={() => {
              setTab('register');
              setErrorMessage(null);
            }}
            className="cinematic-auth-tab"
          >
            {t('authStrict.k38')}
          </button>
        </div>

        {/* Error Notification Banner */}
        {errorMessage && (
          <div
            ref={errorBannerRef}
            role="alert"
            aria-live="assertive"
            className="mb-3 p-3 bg-rose-950/75 border border-rose-500/60 text-rose-100 text-xs flex items-start justify-between gap-2 animate-fade-in"
          >
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
              <span className="leading-relaxed">{errorMessage}</span>
            </div>
            <button
              type="button"
              onClick={() => setErrorMessage(null)}
              aria-label={t('authStrict.k35')}
              className="text-white/60 hover:text-rose-300 cursor-pointer shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}

        {/* ==================== TAB 1: LOGIN ==================== */}
        {tab === 'login' && (
          <form onSubmit={handleLoginSubmit} className="space-y-3 animate-fade-in">
            {/* Identifier Input */}
            <div>
              <label htmlFor="storefront-login-identifier" className="cinematic-auth-label">
                {t('authStrict.k39')} <span className="text-[var(--brand-accent)]">*</span>
              </label>
              <div className="relative">
                <User className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-white/55 pointer-events-none" aria-hidden="true" />
                <input
                  id="storefront-login-identifier"
                  type="text"
                  value={loginIdentifier}
                  onChange={(e) => setLoginIdentifier(e.target.value)}
                  placeholder={t('authStrict.k40')}
                  required
                  autoComplete="username webauthn"
                  className="cinematic-auth-input"
                />
              </div>
            </div>

            {/* Password Input */}
            <div>
              <div className="flex items-center justify-between gap-2 mb-1">
                <label htmlFor="storefront-login-password" className="cinematic-auth-label mb-0">
                  {t('authStrict.k41')} <span className="text-[var(--brand-accent)]">*</span>
                </label>
                <button
                  type="button"
                  data-testid="auth-forgot-password-btn"
                  onClick={() => {
                    setTab('forgot');
                    setForgotStep(1);
                    setForgotIdentifier(loginIdentifier);
                    setErrorMessage(null);
                  }}
                  className="text-xs font-mono tracking-wide text-[var(--brand-accent)] hover:underline cursor-pointer"
                >
                  {t('authStrict.forgotPassword')}
                </button>
              </div>
              <div className="relative">
                <Lock className="w-4 h-4 absolute left-1.5 top-1/2 -translate-y-1/2 text-white/50 pointer-events-none" aria-hidden="true" />
                <input
                  id="storefront-login-password"
                  type={showLoginPassword ? 'text' : 'password'}
                  value={loginPassword}
                  onChange={(e) => setLoginPassword(e.target.value)}
                  placeholder={t('authStrict.k42')}
                  required
                  autoComplete="current-password"
                  className="cinematic-auth-input pr-12"
                />
                <button
                  type="button"
                  onClick={() => setShowLoginPassword(!showLoginPassword)}
                  aria-label={t('authStrict.k41')}
                  aria-pressed={showLoginPassword}
                  className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                >
                  {showLoginPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                </button>
              </div>
            </div>

            {/* Remember Me Checkbox */}
            <div className="pt-1">
              <label className="flex items-center gap-2 cursor-pointer select-none text-white/75">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="w-4 h-4 border-white/40 bg-transparent accent-[var(--brand-accent)]"
                />
                <span className="text-xs">{t('authStrict.k43')}</span>
              </label>
            </div>

            {/* Turnstile Security Widget */}
            {isLoginTurnstileEnabled && (turnstileSiteKey ? (
              <div className="flex justify-center my-2 min-h-[65px]">
                <div id="turnstile-login-container"></div>
              </div>
            ) : (
              <div className="p-3 bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs text-center">
                {t('auth.turnstileLoginNotConfigured')}
              </div>
            ))}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || isTurnstileConfigLoading || (isLoginTurnstileEnabled ? (turnstileSiteKey ? !loginTurnstileToken : true) : false)}
              className="cinematic-auth-primary-btn mt-2"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{t('authStrict.k44')}</span>
                </>
              ) : (
                <span>{t('authStrict.k45')}</span>
              )}
            </button>

            {/* Passkey Sign-in Button (WebAuthn) */}
            {passkeySupported && (
              <button
                type="button"
                onClick={() => void handlePasskeyLogin()}
                disabled={isLoading || isPasskeyLoading}
                className="cinematic-auth-secondary-btn"
              >
                {isPasskeyLoading ? (
                  <RefreshCw className="w-4 h-4 animate-spin shrink-0" aria-hidden="true" />
                ) : (
                  <Fingerprint className="w-4 h-4 shrink-0 text-[var(--brand-accent)]" aria-hidden="true" />
                )}
                <span>{isPasskeyLoading ? t('passkeyUi.loginBusy') : t('passkeyUi.loginBtn')}</span>
              </button>
            )}

            {/* Google Sign-in Divider & Button (auto-hidden when VITE_GOOGLE_CLIENT_ID is unset) */}
            {IS_GOOGLE_OAUTH_ENABLED && (
              <>
                <div className="relative my-3 flex items-center justify-center">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/15"></div></div>
                  <div className="relative bg-black/80 px-3 text-[11px] font-mono tracking-widest text-white/55 uppercase">{t('authStrict.k46')}</div>
                </div>

                <div ref={googleLoginBtnRef} className="w-full flex justify-center min-h-[40px]" />

                <button
                  type="button"
                  onClick={handleGoogleButtonClick}
                  disabled={isLoading}
                  className="cinematic-auth-secondary-btn"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>{t('authExtra.continueWithGoogle')}</span>
                </button>
              </>
            )}
          </form>
        )}

        {/* ==================== TAB 2: REGISTER ==================== */}
        {tab === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-2.5 animate-fade-in">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5">
              {/* Username */}
              <div>
                <label htmlFor="storefront-reg-username" className="cinematic-auth-label">
                  {t('authStrict.k47')} <span className="text-[var(--brand-accent)]">*</span>
                </label>
                <div className="relative">
                  <User className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-white/55 pointer-events-none" aria-hidden="true" />
                  <input
                    id="storefront-reg-username"
                    type="text"
                    value={regUsername}
                    onChange={(e) => setRegUsername(e.target.value)}
                    placeholder={t('authStrict.k48')}
                    required
                    autoComplete="username"
                    className="cinematic-auth-input"
                  />
                </div>
              </div>

              {/* Display Name */}
              <div>
                <label htmlFor="storefront-reg-display" className="cinematic-auth-label">
                  {t('authStrict.k49')}
                </label>
                <input
                  id="storefront-reg-display"
                  type="text"
                  value={regDisplayName}
                  onChange={(e) => setRegDisplayName(e.target.value)}
                  placeholder={t('authStrict.k50')}
                  className="cinematic-auth-input cinematic-auth-input-plain"
                />
              </div>
            </div>

            {/* Email */}
            <div>
              <label htmlFor="storefront-reg-email" className="cinematic-auth-label">
                {t('auth.emailLabel')} <span className="text-[var(--brand-accent)]">*</span>
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-white/55 pointer-events-none" aria-hidden="true" />
                <input
                  id="storefront-reg-email"
                  type="email"
                  value={regEmail}
                  onChange={(e) => setRegEmail(e.target.value)}
                  placeholder={t('auth.emailPlaceholder')}
                  required
                  autoComplete="email"
                  className="cinematic-auth-input"
                />
              </div>
            </div>

            {/* Password & Confirm Password (2-column compact desktop grid so submit stays in single viewport) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-2.5">
              <div>
                <label htmlFor="storefront-reg-password" className="cinematic-auth-label">
                  {t('authStrict.k51')} <span className="text-[var(--brand-accent)]">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-white/55 pointer-events-none" aria-hidden="true" />
                  <input
                    id="storefront-reg-password"
                    type={showRegPassword ? 'text' : 'password'}
                    value={regPassword}
                    onChange={(e) => setRegPassword(e.target.value)}
                    placeholder={t('authStrict.k52')}
                    required
                    autoComplete="new-password"
                    className="cinematic-auth-input pr-11"
                  />
                  <button
                    type="button"
                    onClick={() => setShowRegPassword(!showRegPassword)}
                    aria-label={t('authStrict.k51')}
                    aria-pressed={showRegPassword}
                    className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[38px] min-h-[38px] flex items-center justify-center text-white/60 hover:text-white cursor-pointer"
                  >
                    {showRegPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="storefront-reg-confirm" className="cinematic-auth-label">
                  {t('authStrict.k54')} <span className="text-[var(--brand-accent)]">*</span>
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 absolute left-2 top-1/2 -translate-y-1/2 text-white/55 pointer-events-none" aria-hidden="true" />
                  <input
                    id="storefront-reg-confirm"
                    type={showRegPassword ? 'text' : 'password'}
                    value={regConfirmPassword}
                    onChange={(e) => setRegConfirmPassword(e.target.value)}
                    placeholder={t('authStrict.k55')}
                    required
                    autoComplete="new-password"
                    className="cinematic-auth-input pr-9"
                  />
                  {regConfirmPassword && (
                    <div className="absolute right-2 top-1/2 -translate-y-1/2">
                      {isConfirmPasswordMatch ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-400" aria-hidden="true" />
                      )}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Password Strength Meter (shown compactly once typing starts) */}
            {regPassword && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono">
                  <span className="text-white/65">{t('authStrict.k53')}</span>
                  <span className={`font-bold ${passwordStrength.color.split(' ')[1] || 'text-white'}`}>
                    {localizedStrengthLabel}
                  </span>
                </div>
                <div className="w-full h-1 bg-white/15 overflow-hidden">
                  <div
                    className={`h-full ${passwordStrength.color.split(' ')[0]} transition-all duration-300`}
                    style={{ width: passwordStrength.barWidth }}
                  />
                </div>
              </div>
            )}

            {/* Terms Checkbox */}
            <label className="flex items-center gap-2 pt-0.5 cursor-pointer select-none text-white/80">
              <input
                type="checkbox"
                checked={agreeTerms}
                onChange={(e) => setAgreeTerms(e.target.checked)}
                className="w-4 h-4 shrink-0 border-white/40 bg-transparent accent-[var(--brand-accent)]"
              />
              <span className="text-[11px] leading-snug">
                {t('authStrict.k56')}
                <a
                  href={`${getStorefrontLangPrefix(language)}${language === 'vi' ? '/dieu-khoan' : '/terms'}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(e) => e.stopPropagation()}
                  className="font-semibold text-[var(--brand-accent)] hover:underline"
                >
                  {t('authStrict.k57')}
                </a>
                {t('authStrict.k58')}
              </span>
            </label>

            {/* Turnstile Security Widget */}
            {isRegisterTurnstileEnabled && (turnstileSiteKey ? (
              <div className="flex justify-center my-1 min-h-[65px]">
                <div id="turnstile-register-container"></div>
              </div>
            ) : (
              <div className="p-2.5 bg-amber-950/50 border border-amber-500/40 text-amber-200 text-xs text-center">
                {t('auth.turnstileRegisterNotConfigured')}
              </div>
            ))}

            {/* Submit Button */}
            <button
              type="submit"
              disabled={isLoading || isTurnstileConfigLoading || !isConfirmPasswordMatch || !agreeTerms || (isRegisterTurnstileEnabled ? (turnstileSiteKey ? !regTurnstileToken : true) : false)}
              className="cinematic-auth-primary-btn mt-1"
            >
              {isLoading ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>{t('authStrict.k59')}</span>
                </>
              ) : (
                <span>{t('authStrict.k60')}</span>
              )}
            </button>

            {/* Google Sign-in Divider & Button (auto-hidden when VITE_GOOGLE_CLIENT_ID is unset) */}
            {IS_GOOGLE_OAUTH_ENABLED && (
              <>
                <div className="relative my-3 flex items-center justify-center">
                  <div className="absolute inset-0 flex items-center"><div className="w-full border-t border-white/15"></div></div>
                  <div className="relative bg-black/80 px-3 text-[11px] font-mono tracking-widest text-white/55 uppercase">{t('authStrict.k61')}</div>
                </div>

                <div ref={googleRegBtnRef} className="w-full flex justify-center min-h-[40px]" />

                <button
                  type="button"
                  onClick={handleGoogleButtonClick}
                  disabled={isLoading}
                  className="cinematic-auth-secondary-btn"
                >
                  <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                    <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z" />
                    <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z" />
                    <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.06H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.94l2.85-2.22.81-.63z" />
                    <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.06l3.66 2.84c.87-2.6 3.3-4.52 6.16-4.52z" />
                  </svg>
                  <span>{t('authExtra.signUpWithGoogle')}</span>
                </button>
              </>
            )}
          </form>
        )}

        {/* ==================== TAB 3: FORGOT PASSWORD ==================== */}
        {tab === 'forgot' && (
          <div className="space-y-4 animate-fade-in">
            {forgotStep === 1 ? (
              <form onSubmit={handleRequestOtp} className="space-y-4">
                <div className="p-3.5 bg-white/5 border border-white/15 text-xs text-white/75 leading-relaxed">
                  {t('authStrict.k62')}
                </div>

                <div>
                  <label htmlFor="storefront-forgot-identifier" className="cinematic-auth-label">
                    {t('authStrict.k63')} <span className="text-[var(--brand-accent)]">*</span>
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 absolute left-1.5 top-1/2 -translate-y-1/2 text-white/50 pointer-events-none" aria-hidden="true" />
                    <input
                      id="storefront-forgot-identifier"
                      type="text"
                      value={forgotIdentifier}
                      onChange={(e) => setForgotIdentifier(e.target.value)}
                      placeholder={t('authStrict.k64')}
                      required
                      className="cinematic-auth-input"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isLoading}
                  className="cinematic-auth-primary-btn"
                >
                  {isLoading ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>{t('authStrict.k65')}</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" aria-hidden="true" />
                      <span>{t('authStrict.k66')}</span>
                    </>
                  )}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-4">
                <div>
                  <label htmlFor="storefront-forgot-otp" className="cinematic-auth-label">
                    {t('authStrict.k67')} <span className="text-[var(--brand-accent)]">*</span>
                  </label>
                  <input
                    id="storefront-forgot-otp"
                    type="text"
                    value={forgotOtp}
                    onChange={(e) => setForgotOtp(e.target.value)}
                    placeholder={t('authStrict.k68')}
                    required
                    className="cinematic-auth-input cinematic-auth-input-plain font-mono tracking-widest text-center"
                  />
                </div>

                <div>
                  <label htmlFor="storefront-forgot-newpass" className="cinematic-auth-label">
                    {t('authStrict.k69')} <span className="text-[var(--brand-accent)]">*</span>
                  </label>
                  <input
                    id="storefront-forgot-newpass"
                    type="password"
                    value={forgotNewPassword}
                    onChange={(e) => setForgotNewPassword(e.target.value)}
                    placeholder={t('authStrict.k70')}
                    required
                    autoComplete="new-password"
                    className="cinematic-auth-input cinematic-auth-input-plain"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setForgotStep(1)}
                    className="cinematic-auth-secondary-btn !w-auto px-4"
                  >
                    {t('authStrict.k71')}
                  </button>
                  <button
                    type="submit"
                    disabled={isLoading}
                    className="cinematic-auth-primary-btn flex-1"
                  >
                    {isLoading ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                        <span>{t('authStrict.k72')}</span>
                      </>
                    ) : (
                      <span>{t('authStrict.k73')}</span>
                    )}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </CinematicAuthShell>
    </AccessibleModalShell>
  );
};
