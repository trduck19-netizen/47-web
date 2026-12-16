import React, { useState, useEffect } from 'react';
import {
  User,
  KeyRound,
  Smartphone,
  Save,
  Lock,
  Laptop,
  CheckCircle2,
} from 'lucide-react';
import { StatusBadge } from '../components/ui/StatusBadge';
import { adminDataService } from '../services/adminDataService';
import { AdminUser } from '../types/adminTypes';
import { useLanguage } from '../../context/LanguageContext';

interface ProfileModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
  onUpdateCurrentUser?: (user: AdminUser) => void;
}

export const ProfileModule: React.FC<ProfileModuleProps> = ({
  onShowToast,
  onUpdateCurrentUser,
}) => {
  const { t } = useLanguage();
  const [currentUser, setCurrentUser] = useState<AdminUser | null>(null);

  // Profile Form
  const [displayName, setDisplayName] = useState('');
  const [avatar, setAvatar] = useState('');

  // Password Form
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // 2FA Toggle State
  const [is2FAEnabled, setIs2FAEnabled] = useState(true);

  useEffect(() => {
    const usr = adminDataService.getCurrentAdminUser();
    setCurrentUser(usr);
    if (usr) {
      setDisplayName(usr.displayName);
      setAvatar(usr.avatar || '');
    }
  }, []);

  const handleUpdateProfile = (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      onShowToast(t('admShellExt.errorTitle'), t('admShellExt.profileNameRequired'), 'error');
      return;
    }

    const updated = adminDataService.updateAdminProfile({
      displayName,
      avatar,
    });

    if (updated) {
      setCurrentUser(updated);
      onUpdateCurrentUser?.(updated);
      onShowToast(t('admShellExt.successTitle'), t('admShellExt.profileSaved'), 'success');
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!oldPassword || !newPassword) {
      onShowToast(t('admShellExt.errorTitle'), t('admShellExt.profileEnterPasswords'), 'error');
      return;
    }
    if (newPassword.length < 8) {
      onShowToast(t('admShellExt.errorTitle'), t('admShellExt.profilePasswordMinLen'), 'error');
      return;
    }
    if (newPassword !== confirmPassword) {
      onShowToast(t('admShellExt.errorTitle'), t('admShellExt.profilePasswordMismatch'), 'error');
      return;
    }

    setIsChangingPassword(true);
    try {
      const token =
        localStorage.getItem('pine_auth_token') ||
        sessionStorage.getItem('pine_auth_token');

      if (!token) {
        onShowToast(
          t('admShellExt.sessionExpiredTitle'),
          t('admShellExt.profileSessionExpiredDesc'),
          'error'
        );
        localStorage.removeItem('pine_admin_authenticated');
        sessionStorage.removeItem('pine_admin_authenticated');
        setTimeout(() => window.location.reload(), 1500);
        return;
      }

      // 1. Pre-flight session check strictly on current domain
      const checkRes = await fetch('/api/auth/me', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      });

      if (checkRes.status === 401 || checkRes.status === 403 || !checkRes.ok) {
        onShowToast(
          t('admShellExt.sessionExpiredTitle'),
          t('admShellExt.profileSessionInvalidDesc'),
          'error'
        );
        localStorage.removeItem('pine_admin_authenticated');
        sessionStorage.removeItem('pine_admin_authenticated');
        localStorage.removeItem('pine_auth_token');
        sessionStorage.removeItem('pine_auth_token');
        localStorage.removeItem('pine_auth_user');
        sessionStorage.removeItem('pine_auth_user');
        setTimeout(() => window.location.reload(), 1500);
        return;
      }

      // 2. Execute password change strictly on current domain
      const res = await fetch('/api/auth/me', {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          oldPassword,
          newPassword,
        }),
      });

      const data: any = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        onShowToast(
          t('admShellExt.profilePwChangedTitle'),
          t('admShellExt.profilePwChangedDesc'),
          'success'
        );
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        localStorage.removeItem('pine_admin_authenticated');
        sessionStorage.removeItem('pine_admin_authenticated');
        localStorage.removeItem('pine_auth_token');
        sessionStorage.removeItem('pine_auth_token');
        localStorage.removeItem('pine_auth_user');
        sessionStorage.removeItem('pine_auth_user');
        setTimeout(() => window.location.reload(), 1500);
        return;
      } else {
        onShowToast(
          t('admShellExt.profilePwChangeFailed'),
          data?.message || t('admShellExt.profileWrongCurrentPw'),
          'error'
        );
        if (res.status === 401 || res.status === 403) {
          localStorage.removeItem('pine_admin_authenticated');
          sessionStorage.removeItem('pine_admin_authenticated');
          localStorage.removeItem('pine_auth_token');
          sessionStorage.removeItem('pine_auth_token');
          localStorage.removeItem('pine_auth_user');
          sessionStorage.removeItem('pine_auth_user');
          setTimeout(() => window.location.reload(), 1500);
        }
      }
    } catch (err: any) {
      onShowToast(
        t('admShellExt.connectionErrorTitle'),
        t('admShellExt.profileConnErrorDesc'),
        'error'
      );
    } finally {
      setIsChangingPassword(false);
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200 max-w-4xl mx-auto">
      {/* Profile Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm flex flex-col sm:flex-row items-center gap-5">
        <img
          src={avatar || currentUser?.avatar || 'https://api.dicebear.com/7.x/bottts/svg?seed=Admin'}
          alt="Avatar"
          className="h-20 w-20 rounded-2xl ring-4 ring-indigo-500/20 object-cover"
        />
        <div className="flex-1 text-center sm:text-left">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
            <h3 className="text-lg font-bold text-slate-900 dark:text-white">
              {currentUser?.displayName}
            </h3>
            <StatusBadge status={currentUser?.role || 'SUPER_ADMIN'} size="sm" />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
            {currentUser?.email} • ID: <span className="font-mono">{currentUser?.id}</span>
          </p>
          <div className="mt-3 flex flex-wrap gap-1.5 justify-center sm:justify-start">
            {currentUser?.permissions.map((perm, idx) => (
              <span
                key={idx}
                className="rounded-lg bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300"
              >
                {perm}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
        {/* Form 1: Update Profile Details */}
        <form
          onSubmit={handleUpdateProfile}
          className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <User className="h-4 w-4 text-indigo-600" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('admShellExt.profilePersonalInfoTitle')}
            </h4>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileAdminNameLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileLoginEmailLabel')}
            </label>
            <input
              type="email"
              disabled
              value={currentUser?.email || ''}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 p-2.5 text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-800/40"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileAvatarUrlLabel')}
            </label>
            <input
              type="text"
              value={avatar}
              onChange={(e) => setAvatar(e.target.value)}
              placeholder="https://..."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <Save className="h-4 w-4" />
              <span>{t('admShellExt.profileUpdateBtn')}</span>
            </button>
          </div>
        </form>

        {/* Form 2: Change Password */}
        <form
          onSubmit={handleChangePassword}
          className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4"
        >
          <div className="flex items-center gap-2 border-b border-slate-100 pb-3 dark:border-slate-800">
            <Lock className="h-4 w-4 text-purple-600" />
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('admShellExt.profileChangePwTitle')}
            </h4>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileCurrentPwLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="password"
              required
              value={oldPassword}
              onChange={(e) => setOldPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="current-password"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileNewPwLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder={t('admShellExt.profileNewPwPlaceholder')}
              autoComplete="new-password"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admShellExt.profileConfirmPwLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              autoComplete="new-password"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={isChangingPassword}
              className="inline-flex items-center gap-1.5 rounded-xl bg-purple-600 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-purple-700 disabled:opacity-50 cursor-pointer"
            >
              <KeyRound className="h-4 w-4" />
              <span>{isChangingPassword ? t('admShellExt.profileUpdatingBtn') : t('admShellExt.profileChangePwBtn')}</span>
            </button>
          </div>
        </form>
      </div>

      {/* 2FA & Active Sessions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
              <Smartphone className="h-5 w-5" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('admShellExt.profile2faTitle')}
              </h4>
              <p className="text-xs text-slate-500">
                {t('admShellExt.profile2faDesc')}
              </p>
            </div>
          </div>
          <button
            onClick={() => {
              setIs2FAEnabled((prev) => {
                const next = !prev;
                onShowToast(
                  next ? t('admShellExt.profile2faEnabledTitle') : t('admShellExt.profile2faDisabledTitle'),
                  next ? t('admShellExt.profile2faEnabledDesc') : t('admShellExt.profile2faDisabledDesc'),
                  next ? 'success' : 'info'
                );
                return next;
              });
            }}
            className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all ${
              is2FAEnabled
                ? 'bg-emerald-600 text-white shadow'
                : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {is2FAEnabled ? t('admShellExt.profile2faActiveBtn') : t('admShellExt.profile2faEnableBtn')}
          </button>
        </div>

        <div>
          <h5 className="text-xs font-bold text-slate-700 dark:text-slate-300 uppercase tracking-wider mb-2">
            {t('admShellExt.profileActiveSessionsTitle')}
          </h5>
          <div className="flex items-center justify-between rounded-xl bg-slate-50 p-3.5 dark:bg-slate-800/60 text-xs">
            <div className="flex items-center gap-3">
              <Laptop className="h-5 w-5 text-indigo-600" />
              <div>
                <p className="font-bold text-slate-800 dark:text-slate-200">
                  {typeof navigator !== 'undefined' && /Windows/i.test(navigator.userAgent)
                    ? t('admShellExt.profileBrowserWindows')
                    : typeof navigator !== 'undefined' && /Mac/i.test(navigator.userAgent)
                      ? t('admShellExt.profileBrowserMac')
                      : t('admShellExt.profileBrowserWeb')}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  {t('admShellExt.profileJwtSessionMeta')}
                </p>
              </div>
            </div>
            <span className="flex items-center gap-1 font-semibold text-emerald-600 text-[11px]">
              <CheckCircle2 className="h-3.5 w-3.5" />
              {t('admShellExt.profileSessionActive')}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
