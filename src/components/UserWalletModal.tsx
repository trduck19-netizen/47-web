import React, { useState, useEffect } from 'react';
import { getActiveBrandIdentity } from '../utils/brandRuntime';
import { AccessibleModalShell } from './ui/AccessibleModalShell';
import {
  X,
  Wallet,
  Coins,
  CheckCircle2,
  Sparkles,
  Copy,
  Check,
  ShieldCheck,
  Zap,
  SlidersHorizontal,
  AlertCircle,
  ArrowRight,
  History,
  ArrowDownLeft,
  Clock,
  RefreshCw,
  Receipt,
  Lock,
  LogIn,
  QrCode,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import { dataService } from '../services/dataService';
import { marketingService } from '../services/marketingService';
import { growthService } from '../services/growthService';
import type { UserProfile } from '../types/game';
import { formatCore, formatFullDateTime } from '../utils/textUtils';
import { buildVietQrUrl, generateVietQrDataUrl } from '../utils/vietQrUtils';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getStorefrontLocaleTag, st } from '../i18n/storefrontMultilangText';

interface UserWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  user: UserProfile | null;
  onUpdateUser: (user: UserProfile) => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onOpenAuth?: () => void;
}

const DEFAULT_MIN_TOPUP = 2000;

export const UserWalletModal: React.FC<UserWalletModalProps> = ({
  isOpen,
  onClose,
  user,
  onUpdateUser,
  onShowToast,
  onOpenAuth,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const localeTag = getStorefrontLocaleTag(language);
  const [activeTab, setActiveTab] = useState<'TOPUP' | 'HISTORY'>('TOPUP');
  const [customInput, setCustomInput] = useState<string>('');
  const [isInputFocused, setIsInputFocused] = useState<boolean>(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [sepayConfig, setSepayConfig] = useState(() => dataService.getSePayConfig());
  const MIN_TOPUP = Number(sepayConfig?.minQrAmount || DEFAULT_MIN_TOPUP);
  const [depositHistory, setDepositHistory] = useState<any[]>([]);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  // Stable references to prevent infinite re-render cascades
  const lastKnownBalanceRef = React.useRef(user?.wallet_balance || 0);
  const onUpdateUserRef = React.useRef(onUpdateUser);
  onUpdateUserRef.current = onUpdateUser;

  // Success Notification Popup Card state
  const [successInfo, setSuccessInfo] = useState<{
    amount: number;
    newBalance: number;
    txId?: string;
    timestamp?: string;
  } | null>(null);

  const loadHistory = React.useCallback(() => {
    try {
      const history = dataService.getUserDepositTransactions(user?.id, user?.email);
      setDepositHistory(Array.isArray(history) ? history : []);
    } catch {
      setDepositHistory([]);
    }
  }, [user?.id, user?.email]);

  const prevIsOpenRef = React.useRef(false);

  // Initialize modal state ONLY when freshly opened (prevent re-running when user.wallet_balance updates)
  useEffect(() => {
    const activeOpen = isOpen && platformWalletEnabled;
    if (activeOpen && !prevIsOpenRef.current) {
      setCustomInput('');
      setSepayConfig(dataService.getSePayConfig());
      lastKnownBalanceRef.current = user?.wallet_balance || 0;
      setSuccessInfo(null);
      loadHistory();
    }
    prevIsOpenRef.current = activeOpen;
  }, [isOpen, platformWalletEnabled, loadHistory]);

  // Subscribe to config and deposit history updates
  useEffect(() => {
    if (!isOpen || !platformWalletEnabled) return;
    const unsub = dataService.subscribe(() => {
      setSepayConfig(dataService.getSePayConfig());
      loadHistory();
    });
    return () => unsub();
  }, [isOpen, platformWalletEnabled, loadHistory]);

  // Real-time background listener for SePay Webhook incoming payment & balance sync
  useEffect(() => {
    if (!isOpen || !platformWalletEnabled || !user?.id) return;

    let isMounted = true;

    const checkBalance = async () => {
      try {
        await dataService.refreshCurrentUserBalance();
        if (!isMounted) return;

        const currentUser = dataService.getCurrentUser();
        if (currentUser && currentUser.wallet_balance !== lastKnownBalanceRef.current) {
          const added = currentUser.wallet_balance - lastKnownBalanceRef.current;
          lastKnownBalanceRef.current = currentUser.wallet_balance;
          onUpdateUserRef.current(currentUser);
          loadHistory();
          if (added > 0) {
            triggerSuccessModal(added, currentUser.wallet_balance);
          }
        }
      } catch (err) {
        console.warn('[Wallet] checkBalance error:', err);
      }
    };

    // Initial check on modal open
    checkBalance();

    // Periodic polling every 6 seconds when tab is visible
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible') {
        checkBalance();
      }
    }, 6000);

    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [isOpen, platformWalletEnabled, user?.id, loadHistory]);

  const triggerSuccessModal = (amount: number, newBalance: number) => {
    marketingService.recordRealDeposit(amount, user?.full_name || user?.username || st(language, 'walletMemberDefault'));
    if (user?.id) {
      try {
        growthService.handleDepositCommission(user.id, amount);
      } catch (comErr) {
        console.warn('[UserWalletModal] commission error:', comErr);
      }
    }
    confetti({
      particleCount: 120,
      spread: 100,
      origin: { y: 0.55 },
      colors: ['#10B981', '#6366F1', '#F59E0B', '#38BDF8'],
    });

    setSuccessInfo({
      amount,
      newBalance,
      txId: `MBB_${Date.now().toString().slice(-6)}`,
      timestamp: new Date().toLocaleTimeString(localeTag, {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      }),
    });

    onShowToast(
      st(language, 'walletSuccessToastTitle'),
      st(language, 'walletSuccessToastDesc', { amount: formatCore(amount) }),
      'success'
    );
  };

  const topupAmount = parseInt(customInput.replace(/\D/g, ''), 10) || 0;
  const isBelowMin = customInput !== '' && topupAmount > 0 && topupAmount < MIN_TOPUP;
  const isValidAmount = customInput === '' || topupAmount >= MIN_TOPUP;

  const isLoggedIn = Boolean(user && user.id && !user.id.startsWith('guest_') && user.role !== 'guest');
  const currentBalance = user?.wallet_balance || 0;
  const cleanId = (user?.id || user?.username || 'member').trim();

  const memberCode = (user?.id || user?.username || '').trim();
  const rawPrefix = (sepayConfig?.paymentPrefix || 'UM').trim().replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const prefix = rawPrefix || 'UM';
  const transferContent = `${prefix} ${memberCode}`;

  const rawConfiguredAcc = (sepayConfig?.accountNumber || '').trim();
  const accountNumber =
    rawConfiguredAcc &&
    rawConfiguredAcc !== '10004681879' &&
    rawConfiguredAcc !== '0987654321' &&
    rawConfiguredAcc !== '0900000001' &&
    rawConfiguredAcc !== '0000000000'
      ? rawConfiguredAcc
      : '';
  const rawBankName = accountNumber ? (sepayConfig?.bankName || '').trim() : '';
  const bankAccount = accountNumber ? (sepayConfig?.bankAccount || getActiveBrandIdentity().brandName.toUpperCase()) : '';
  const isPlatformSepayConfigured = Boolean(accountNumber && rawBankName);

  const qrData = React.useMemo(() => buildVietQrUrl({
    accountNumber,
    bankName: rawBankName,
    amount: topupAmount,
    content: transferContent,
    accountName: bankAccount,
  }), [accountNumber, rawBankName, topupAmount, transferContent, bankAccount]);

  const displayBankName = isPlatformSepayConfigured
    ? qrData.bankInfo.name
    : st(language, 'walletNotConfigured');

  // Generate local Base64 VietQR data URL immediately for 0ms render & 100% adblocker immunity
  useEffect(() => {
    let isMounted = true;
    if (isOpen && platformWalletEnabled && isValidAmount && !isBelowMin && isPlatformSepayConfigured) {
      generateVietQrDataUrl({
        accountNumber,
        bankName: rawBankName,
        amount: topupAmount,
        content: transferContent,
      })
        .then((url) => {
          if (isMounted) setQrDataUrl(url);
        })
        .catch((err) => {
          console.warn('[VietQR] Failed to generate local QR data URL, falling back to CDN:', err);
          if (isMounted) setQrDataUrl(qrData.primaryUrl);
        });
    } else {
      setQrDataUrl('');
    }
    return () => {
      isMounted = false;
    };
  }, [isOpen, platformWalletEnabled, isValidAmount, isBelowMin, accountNumber, rawBankName, topupAmount, transferContent, qrData.primaryUrl]);

  if (!isOpen || !platformWalletEnabled) return null;

  const quickAmounts = [
    { core: 2000 },
    { core: 5000 },
    { core: 10000 },
    { core: 20000 },
    { core: 50000 },
    { core: 100000 },
    { core: 200000 },
    { core: 500000 },
    { core: 1000000 },
    { core: 2000000 },
  ];

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
    onShowToast(st(language, 'walletCopiedToastTitle'), text, 'info');
  };

  const handleCustomInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value.replace(/\D/g, '');
    if (!val) {
      setCustomInput('');
      return;
    }
    const num = parseInt(val, 10);
    if (num > 500000000) {
      setCustomInput('500000000');
    } else {
      setCustomInput(num.toString());
    }
  };

  const handleCloseAndWait = () => {
    onClose();
    onShowToast(
      st(language, 'walletVerifyingToastTitle'),
      st(language, 'walletVerifyingToastDesc'),
      'info'
    );
  };

  const totalDeposited = depositHistory
    .filter((t) => t && (t.status === 'COMPLETED' || t.status === 'SUCCESS' || t.status === 'completed'))
    .reduce((sum, t) => sum + Number(t.amount || t.amount_in || t.coreAmount || 0), 0);

  if (typeof document === 'undefined') return null;

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="user-wallet-modal-title"
      backdropTone="dark"
      containerClassName="items-end sm:items-center justify-center p-0 sm:p-4"
      panelClassName="relative w-full max-w-lg bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 border-t sm:border border-slate-200 dark:border-slate-700 rounded-t-[28px] sm:rounded-3xl overflow-hidden shadow-2xl animate-scale-in flex flex-col max-h-[90dvh] sm:max-h-[88dvh]"
    >
        {/* ================= SUCCESS NOTIFICATION OVERLAY CARD ================= */}
        {successInfo ? (
          <div className="relative p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-5 animate-scale-in">
            {/* Top Close Button */}
            <button
              onClick={() => {
                setSuccessInfo(null);
                onClose();
              }}
              className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer transition-all active:scale-95 shadow-md"
              aria-label={t('common.close')}
              title={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>
            <div className="relative">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-3xl bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 flex items-center justify-center ring-8 ring-emerald-500/10 shadow-glow animate-bounce">
                <CheckCircle2 className="w-12 h-12 sm:w-14 sm:h-14" />
              </div>
              <Sparkles className="w-6 h-6 text-amber-600 dark:text-amber-400 absolute -top-1 -right-1 animate-spin" />
            </div>

            <div className="space-y-1.5">
              <span className="text-[11px] font-mono font-bold uppercase tracking-wider bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 px-3 py-1 rounded-full border border-emerald-500/30 inline-flex items-center gap-1.5">
                <Zap className="w-3.5 h-3.5" /> SePay Auto Confirmed
              </span>
              <h2 id="user-wallet-modal-title" className="font-heading font-black text-2xl sm:text-3xl text-slate-900 dark:text-white tracking-tight break-words">
                {st(language, 'walletSuccessHeading')}
              </h2>
              <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                {st(language, 'walletSuccessDesc')}
              </p>
            </div>

            {/* Receipt Card */}
            <div className="w-full rounded-2xl bg-muted/50 border border-border p-4 space-y-3 text-xs">
              <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2">
                <span className="text-muted-foreground">{st(language, 'walletReceivedCoreLabel')}</span>
                <span className="font-display font-black text-xl text-emerald-600 dark:text-emerald-400 font-mono">
                  +{formatCore(successInfo.amount)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{st(language, 'walletNewBalanceLabel')}</span>
                <span className="font-bold text-foreground font-mono text-sm">
                  {formatCore(successInfo.newBalance)}
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{st(language, 'walletRecipientLabel')}</span>
                <span className="font-semibold text-foreground truncate">
                  {user?.displayName || user?.username} ({cleanId})
                </span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">{st(language, 'walletRecordedTimeLabel')}</span>
                <span className="font-mono text-muted-foreground">{successInfo.timestamp}</span>
              </div>
            </div>

            {/* Complete / Continue Button */}
            <button
              onClick={() => {
                setSuccessInfo(null);
                onClose();
              }}
              className="w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-emerald-600 via-teal-600 to-indigo-600 hover:opacity-95 text-white font-display font-bold text-sm shadow-glow-primary transition-all cursor-pointer flex items-center justify-center gap-2 min-w-0"
            >
              <span className="break-words">{st(language, 'walletConfirmContinueBtn')}</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          </div>
        ) : !isLoggedIn ? (
          /* ================= AUTH REQUIRED VIEW ================= */
          <div className="relative p-6 sm:p-8 flex flex-col items-center justify-center text-center space-y-5 animate-scale-in">
            {/* Top Close Button */}
            <button
              onClick={onClose}
              className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 cursor-pointer transition-all active:scale-95"
              aria-label={t('common.close')}
              title={t('common.close')}
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-16 h-16 sm:w-20 sm:h-20 rounded-3xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center border border-amber-500/30 shadow-sm mt-2">
              <Lock className="w-8 h-8 sm:w-10 sm:h-10" />
            </div>

            <div className="space-y-2 max-w-sm">
              <h2 id="user-wallet-modal-title" className="font-heading font-extrabold text-xl sm:text-2xl text-slate-900 dark:text-white break-words">
                {t('authModal.loginRequiredTitle')}
              </h2>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {t('authModal.walletLoginRequiredDesc')}
              </p>
            </div>

            <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3 w-full max-w-xs">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  if (onOpenAuth) onOpenAuth();
                }}
                className="w-full py-3.5 px-3 rounded-2xl bg-gradient-to-r from-primary to-indigo-600 hover:opacity-95 text-white font-bold text-xs shadow-glow-primary cursor-pointer flex items-center justify-center gap-2 min-w-0"
              >
                <LogIn className="w-4 h-4 shrink-0" />
                <span className="break-words">{t('authModal.loginOrRegisterNow')}</span>
              </button>
              <button
                type="button"
                onClick={onClose}
                className="w-full py-3.5 px-3 rounded-2xl bg-muted text-muted-foreground hover:text-foreground text-xs font-semibold cursor-pointer border border-border min-w-0 break-words"
              >
                {t('authModal.later')}
              </button>
            </div>
          </div>
        ) : (
          /* ================= MAIN INTERFACE: TOPUP & HISTORY ================= */
          <>
            {/* Header - Fixed at top */}
            <div className="p-3.5 sm:p-5 border-b border-border/70 bg-card/95 backdrop-blur-md shrink-0 sticky top-0 z-20 space-y-3">
              {/* Mobile Sheet Indicator */}
              <div className="w-12 h-1.5 bg-slate-600/60 rounded-full mx-auto mb-1 sm:hidden shrink-0" />

              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <div className="p-2 sm:p-2.5 rounded-xl bg-primary/20 text-primary-light shrink-0">
                    <Coins className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 id="user-wallet-modal-title" className="font-heading font-bold text-base sm:text-lg text-slate-900 dark:text-white flex items-center gap-1.5 flex-wrap">
                      <span className="break-words">{st(language, 'walletHeaderTitle')}</span>
                      <span className="text-[10px] font-mono font-bold bg-primary/15 text-primary-light px-2 py-0.5 rounded-full border border-primary/30 shrink-0">
                        {st(language, 'walletAuto247')}
                      </span>
                    </h2>
                    <p className="text-xs text-muted-foreground truncate">
                      {st(language, 'walletAccountLabel')} <strong className="text-foreground">{user?.displayName || user?.username || st(language, 'walletGuestDefault')}</strong> (ID: {cleanId})
                    </p>
                  </div>
                </div>
                {/* Close Button */}
                <button
                  onClick={onClose}
                  className="p-2 sm:p-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white border border-slate-700 hover:border-slate-600 shadow-md cursor-pointer transition-all active:scale-90 flex items-center justify-center shrink-0"
                  aria-label={t('common.close')}
                  title={t('common.close')}
                >
                  <X className="w-5 h-5 text-white" />
                </button>
              </div>

              {/* Tab Switcher */}
              <div className="grid grid-cols-2 gap-1.5 p-1 bg-muted/70 rounded-2xl border border-border">
                <button
                  type="button"
                  onClick={() => setActiveTab('TOPUP')}
                  className={`py-2 px-2 sm:px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer min-w-0 ${
                    activeTab === 'TOPUP'
                      ? 'bg-card text-foreground shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Zap className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'TOPUP' ? 'text-teal-400' : ''}`} />
                  <span className="truncate">{st(language, 'walletTabTopup')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setActiveTab('HISTORY');
                    loadHistory();
                  }}
                  className={`py-2 px-2 sm:px-3 rounded-xl text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer min-w-0 ${
                    activeTab === 'HISTORY'
                      ? 'bg-card text-foreground shadow-sm border border-border'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <History className={`w-3.5 h-3.5 shrink-0 ${activeTab === 'HISTORY' ? 'text-amber-600 dark:text-amber-400' : ''}`} />
                  <span className="truncate">{st(language, 'walletTabHistory')}</span>
                  {depositHistory.length > 0 && (
                    <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-full bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 font-bold shrink-0">
                      {depositHistory.length}
                    </span>
                  )}
                </button>
              </div>
            </div>

            {/* Modal Body */}
            <div className="flex-1 min-h-0 overflow-y-auto touch-pan-y p-4 sm:p-6 space-y-5">
              {activeTab === 'TOPUP' ? (
                /* ================= TAB 1: TOPUP (VIETQR) ================= */
                <div className="space-y-3.5 animate-fade-in">
                  {/* 1. Available Balance Bar */}
                  <div className="flex items-center justify-between gap-2 p-2.5 sm:p-3 rounded-2xl bg-gradient-to-r from-indigo-950/80 via-primary/20 to-slate-900 border border-primary/30 shadow-sm">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-primary/25 text-primary-light flex items-center justify-center border border-primary/30 shrink-0">
                        <Wallet className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <span className="text-[10px] uppercase font-bold text-slate-400 block leading-tight tracking-wider truncate">
                          {st(language, 'walletAvailableBalance')}
                        </span>
                        <div className="font-display font-black text-base sm:text-lg text-white leading-tight flex items-baseline gap-1 truncate">
                          <span>{Number(currentBalance).toLocaleString(localeTag)}</span>
                          <span className="text-xs font-bold text-amber-600 dark:text-amber-400">Core</span>
                        </div>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 rounded-full">
                        ⚡ {st(language, 'walletAuto247')}
                      </span>
                    </div>
                  </div>

                  {/* 2. Quick Amount Presets */}
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold text-foreground flex items-center gap-1.5 min-w-0">
                        <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                        <span className="break-words">{st(language, 'walletSampleAmounts')}</span>
                      </span>
                      <span className="text-[10px] text-muted-foreground shrink-0">
                        {st(language, 'walletMinLabel')} <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400">{formatCurrency(Number(MIN_TOPUP))}</span>
                      </span>
                    </div>

                    {/* Presets Grid */}
                    <div className="grid grid-cols-4 gap-1.5">
                      {quickAmounts.map((amt) => {
                        const isSelected = topupAmount === amt.core;
                        return (
                          <button
                            key={amt.core}
                            type="button"
                            onClick={() => {
                              setCustomInput(amt.core.toString());
                              setIsInputFocused(false);
                            }}
                            className={`py-2 px-1 rounded-xl text-center border transition-all cursor-pointer min-w-0 ${
                              isSelected
                                ? 'bg-primary text-white border-primary shadow-sm font-bold scale-[1.02]'
                                : 'bg-muted/40 hover:bg-muted/70 border-border text-foreground hover:border-slate-600 font-medium'
                            }`}
                          >
                            <span className="font-mono text-xs block leading-tight truncate">
                              +{Number(amt.core).toLocaleString(localeTag)}
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {isBelowMin && (
                      <div className="text-[11px] text-rose-600 dark:text-rose-400 flex items-center gap-1.5 font-medium bg-rose-500/10 border border-rose-500/20 px-2.5 py-1.5 rounded-xl animate-fade-in">
                        <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                        <span>{st(language, 'walletBelowMinWarn', { min: Number(MIN_TOPUP).toLocaleString(localeTag) })}</span>
                      </div>
                    )}
                  </div>

                  {/* 3. QR Code & Transfer Details */}
                  <div className="p-3.5 sm:p-4 rounded-2xl bg-card border border-border space-y-3 shadow-sm">
                    <div className="flex items-center justify-between gap-2 text-xs border-b border-border/50 pb-2">
                      <span className="font-bold text-foreground flex items-center gap-1.5 min-w-0">
                        <QrCode className="w-4 h-4 text-primary-light shrink-0" />
                        <span className="break-words">{st(language, 'walletScanOrTransfer')}</span>
                      </span>
                      {topupAmount > 0 ? (
                        <span className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded-lg border border-emerald-500/20 shrink-0">
                          +{Number(topupAmount).toLocaleString(localeTag)} Core
                        </span>
                      ) : (
                        <span className="text-[11px] font-mono font-medium text-amber-600 dark:text-amber-400 bg-amber-500/10 px-2 py-0.5 rounded-lg border border-amber-500/20 shrink-0">
                          {st(language, 'walletFreeAmount')}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-col sm:flex-row items-center gap-3.5">
                      {/* Dynamic / Static VietQR Image Frame */}
                      <div className="w-36 h-36 sm:w-40 sm:h-40 bg-white rounded-xl p-2 shrink-0 shadow-sm flex items-center justify-center border border-slate-300 dark:border-border">
                        {!isPlatformSepayConfigured ? (
                          <div className="text-center p-2 text-slate-500 text-[10.5px] font-medium flex flex-col items-center justify-center gap-1.5 h-full">
                            <QrCode className="w-6 h-6 text-slate-400" />
                            <span>{st(language, 'walletBankAwaitingSetup')}</span>
                          </div>
                        ) : !isBelowMin ? (
                          qrDataUrl ? (
                            <img
                              src={qrDataUrl}
                              alt={st(language, 'walletQrAlt')}
                              className="w-full h-full object-contain"
                            />
                          ) : (
                            <img
                              src={qrData.primaryUrl}
                              alt={st(language, 'walletQrAlt')}
                              className="w-full h-full object-contain"
                              crossOrigin="anonymous"
                              referrerPolicy="no-referrer"
                              onError={(e) => {
                                const target = e.target as HTMLImageElement;
                                if (qrDataUrl) {
                                   target.src = qrDataUrl;
                                } else if (target.src !== qrData.fallbackUrl) {
                                  target.src = qrData.fallbackUrl;
                                }
                              }}
                            />
                          )
                        ) : (
                          <div className="text-center p-2 text-rose-600 dark:text-rose-400 text-[10.5px] font-medium flex flex-col items-center justify-center gap-1.5 h-full">
                            <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400" />
                            <span>{st(language, 'walletMinShort', { min: Number(MIN_TOPUP).toLocaleString(localeTag) })}</span>
                          </div>
                        )}
                      </div>

                      {/* Bank Transfer Details */}
                      <div className="flex-1 space-y-1.5 text-xs w-full min-w-0">
                        {/* Amount input */}
                        <div
                          className={`flex items-center justify-between gap-1.5 p-1.5 sm:p-2 rounded-xl border transition-all ${
                            isBelowMin
                              ? 'bg-rose-500/10 border-rose-500/40 focus-within:ring-1 focus-within:ring-rose-500/50'
                              : 'bg-muted/40 hover:bg-muted/60 focus-within:bg-card focus-within:ring-1 focus-within:ring-primary/60 border-border'
                          }`}
                        >
                          <label
                            htmlFor="topup-amount-input"
                            className="text-muted-foreground text-[11px] font-medium shrink-0 pl-1 cursor-pointer flex items-center gap-1"
                          >
                            <span>{st(language, 'walletEnterAmountLabel')}</span>
                            <span title={st(language, 'walletEnterAmountTitle')} className="inline-flex">
                              <SlidersHorizontal className="w-3 h-3 text-amber-400/80" aria-hidden="true" />
                            </span>
                          </label>
                          <div className="flex items-center gap-1 min-w-0 flex-1 justify-end">
                            <div className="flex items-center gap-1 min-w-0 max-w-[160px] sm:max-w-[185px]">
                              <input
                                id="topup-amount-input"
                                type="text"
                                inputMode="numeric"
                                pattern="[0-9]*"
                                autoComplete="off"
                                autoCorrect="off"
                                autoCapitalize="off"
                                spellCheck={false}
                                data-gramm="false"
                                value={
                                  isInputFocused
                                    ? customInput
                                    : (customInput ? Number(customInput).toLocaleString(localeTag) : '')
                                }
                                onChange={handleCustomInputChange}
                                onFocus={(e) => {
                                  setIsInputFocused(true);
                                  const target = e.currentTarget;
                                  setTimeout(() => target.select(), 20);
                                }}
                                onClick={(e) => {
                                  const target = e.currentTarget;
                                  if (customInput) {
                                    setTimeout(() => target.select(), 20);
                                  }
                                }}
                                onBlur={() => {
                                  setIsInputFocused(false);
                                }}
                                placeholder={st(language, 'walletEnterAmountPlaceholder')}
                                className={`w-full min-w-0 text-right font-mono font-black text-sm bg-transparent border-0 focus:outline-none focus:ring-0 p-0 ${
                                  isBelowMin ? 'text-rose-600 dark:text-rose-400' : 'text-emerald-600 dark:text-emerald-400'
                                }`}
                                title={st(language, 'walletEnterAmountTitle')}
                              />

                              {customInput && (
                                <button
                                  type="button"
                                  onMouseDown={(e) => e.preventDefault()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setCustomInput('');
                                    const el = document.getElementById('topup-amount-input');
                                    el?.focus();
                                  }}
                                  className="p-0.5 rounded-full text-slate-400 hover:text-white hover:bg-slate-700/60 transition-all cursor-pointer shrink-0"
                                  title={st(language, 'walletClearAmountTitle')}
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              )}

                              <span className="text-[11px] font-bold text-muted-foreground select-none pointer-events-none shrink-0">
                                {t('sfCoreExt.currencyShortUnit')}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() => {
                                if (topupAmount > 0) {
                                  handleCopy(topupAmount.toString(), 'amount');
                                }
                              }}
                              className="text-primary-light hover:underline p-1 cursor-pointer shrink-0"
                              title={st(language, 'walletCopyAmountTitle')}
                            >
                              {copiedKey === 'amount' ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        {/* Transfer Memo */}
                        <div className="flex items-center justify-between gap-1.5 bg-indigo-500/10 border border-indigo-500/30 p-2 rounded-xl min-w-0">
                          <span className="text-indigo-700 dark:text-indigo-300 font-semibold text-[11px] shrink-0">{st(language, 'walletTransferNoteLabel')}</span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-black text-indigo-600 dark:text-indigo-400 bg-indigo-500/20 px-2 py-0.5 rounded tracking-wider text-xs truncate">
                              {transferContent}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(transferContent, 'des')}
                              className="px-2 py-0.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-[10px] flex items-center gap-1 cursor-pointer transition-all shadow-sm shrink-0"
                              title={st(language, 'walletCopyNoteTitle')}
                            >
                              {copiedKey === 'des' ? <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-300" /> : <Copy className="w-3 h-3" />}
                              <span>{copiedKey === 'des' ? st(language, 'walletCopiedShort') : st(language, 'walletCopyBtn')}</span>
                            </button>
                          </div>
                        </div>

                        {/* Account Number */}
                        <div className="flex items-center justify-between gap-1.5 bg-muted/40 p-2 rounded-xl border border-border min-w-0">
                          <span className="text-muted-foreground text-[11px] shrink-0">{st(language, 'walletAccountNumberLabel')}</span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            <span className="font-mono font-bold text-foreground truncate">
                              {isPlatformSepayConfigured ? accountNumber : st(language, 'walletNotConfigured')}
                            </span>
                            {isPlatformSepayConfigured && (
                              <button
                                type="button"
                                onClick={() => handleCopy(accountNumber, 'acc')}
                                className="text-primary-light hover:underline p-0.5 cursor-pointer shrink-0"
                                title={st(language, 'walletCopyAccTitle')}
                              >
                                {copiedKey === 'acc' ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                              </button>
                            )}
                          </div>
                        </div>

                        {/* Bank */}
                        <div className="flex items-center justify-between gap-1.5 bg-muted/40 p-2 rounded-xl border border-border min-w-0">
                          <span className="text-muted-foreground text-[11px] shrink-0">{st(language, 'walletBankLabel')}</span>
                          <span className="font-semibold text-foreground text-[11px] truncate max-w-[180px]" title={displayBankName}>
                            {displayBankName}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* 4. Exact Memo Hint */}
                  <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-[11px] text-amber-300/90 flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                    <span>{st(language, 'walletExactMemoHint')}</span>
                  </div>

                  {/* 5. Close & Wait Button */}
                  <button
                    type="button"
                    onClick={handleCloseAndWait}
                    className="w-full py-2.5 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 border border-slate-200 text-slate-900 dark:bg-slate-800 dark:hover:bg-slate-700 dark:border-slate-700 dark:text-white font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-sm active:scale-95 min-w-0"
                  >
                    <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="break-words">{st(language, 'walletCloseAndWaitBtn')}</span>
                  </button>
                </div>
              ) : (
                /* ================= TAB 2: HISTORY ================= */
                <div className="space-y-4">
                  {/* Summary Bar */}
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-muted/50 border border-border min-w-0">
                      <span className="text-[11px] text-muted-foreground block break-words">{st(language, 'walletTotalTopupsLabel')}</span>
                      <span className="font-display font-black text-lg text-foreground">
                        {depositHistory.filter((t) => t && (t.status === 'COMPLETED' || t.status === 'SUCCESS' || t.status === 'completed')).length}{' '}
                        {st(language, 'walletTimesUnit') && (
                          <span className="text-xs font-normal text-muted-foreground">{st(language, 'walletTimesUnit')}</span>
                        )}
                      </span>
                    </div>

                    <div className="p-3.5 rounded-2xl bg-muted/50 border border-border min-w-0">
                      <span className="text-[11px] text-muted-foreground block break-words">{st(language, 'walletTotalCoreLabel')}</span>
                      <span className="font-display font-black text-lg text-emerald-600 dark:text-emerald-400 font-mono truncate block">
                        +{formatCore(totalDeposited)}
                      </span>
                    </div>
                  </div>

                  {/* History List */}
                  {depositHistory.length === 0 ? (
                    <div className="py-12 px-4 text-center rounded-2xl bg-muted/30 border border-border space-y-3">
                      <div className="w-12 h-12 rounded-2xl bg-muted flex items-center justify-center mx-auto text-muted-foreground/60">
                        <Receipt className="w-6 h-6" />
                      </div>
                      <h4 className="font-heading font-bold text-sm text-foreground">
                        {st(language, 'walletEmptyHistoryTitle')}
                      </h4>
                      <p className="text-xs text-muted-foreground max-w-xs mx-auto">
                        {st(language, 'walletEmptyHistoryDesc')}
                      </p>
                      <button
                        type="button"
                        onClick={() => setActiveTab('TOPUP')}
                        className="px-4 py-2 rounded-xl bg-primary text-white text-xs font-bold hover:bg-primary-hover shadow-glow-primary cursor-pointer transition-all inline-flex items-center gap-1.5"
                      >
                        <Zap className="w-3.5 h-3.5 shrink-0" />
                        <span>{st(language, 'walletTopupNowBtn')}</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground px-1">
                        <span className="truncate">{st(language, 'walletTxListHeading', { count: depositHistory.length })}</span>
                        <button
                          onClick={loadHistory}
                          className="hover:text-foreground flex items-center gap-1 cursor-pointer text-[11px] shrink-0"
                        >
                          <RefreshCw className="w-3 h-3" />
                          <span>{st(language, 'walletRefreshBtn')}</span>
                        </button>
                      </div>

                      {depositHistory.map((tx, idx) => {
                        if (!tx) return null;
                        const isSuccess = tx.status === 'COMPLETED' || tx.status === 'SUCCESS' || tx.status === 'completed';
                        const amount = Number(tx.amount || tx.amount_in || tx.coreAmount || 0);
                        const noteText = tx.note || tx.description || tx.transaction_content || '';
                        const dateText = tx.createdAt || tx.created_at || tx.timestamp || tx.date;

                        return (
                          <div
                            key={tx.id || tx.txId || tx.referenceId || `dep_${idx}`}
                            className="p-3.5 sm:p-4 rounded-2xl bg-muted/40 border border-border hover:border-border/80 transition-all space-y-2.5"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                                <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center border border-emerald-500/30 shrink-0 mt-0.5">
                                  <ArrowDownLeft className="w-4 h-4" />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <span className="font-bold text-xs text-foreground block truncate">
                                    {st(language, 'walletSepayTxTitle')}
                                  </span>
                                  <span className="text-[10px] font-mono text-muted-foreground block truncate">
                                    {st(language, 'walletTxCodePrefix')} {tx.referenceId || tx.txId || tx.id || 'SEPAY'}
                                  </span>
                                </div>
                              </div>

                              <div className="text-right shrink-0">
                                <span className="font-display font-black text-sm text-emerald-600 dark:text-emerald-400 font-mono block">
                                  +{formatCore(amount)}
                                </span>
                                <span
                                  className={`inline-flex items-center gap-1 text-[9px] font-bold px-1.5 py-0.2 rounded-full ${
                                    isSuccess
                                      ? 'text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 border border-emerald-500/20'
                                      : 'text-amber-600 dark:text-amber-400 bg-amber-500/10 border border-amber-500/20'
                                  }`}
                                >
                                  ● {isSuccess ? st(language, 'walletStatusSuccess') : st(language, 'walletStatusProcessing')}
                                </span>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-border/50 flex flex-wrap items-center justify-between text-[10px] text-muted-foreground gap-1">
                              <span className="flex items-center gap-1">
                                <Clock className="w-3 h-3 text-slate-400" />
                                {formatFullDateTime(dateText)}
                              </span>
                              {tx.balanceAfter !== undefined && (
                                <span>
                                  {st(language, 'walletBalanceAfterLabel')} <strong className="text-foreground font-mono">{formatCore(tx.balanceAfter)}</strong>
                                </span>
                              )}
                            </div>

                            {noteText && (
                              <div className="text-[10px] bg-card/60 px-2 py-1 rounded-lg border border-border/60 text-slate-600 dark:text-slate-300 font-mono truncate">
                                {st(language, 'walletTransferNoteLabel')} {noteText}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}
            </div>
          </>
        )}
    </AccessibleModalShell>
  );
};
