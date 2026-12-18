import React, { useState, useEffect } from 'react';
import {
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
  AlertCircle,
  KeyRound,
} from 'lucide-react';
import { AdminUser } from '../types/adminTypes';
import { adminDataService } from '../services/adminDataService';
import { authService } from '../../services/authService';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { TurnstileWidget } from '../../components/TurnstileWidget';
import { CinematicAuthShell } from '../../components/auth/CinematicAuthShell';

interface AdminLoginGuardProps {
  onLoginSuccess: (user: AdminUser) => void;
  onGoToClientSite: () => void;
  initialErrorMessage?: string;
}

export const AdminLoginGuard: React.FC<AdminLoginGuardProps> = ({
  onLoginSuccess,
  onGoToClientSite,
  initialErrorMessage,
}) => {
  const { t } = useLanguage();
  const { brand } = useBrand();
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState(initialErrorMessage || '');
  const [turnstileToken, setTurnstileToken] = useState('');
  const [isTurnstileEnabled, setIsTurnstileEnabled] = useState<boolean>(false);
  const [turnstileResetTrigger, setTurnstileResetTrigger] = useState(0);

  useEffect(() => {
    fetch('/api/auth/turnstile-config?scope=admin')
      .then((r) => r.json())
      .then((data) => {
        if (data && typeof data.enabled === 'boolean') {
          setIsTurnstileEnabled(data.enabled);
        }
      })
      .catch(() => {
        setIsTurnstileEnabled(false);
      });
  }, []);

  useEffect(() => {
    if (initialErrorMessage) {
      setErrorMessage(initialErrorMessage);
    }
  }, [initialErrorMessage]);
  const [rememberSession, setRememberSession] = useState(true);

  useEffect(() => {
    document.title = t('admShellExt.loginDocTitle', { portalName: brand.adminPortalName });
  }, [t, brand.adminPortalName]);

  useEffect(() => {
    // Check if session token exists
    const token =
      localStorage.getItem('pine_auth_token') ||
      sessionStorage.getItem('pine_auth_token');
    const isAuth =
      localStorage.getItem('pine_admin_authenticated') === 'true' ||
      sessionStorage.getItem('pine_admin_authenticated') === 'true';
    if (isAuth && !token) {
      localStorage.removeItem('pine_admin_authenticated');
      sessionStorage.removeItem('pine_admin_authenticated');
    }
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage('');

    if (!identifier.trim()) {
      setErrorMessage(t('admin.login.errEnterUser'));
      return;
    }

    if (!password) {
      setErrorMessage(t('admin.login.errEnterPass'));
      return;
    }

    if (isTurnstileEnabled === true && !turnstileToken) {
      setErrorMessage(t('admin.login.errTurnstileRequired'));
      return;
    }

    setIsLoading(true);

    try {
      // 1. Authenticate via AuthService (Cloudflare Edge / Local Verification)
      const res = await authService.login({
        identifier: identifier.trim(),
        password,
        rememberMe: rememberSession,
        turnstileToken: turnstileToken || undefined,
        isAdminLogin: true,
      });

      if (res.success && res.user) {
        const roleUpper = String(res.user.role || '').toUpperCase();
        if (roleUpper === 'ADMIN' || roleUpper === 'SUPER_ADMIN') {
          const adminUser: AdminUser = {
            id: res.user.id || 'usr_admin',
            displayName: res.user.displayName || res.user.username || identifier.trim() || 'Admin',
            email: res.user.email || '',
            role: 'SUPER_ADMIN',
            avatar: res.user.avatar_url || '/logo.webp',
            permissions: [
              'ALL_PERMISSIONS',
              'GAMES_MANAGE',
              'FINANCE_LEDGER',
              'SEPAY_WEBHOOK',
              'SECURITY_AUDIT',
            ],
            createdAt: '2026-08-01T00:00:00Z',
          };

          localStorage.setItem('pine_admin_authenticated', 'true');
          sessionStorage.setItem('pine_admin_authenticated', 'true');

          if (res.token) {
            localStorage.setItem('pine_auth_token', res.token);
            sessionStorage.setItem('pine_auth_token', res.token);
          }

          if (res.syncKey) {
            localStorage.setItem('pine_admin_sync_key', res.syncKey);
            sessionStorage.setItem('pine_admin_sync_key', res.syncKey);
          }

          adminDataService.updateCurrentAdminUser(adminUser);
          onLoginSuccess(adminUser);
          return;
        } else {
          setErrorMessage(t('admin.login.errNoAccess'));
        }
      } else {
        setTurnstileResetTrigger((n) => n + 1);
        setErrorMessage(res.message || t('admin.login.errInvalidAuth'));
      }
    } catch {
      setTurnstileResetTrigger((n) => n + 1);
      setErrorMessage(t('admin.login.errGeneric'));
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <CinematicAuthShell
      mode="admin"
      badgeText={t('cinematicAuth.adminGateChip')}
      heading={brand.adminPortalName || t('admin.login.title')}
      subtitle={t('admin.login.subtitle')}
      onPrimaryNavAction={onGoToClientSite}
      primaryNavActionLabel={t('admin.login.backToClient')}
      navLinks={[]}
    >
      <div
        data-testid="admin-login-security-notice"
        className="flex items-start gap-2.5 text-[11px] leading-relaxed font-medium text-white/85 border-l-2 border-l-[var(--brand-accent)] bg-[var(--brand-accent)]/10 rounded-r-lg px-3 py-2 mb-5"
        style={{ wordBreak: 'normal', overflowWrap: 'break-word' }}
      >
        <KeyRound className="w-4 h-4 flex-shrink-0 text-[var(--brand-accent)] mt-0.5" aria-hidden="true" />
        <span>{t('admin.login.securityNotice')}</span>
      </div>

      {errorMessage && (
        <div className="flex items-start gap-2.5 p-3 mb-5 bg-rose-950/60 border border-rose-500/50 text-rose-200 text-xs leading-relaxed">
          <AlertCircle className="w-4 h-4 flex-shrink-0 text-rose-400 mt-0.5" aria-hidden="true" />
          <span>{errorMessage}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label htmlFor="admin-login-identifier" className="cinematic-auth-label">
            {t('admin.login.usernameLabel')}
          </label>
          <div className="relative">
            <User className="w-4 h-4 text-white/50 absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              id="admin-login-identifier"
              type="text"
              autoComplete="username"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder={t('admin.login.usernamePlaceholder')}
              className="cinematic-auth-input"
              required
            />
          </div>
        </div>

        <div>
          <label htmlFor="admin-login-password" className="cinematic-auth-label">
            {t('admin.login.passwordLabel')}
          </label>
          <div className="relative">
            <Lock className="w-4 h-4 text-white/50 absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none" aria-hidden="true" />
            <input
              id="admin-login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder={t('admin.login.passwordPlaceholder')}
              className="cinematic-auth-input pr-12"
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword(!showPassword)}
              aria-label={showPassword ? t('admShellExt.hidePassword') : t('admShellExt.showPassword')}
              aria-pressed={showPassword}
              title={showPassword ? t('admShellExt.hidePassword') : t('admShellExt.showPassword')}
              className="absolute right-0 top-1/2 -translate-y-1/2 min-w-[40px] min-h-[40px] touch-target-44 flex items-center justify-center text-white/60 hover:text-white focus-visible:outline-2 focus-visible:outline-[var(--brand-accent)] transition cursor-pointer"
            >
              {showPassword ? <EyeOff className="w-4 h-4" aria-hidden="true" /> : <Eye className="w-4 h-4" aria-hidden="true" />}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between text-xs py-1">
          <label htmlFor="admin-remember-session" className="flex items-center gap-2 min-h-[36px] text-white/75 cursor-pointer select-none">
            <input
              id="admin-remember-session"
              type="checkbox"
              checked={rememberSession}
              onChange={(e) => setRememberSession(e.target.checked)}
              className="w-4 h-4 border-white/40 bg-transparent accent-[var(--brand-accent)]"
            />
            <span>{t('admin.login.rememberSession')}</span>
          </label>
        </div>

        {isTurnstileEnabled && (
          <TurnstileWidget
            scope="admin"
            theme="dark"
            onTokenChange={setTurnstileToken}
            onEnabledChange={setIsTurnstileEnabled}
            onError={setErrorMessage}
            resetTrigger={turnstileResetTrigger}
          />
        )}

        <button
          type="submit"
          disabled={isLoading || (isTurnstileEnabled === true && !turnstileToken)}
          className="cinematic-auth-primary-btn mt-2"
        >
          {isLoading ? (
            <div className="w-4 h-4 border-2 border-black/30 border-t-black rounded-full animate-spin" />
          ) : (
            <>
              <span>{t('admin.login.submitButton')}</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </>
          )}
        </button>
      </form>
    </CinematicAuthShell>
  );
};
