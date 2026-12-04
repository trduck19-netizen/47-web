import React, { useEffect, useState } from 'react';
import { ShieldCheck, Eye, EyeOff, KeyRound, Lock } from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { apiFetch, setStoredAdminToken } from '../utils/apiClient';

interface AdminLoginGuardProps {
  onAuthenticated: (admin: any) => void;
}

export const AdminLoginGuard: React.FC<AdminLoginGuardProps> = ({ onAuthenticated }) => {
  const { t, language, toggleLanguage } = useLanguage();
  const [statusLoading, setStatusLoading] = useState(true);
  const [needsBootstrap, setNeedsBootstrap] = useState(false);

  const [adminKey, setAdminKey] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    apiFetch('/api/admin/auth/status')
      .then((res) => {
        if (res?.ok) setNeedsBootstrap(Boolean(res.needs_bootstrap));
      })
      .catch(() => {})
      .finally(() => setStatusLoading(false));
  }, []);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/api/admin/auth/bootstrap', {
        method: 'POST',
        extraHeaders: { 'X-Admin-Key': adminKey.trim() },
        body: JSON.stringify({ username, email, displayName, password }),
      });
      // Now login cleanly to get JWT
      const loginRes = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setStoredAdminToken(loginRes.token);
      onAuthenticated(loginRes.admin);
    } catch (err: any) {
      setError(err?.message || t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setError('');
    try {
      const res = await apiFetch('/api/admin/auth/login', {
        method: 'POST',
        body: JSON.stringify({ username, password }),
      });
      setStoredAdminToken(res.token);
      onAuthenticated(res.admin);
    } catch (err: any) {
      setError(err?.message || t('common.error'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-950 px-4 py-10 text-slate-100">
      <div className="w-full max-w-md rounded-3xl border border-slate-800 bg-slate-900 p-7 shadow-2xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-blue-600 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold">{t('admin.portalTitle')}</h1>
              <p className="text-xs text-slate-400">{t('admin.loginSubtitle')}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={toggleLanguage}
            className="rounded-lg border border-slate-700 px-2.5 py-1 text-xs font-bold text-slate-300 hover:bg-slate-800"
          >
            {language.toUpperCase()}
          </button>
        </div>

        {statusLoading ? (
          <div className="py-12 text-center text-sm text-slate-400">{t('common.loading')}</div>
        ) : needsBootstrap ? (
          <form onSubmit={handleBootstrap} className="mt-6 space-y-3.5">
            <div className="rounded-xl border border-amber-800/80 bg-amber-950/40 p-3 text-xs text-amber-200">
              <div className="font-bold">{t('admin.bootstrapTitle')}</div>
              <p className="mt-1 opacity-90">{t('admin.bootstrapDesc')}</p>
            </div>

            <div>
              <label htmlFor="bs-key" className="mb-1 block text-xs font-semibold text-slate-300">
                {t('admin.adminKeyLabel')} *
              </label>
              <input
                id="bs-key"
                type="password"
                required
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label htmlFor="bs-user" className="mb-1 block text-xs font-semibold text-slate-300">
                  {t('admin.usernameLabel')} *
                </label>
                <input
                  id="bs-user"
                  required
                  autoComplete="username"
                  autoCorrect="off"
                  autoCapitalize="none"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white"
                />
              </div>
              <div>
                <label htmlFor="bs-name" className="mb-1 block text-xs font-semibold text-slate-300">
                  {t('admin.displayNameLabel')}
                </label>
                <input
                  id="bs-name"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label htmlFor="bs-email" className="mb-1 block text-xs font-semibold text-slate-300">
                {t('admin.emailLabel')} *
              </label>
              <input
                id="bs-email"
                type="email"
                required
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm text-white"
              />
            </div>

            <div>
              <label htmlFor="bs-pwd" className="mb-1 block text-xs font-semibold text-slate-300">
                {t('admin.passwordLabel')} *
              </label>
              <div className="relative">
                <input
                  id="bs-pwd"
                  type={showPwd ? 'text' : 'password'}
                  required
                  minLength={10}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-10 w-full rounded-xl border border-slate-700 bg-slate-950 pl-3 pr-10 text-sm text-white"
                />
                <button
                  type="button"
                  aria-pressed={showPwd}
                  aria-label="Toggle password"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-white"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-xl bg-red-950/70 p-3 text-xs font-semibold text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <KeyRound className="h-4 w-4" />
              <span>{t('admin.bootstrapBtn')}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={handleLogin} className="mt-6 space-y-4">
            <h2 className="text-base font-bold">{t('admin.loginTitle')}</h2>
            <div>
              <label htmlFor="adm-user" className="mb-1 block text-xs font-semibold text-slate-300">
                {t('admin.usernameLabel')} *
              </label>
              <input
                id="adm-user"
                name="username"
                required
                autoComplete="username"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 text-base text-white"
              />
            </div>

            <div>
              <label htmlFor="adm-pwd" className="mb-1 block text-xs font-semibold text-slate-300">
                {t('admin.passwordLabel')} *
              </label>
              <div className="relative">
                <input
                  id="adm-pwd"
                  name="password"
                  type={showPwd ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="h-11 w-full rounded-xl border border-slate-700 bg-slate-950 pl-3.5 pr-10 text-base text-white"
                />
                <button
                  type="button"
                  aria-pressed={showPwd}
                  aria-label="Toggle password"
                  onClick={() => setShowPwd((v) => !v)}
                  className="absolute right-3 top-3 text-slate-400 hover:text-white"
                >
                  {showPwd ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {error && (
              <div role="alert" className="rounded-xl bg-red-950/70 p-3 text-xs font-semibold text-red-300">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-60"
            >
              <Lock className="h-4 w-4" />
              <span>{t('admin.loginBtn')}</span>
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
