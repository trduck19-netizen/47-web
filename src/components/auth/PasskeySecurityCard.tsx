import React, { useCallback, useEffect, useState } from 'react';
import { Fingerprint, Plus, Trash2, RefreshCw } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { isWebAuthnSupported, registerPasskeyFlow, type PasskeyErrorCode } from '../../utils/webauthnClient';

interface PasskeyItem {
  id: string;
  credential_id: string;
  label: string;
  alg: number;
  sign_count: number;
  last_used_at: string | null;
  created_at: string;
}

interface PasskeySecurityCardProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const PasskeySecurityCard: React.FC<PasskeySecurityCardProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const supported = isWebAuthnSupported();
  const [passkeys, setPasskeys] = useState<PasskeyItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [adding, setAdding] = useState(false);
  const [labelInput, setLabelInput] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');

  const getToken = () =>
    (typeof window !== 'undefined' &&
      (localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token'))) ||
    '';

  const loadPasskeys = useCallback(async () => {
    const token = getToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await fetch('/api/auth/passkey/list', {
        headers: { Authorization: `Bearer ${token}` },
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.success && Array.isArray(data.passkeys)) {
        setPasskeys(data.passkeys);
      }
    } catch {
      // ignore transient network errors
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadPasskeys();
  }, [loadPasskeys]);

  const mapRegisterError = (code?: PasskeyErrorCode, fallback?: string): string => {
    switch (code) {
      case 'INVALID_STATE':
        return t('passkeyUi.errAlreadyRegistered');
      case 'ADMIN_FORBIDDEN':
        return t('passkeyUi.errAdminForbidden');
      case 'SECURITY_ERROR':
        return t('passkeyUi.errSecurityContext');
      case 'UNSUPPORTED':
        return t('passkeyUi.unsupported');
      case 'CANCELLED_OR_NOT_FOUND':
        return t('passkeyUi.addError');
      default:
        return fallback || t('passkeyUi.addError');
    }
  };

  const handleRegister = async () => {
    const token = getToken();
    if (!token) return;
    setAdding(true);
    setErrorMsg('');
    try {
      const res = await registerPasskeyFlow(token, labelInput.trim() || 'Passkey');
      if (!res.success) {
        setErrorMsg(mapRegisterError(res.errorCode, res.error));
        return;
      }
      setLabelInput('');
      if (onShowToast) onShowToast(t('passkeyUi.cardTitle'), t('passkeyUi.addedSuccess'), 'success');
      await loadPasskeys();
    } catch {
      setErrorMsg(t('passkeyUi.addError'));
    } finally {
      setAdding(false);
    }
  };

  const handleDelete = async (id: string) => {
    const token = getToken();
    if (!token) return;
    try {
      const res = await fetch(`/api/auth/passkey/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.ok) {
        setConfirmDeleteId(null);
        setPasskeys((prev) => prev.filter((p) => p.id !== id));
        if (onShowToast) onShowToast(t('passkeyUi.cardTitle'), t('passkeyUi.deletedSuccess'), 'success');
      }
    } catch {
      // ignore
    }
  };

  return (
    <div className="p-4 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-start gap-2.5">
          <div className="p-2 rounded-xl bg-indigo-50 dark:bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Fingerprint className="w-5 h-5" />
          </div>
          <div>
            <h4 className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
              {t('passkeyUi.cardTitle')}
            </h4>
            <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5 leading-relaxed">
              {t('passkeyUi.cardDesc')}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void loadPasskeys()}
          className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
          title="Refresh"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {!supported ? (
        <div className="text-[11px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 rounded-xl px-3 py-2">
          {t('passkeyUi.unsupported')}
        </div>
      ) : (
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={labelInput}
            onChange={(e) => setLabelInput(e.target.value)}
            placeholder={t('passkeyUi.labelPlaceholder')}
            maxLength={60}
            className="flex-1 min-w-0 px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white text-xs focus:outline-none focus:border-indigo-500"
          />
          <button
            type="button"
            disabled={adding}
            onClick={() => void handleRegister()}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0"
          >
            {adding ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
            <span>{adding ? t('passkeyUi.addingBtn') : t('passkeyUi.addBtn')}</span>
          </button>
        </div>
      )}

      {errorMsg && (
        <p className="text-[11px] font-semibold text-rose-600 dark:text-rose-400">{errorMsg}</p>
      )}

      {passkeys.length === 0 ? (
        <p className="text-[11px] text-slate-500 dark:text-slate-400 italic">{t('passkeyUi.emptyList')}</p>
      ) : (
        <div className="space-y-1.5">
          {passkeys.map((pk) => (
            <div
              key={pk.id}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-xs"
            >
              <div className="min-w-0">
                <div className="font-bold text-slate-900 dark:text-white truncate">{pk.label}</div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                  {t('passkeyUi.lastUsedLabel')}: {pk.last_used_at ? pk.last_used_at.slice(0, 16).replace('T', ' ') : t('passkeyUi.neverUsed')}
                </div>
              </div>
              {confirmDeleteId === pk.id ? (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleDelete(pk.id)}
                    className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                  >
                    {t('passkeyUi.confirmDeleteBtn')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDeleteId(null)}
                    className="px-2 py-1 rounded-lg border border-slate-300 dark:border-slate-600 text-slate-700 dark:text-slate-300 text-[10px] font-bold cursor-pointer"
                  >
                    {t('passkeyUi.cancelBtn')}
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDeleteId(pk.id)}
                  className="p-1.5 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 cursor-pointer shrink-0"
                  title={t('passkeyUi.deleteBtn')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
