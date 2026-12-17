import React, { useState, useEffect } from 'react';
import {
  KeyRound,
  ShieldCheck,
  Clock,
  Copy,
  Check,
  RefreshCw,
  Trash2,
  Terminal,
  AlertTriangle,
  Eye,
  EyeOff,
  Sparkles,
  Lock,
} from 'lucide-react';
import { Step2VerificationModal } from './ui/Step2VerificationModal';
import { adminDataService } from '../services/adminDataService';
import { useLanguage } from '../../context/LanguageContext';

interface TemporaryAuditTokenManagerProps {
  onShowToast?: (title: string, message: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export const TemporaryAuditTokenManager: React.FC<TemporaryAuditTokenManagerProps> = ({ onShowToast }) => {
  const { t } = useLanguage();
  const [tokenData, setTokenData] = useState<any | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [selectedHours, setSelectedHours] = useState<number>(2);
  const [isCopied, setIsCopied] = useState(false);
  const [copiedType, setCopiedType] = useState<string | null>(null);
  const [showFullToken, setShowFullToken] = useState(false);

  // Step 2 Verification Modal state
  const [step2Action, setStep2Action] = useState<{
    type: 'GENERATE' | 'REVOKE';
    title: string;
    actionTitle: string;
    details: React.ReactNode;
    confirmText: string;
    variant: 'warning' | 'danger';
  } | null>(null);

  // Fetch current token status
  const loadTokenStatus = async () => {
    setIsLoading(true);
    try {
      const res = await adminDataService.getTemporaryAuditTokenStatus();
      if (res && res.success && res.tokenData) {
        setTokenData(res.tokenData);
      } else {
        setTokenData(null);
      }
    } catch {
      setTokenData(null);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadTokenStatus();
  }, []);

  // Live countdown timer
  useEffect(() => {
    if (!tokenData || tokenData.isExpired || tokenData.isRevoked || tokenData.remainingSeconds <= 0) return;

    const timer = setInterval(() => {
      setTokenData((prev: any) => {
        if (!prev) return null;
        const nextRem = prev.remainingSeconds - 1;
        if (nextRem <= 0) {
          return { ...prev, remainingSeconds: 0, isExpired: true };
        }
        return { ...prev, remainingSeconds: nextRem };
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [tokenData?.token, tokenData?.isExpired, tokenData?.isRevoked]);

  // Format remaining time
  const formatRemainingTime = (totalSeconds: number) => {
    if (totalSeconds <= 0) return t('admGrowthExt.tatExpired');
    const hours = Math.floor(totalSeconds / 3600);
    const mins = Math.floor((totalSeconds % 3600) / 60);
    const secs = totalSeconds % 60;
    if (hours > 0) {
      return t('admGrowthExt.tatTimeHours', { hours, mins, secs });
    }
    return t('admGrowthExt.tatTimeMins', { mins, secs });
  };

  // Copy to clipboard
  const handleCopy = (text: string, type: string = 'token') => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setIsCopied(true);
      setCopiedType(type);
      setTimeout(() => {
        setIsCopied(false);
        setCopiedType(null);
      }, 2500);
      onShowToast?.(
        t('admGrowthExt.tatCopiedTitle'),
        type === 'token' ? t('admGrowthExt.tatCopiedTokenMsg') : t('admGrowthExt.tatCopiedCurlMsg'),
        'success'
      );
    }
  };

  // Trigger Step 2 for Generate / Rotate
  const handleRequestGenerate = () => {
    setStep2Action({
      type: 'GENERATE',
      title: t('admGrowthExt.tatGenStep2Title'),
      actionTitle: t('admGrowthExt.tatGenStep2Action', { hours: selectedHours }),
      details: (
        <div className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
          <p>{t('admGrowthExt.tatGenDetail1Prefix')} <strong>{t('admGrowthExt.tatHoursUnit', { hours: selectedHours })}</strong>.</p>
          <p>{t('admGrowthExt.tatGenDetail2Prefix')} <strong>{t('admGrowthExt.tatReadOnlyBold')}</strong> {t('admGrowthExt.tatGenDetail2Suffix')}</p>
          <p>{t('admGrowthExt.tatGenDetail3')}</p>
          <p className="font-bold text-amber-600 dark:text-amber-400 pt-1">{t('admGrowthExt.tatGenDetail4')}</p>
        </div>
      ),
      confirmText: t('admGrowthExt.tatGenConfirmBtn', { hours: selectedHours }),
      variant: 'warning',
    });
  };

  // Trigger Step 2 for Revoke
  const handleRequestRevoke = () => {
    setStep2Action({
      type: 'REVOKE',
      title: t('admGrowthExt.tatRevokeStep2Title'),
      actionTitle: t('admGrowthExt.tatRevokeStep2Action'),
      details: (
        <div className="space-y-1.5 text-xs text-rose-600 dark:text-rose-400">
          <p>{t('admGrowthExt.tatRevokeDetail1')}</p>
          <p>{t('admGrowthExt.tatRevokeDetail2Prefix')} <strong>401 Unauthorized</strong>.</p>
          <p className="font-bold underline pt-1">{t('admGrowthExt.tatRevokeDetail3')}</p>
        </div>
      ),
      confirmText: t('admGrowthExt.tatRevokeConfirmBtn'),
      variant: 'danger',
    });
  };

  // Handle Step 2 Success callback
  const handleStep2Success = async () => {
    if (!step2Action) return;

    if (step2Action.type === 'GENERATE') {
      setIsLoading(true);
      const res = await adminDataService.generateTemporaryAuditToken(selectedHours);
      setIsLoading(false);
      if (res && res.success && res.tokenData) {
        setTokenData(res.tokenData);
        onShowToast?.(
          t('admGrowthExt.tatGenSuccessTitle'),
          t('admGrowthExt.tatGenSuccessDesc', { hours: selectedHours }),
          'success'
        );
      } else {
        onShowToast?.(t('admGrowthExt.tatFailTitle'), res?.error || t('admGrowthExt.tatGenFailDesc'), 'error');
      }
    } else if (step2Action.type === 'REVOKE') {
      setIsLoading(true);
      const res = await adminDataService.revokeTemporaryAuditToken();
      setIsLoading(false);
      if (res && res.success) {
        setTokenData((prev: any) => (prev ? { ...prev, isRevoked: true, remainingSeconds: 0 } : null));
        onShowToast?.(t('admGrowthExt.tatRevokeSuccessTitle'), t('admGrowthExt.tatRevokeSuccessDesc'), 'success');
      } else {
        onShowToast?.(t('admGrowthExt.tatFailTitle'), res?.error || t('admGrowthExt.tatRevokeFailDesc'), 'error');
      }
    }

    setStep2Action(null);
  };

  const isActive = Boolean(tokenData && !tokenData.isExpired && !tokenData.isRevoked && tokenData.remainingSeconds > 0);

  return (
    <div className="space-y-5">
      {/* Main Container Card */}
      <div className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-border/80 shadow-sm space-y-5">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-border/60">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 flex items-center justify-center text-purple-600 dark:text-purple-400 shrink-0">
              <KeyRound className="w-5 h-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-heading font-bold text-base text-foreground">
                  {t('admGrowthExt.tatHeaderTitle')}
                </h3>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 flex items-center gap-1">
                  <Lock className="w-2.5 h-2.5" />
                  {t('admGrowthExt.tat2faBadge')}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('admGrowthExt.tatHeaderSubtitle')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
            <button
              type="button"
              onClick={loadTokenStatus}
              disabled={isLoading}
              className="p-2 rounded-xl border border-border hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
              title={t('admGrowthExt.tatRefreshTitle')}
            >
              <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* Current Active Token Status */}
        {isActive ? (
          <div className="p-4 sm:p-5 rounded-xl bg-purple-500/10 border border-purple-500/30 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="relative flex h-2.5 w-2.5">
                  <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                  <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500"></span>
                </span>
                <span className="text-xs font-bold text-emerald-600 dark:text-emerald-400 uppercase tracking-wider">
                  {t('admGrowthExt.tatActiveStatus')}
                </span>
              </div>

              {/* Countdown Badge */}
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-lg bg-white dark:bg-card/80 border border-border text-xs font-mono font-bold text-purple-700 dark:text-purple-300">
                <Clock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 animate-pulse" />
                <span>{t('admGrowthExt.tatRemainingLabel', { time: formatRemainingTime(tokenData.remainingSeconds) })}</span>
              </div>
            </div>

            {/* Token String Display */}
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                <span>{t('admGrowthExt.tatTokenLabel')}</span>
                <button
                  type="button"
                  onClick={() => setShowFullToken(!showFullToken)}
                  className="text-[11px] text-primary hover:underline flex items-center gap-1 cursor-pointer"
                >
                  {showFullToken ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
                  <span>{showFullToken ? t('admGrowthExt.tatHideToken') : t('admGrowthExt.tatShowToken')}</span>
                </button>
              </label>

              <div className="flex items-center gap-2">
                <div className="flex-1 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-border font-mono text-xs text-foreground overflow-x-auto select-all">
                  {showFullToken ? tokenData.token : `${tokenData.token.slice(0, 22)}••••••••••••••••••••${tokenData.token.slice(-10)}`}
                </div>
                <button
                  type="button"
                  onClick={() => handleCopy(tokenData.token, 'token')}
                  className="px-3 py-2 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer shrink-0 shadow-sm"
                  title={t('admGrowthExt.tatCopyTokenTitle')}
                >
                  {isCopied && copiedType === 'token' ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{isCopied && copiedType === 'token' ? t('admGrowthExt.tatCopiedShort') : t('admGrowthExt.tatCopyTokenBtn')}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between text-[11px] text-muted-foreground pt-1">
                <span>{t('admGrowthExt.tatExpiresAtLabel')} <strong className="text-foreground">{tokenData.expiresAtVn}</strong></span>
                <span className="text-emerald-600 dark:text-emerald-400">{t('admGrowthExt.tatAutoExpireBadge')}</span>
              </div>
            </div>

            {/* Actions for active token */}
            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-purple-500/20">
              <button
                type="button"
                onClick={handleRequestRevoke}
                className="px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 text-xs font-semibold flex items-center gap-1.5 transition-colors cursor-pointer"
                title={t('admGrowthExt.tatRevokeTitle')}
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{t('admGrowthExt.tatRevokeBtn')}</span>
              </button>

              <div className="text-[11px] text-muted-foreground italic">
                {t('admGrowthExt.tatStep2Note')}
              </div>
            </div>
          </div>
        ) : (
          <div className="p-4 rounded-xl bg-muted/40 border border-border text-center space-y-2">
            <div className="w-10 h-10 rounded-full bg-muted border border-border mx-auto flex items-center justify-center text-muted-foreground">
              <Clock className="w-5 h-5" />
            </div>
            <p className="text-xs font-semibold text-foreground">
              {tokenData?.isRevoked
                ? t('admGrowthExt.tatStatusRevoked')
                : tokenData?.isExpired
                ? t('admGrowthExt.tatStatusExpired')
                : t('admGrowthExt.tatStatusNone')}
            </p>
            <p className="text-[11px] text-muted-foreground max-w-md mx-auto">
              {t('admGrowthExt.tatEmptyHint')}
            </p>
          </div>
        )}

        {/* Form: Select expiration duration & Generate / Rotate token */}
        <div className="p-4 rounded-xl bg-white dark:bg-slate-900 border border-border/80 space-y-3">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-purple-600 dark:text-purple-400" />
            <span className="text-xs font-bold text-foreground">
              {isActive ? t('admGrowthExt.tatFormTitleRotate') : t('admGrowthExt.tatFormTitleCreate')}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-semibold text-muted-foreground">
                {t('admGrowthExt.tatSelectDurationLabel')}
              </label>
              <div className="grid grid-cols-5 gap-1.5">
                {[1, 2, 4, 12, 24].map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    onClick={() => setSelectedHours(hours)}
                    className={`py-1.5 px-2 rounded-lg text-xs font-mono font-bold transition-all cursor-pointer border ${
                      selectedHours === hours
                        ? 'bg-purple-600 border-purple-500 text-white shadow-sm'
                        : 'bg-muted/60 border-border text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    {t('admGrowthExt.tatDurationHours', { hours })}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={handleRequestGenerate}
                disabled={isLoading}
                className="w-full py-2 px-4 rounded-xl bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-all cursor-pointer active:scale-[0.98]"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>{isActive ? t('admGrowthExt.tatRotateBtn', { hours: selectedHours }) : t('admGrowthExt.tatCreateBtn', { hours: selectedHours })}</span>
              </button>
            </div>
          </div>
        </div>

        {/* Sample cURL Commands Box */}
        {isActive && (
          <div className="space-y-2 pt-2 border-t border-border/60">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                <Terminal className="w-3.5 h-3.5 text-cyan-700 dark:text-cyan-400" />
                {t('admGrowthExt.tatCurlTitle')}
              </span>
              <span className="text-[11px] text-muted-foreground font-mono">{t('admGrowthExt.tatReadOnlyTag')}</span>
            </div>

            <div className="space-y-2">
              {[
                {
                  id: 'curl_snapshot',
                  name: t('admGrowthExt.tatCurl1Name'),
                  cmd: `curl -X GET "https://universal-mall-shop.pages.dev/api/crawler/marketing?action=get_metrics_snapshot" \\\n  -H "Authorization: Bearer ${tokenData.token}"`,
                },
                {
                  id: 'curl_sync',
                  name: t('admGrowthExt.tatCurl2Name'),
                  cmd: `curl -X GET "https://universal-mall-shop.pages.dev/api/sync" \\\n  -H "Authorization: Bearer ${tokenData.token}"`,
                },
                {
                  id: 'curl_counters',
                  name: t('admGrowthExt.tatCurl3Name'),
                  cmd: `curl -X GET "https://universal-mall-shop.pages.dev/api/admin/audit-counters" \\\n  -H "Authorization: Bearer ${tokenData.token}"`,
                },
              ].map((item) => (
                <div key={item.id} className="p-2.5 rounded-xl bg-slate-950 text-slate-200 border border-slate-800 text-xs font-mono relative group">
                  <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400 mb-1">
                    <span>{item.name}</span>
                    <button
                      type="button"
                      onClick={() => handleCopy(item.cmd, item.id)}
                      className="text-purple-600 dark:text-purple-400 hover:text-purple-300 flex items-center gap-1 cursor-pointer"
                    >
                      {isCopied && copiedType === item.id ? <Check className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      <span>{isCopied && copiedType === item.id ? t('admGrowthExt.tatCopiedShort') : t('admGrowthExt.tatCopyCmdBtn')}</span>
                    </button>
                  </div>
                  <pre className="text-[11px] whitespace-pre-wrap break-all text-emerald-300">
                    {item.cmd}
                  </pre>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Step 2 Security Verification Modal (2FA Verification Code) */}
      {step2Action && (
        <Step2VerificationModal
          isOpen={Boolean(step2Action)}
          onClose={() => setStep2Action(null)}
          onSuccess={handleStep2Success}
          title={step2Action.title}
          actionTitle={step2Action.actionTitle}
          actionDetails={step2Action.details}
          confirmButtonText={step2Action.confirmText}
          variant={step2Action.variant}
        />
      )}
    </div>
  );
};
