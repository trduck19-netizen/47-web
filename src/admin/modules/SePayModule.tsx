import React, { useState, useEffect } from 'react';
import {
  Zap,
  CheckCircle2,
  Copy,
  Check,
  RefreshCw,
  Play,
  ShieldCheck,
  Radio,
  FileCode,
  KeyRound,
  Eye,
  EyeOff,
  Save,
  QrCode,
  AlertCircle,
  Coins,
  Server,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { FormModal } from '../components/ui/FormModal';
import { Step2VerificationModal } from '../components/ui/Step2VerificationModal';
import { adminDataService } from '../services/adminDataService';
import { SePayConfig, SePayWebhookLog, MemberRecord } from '../types/adminTypes';
import { formatFullDateTime } from '../../utils/textUtils';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import { buildVietQrUrl, normalizeBank } from '../../utils/vietQrUtils';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';

interface SePayModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

const SUPPORTED_BANKS = [
  { code: 'MBBank', labelKey: 'admCommExt.spBankMb' },
  { code: 'VietinBank', labelKey: 'admCommExt.spBankVietin' },
  { code: 'Vietcombank', labelKey: 'admCommExt.spBankVcb' },
  { code: 'Techcombank', labelKey: 'admCommExt.spBankTcb' },
  { code: 'TPBank', labelKey: 'admCommExt.spBankTp' },
  { code: 'VPBank', labelKey: 'admCommExt.spBankVp' },
  { code: 'ACB', labelKey: 'admCommExt.spBankAcb' },
  { code: 'BIDV', labelKey: 'admCommExt.spBankBidv' },
  { code: 'Sacombank', labelKey: 'admCommExt.spBankSacom' },
  { code: 'MSB', labelKey: 'admCommExt.spBankMsb' },
];

export const SePayModule: React.FC<SePayModuleProps> = ({ onShowToast }) => {
  const { language, formatCurrency, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [config, setConfig] = useState<SePayConfig | null>(null);
  const [logs, setLogs] = useState<SePayWebhookLog[]>([]);
  const [members, setMembers] = useState<MemberRecord[]>([]);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasLoaded, setHasLoaded] = useState(false);

  // Configuration Form State
  const [apiKey, setApiKey] = useState('');
  const [showApiKey, setShowApiKey] = useState(false);
  const [bankAccount, setBankAccount] = useState('');
  const [accountNumber, setAccountNumber] = useState('');
  const [bankName, setBankName] = useState('');
  const [paymentPrefix, setPaymentPrefix] = useState('UM');
  const [minQrAmount, setMinQrAmount] = useState(2000);
  const [qrOrderExpiryMinutes, setQrOrderExpiryMinutes] = useState(15);
  const [isSavingConfig, setIsSavingConfig] = useState(false);
  const [isStep2ConfigModalOpen, setIsStep2ConfigModalOpen] = useState(false);
  const [isTestingApiKey, setIsTestingApiKey] = useState(false);
  const [apiTestResult, setApiTestResult] = useState<{ success: boolean; message: string } | null>(null);

  // Webhook Test Simulator State
  const [isTestModalOpen, setIsTestModalOpen] = useState(false);
  const [testMemberId, setTestMemberId] = useState('');
  const [testAmount, setTestAmount] = useState(50000);
  const [testTxId, setTestTxId] = useState('');
  const [isSimulating, setIsSimulating] = useState(false);

  // Manual Credit / Compensation State
  const [isManualCreditModalOpen, setIsManualCreditModalOpen] = useState(false);
  const [manualMemberId, setManualMemberId] = useState('');
  const [manualAmount, setManualAmount] = useState(50000);
  const [manualTxId, setManualTxId] = useState('');
  const [manualNote, setManualNote] = useState('');
  const [isSubmittingCredit, setIsSubmittingCredit] = useState(false);

  useEffect(() => {
    setMembers(adminDataService.getMembers());
    loadSePayData();
  }, []);

  const loadSePayData = async () => {
    setIsLoading(true);
    try {
      await adminDataService.fetchFromCloudflareKV().catch(() => {});
    } catch {}
    setMembers(adminDataService.getMembers());
    const cfg = adminDataService.getSePayConfig();
    setConfig(cfg);
    if (cfg) {
      setApiKey(cfg.apiKey || '');
      setBankAccount(cfg.bankAccount || '');
      setAccountNumber(
        cfg.accountNumber && cfg.accountNumber !== '0987654321' && cfg.accountNumber !== '10004681879'
          ? cfg.accountNumber
          : ''
      );
      setBankName(cfg.bankName || '');
      setPaymentPrefix(cfg.paymentPrefix || 'UM');
      setMinQrAmount((cfg as any).minQrAmount || 2000);
      setQrOrderExpiryMinutes((cfg as any).qrOrderExpiryMinutes || 15);
    }
    const l = adminDataService.getSePayLogs();
    setLogs(l);
    setHasLoaded(true);
    setIsLoading(false);
  };

  const handleCopy = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1500);
    onShowToast(t('admCommExt.spCopiedToClipboard'), text, 'info');
  };

  const handleSaveConfig = (e: React.FormEvent) => {
    e.preventDefault();

    const isClearingAll = !apiKey.trim() && !accountNumber.trim() && !bankAccount.trim();
    if (!isClearingAll) {
      if (!bankName.trim()) {
        onShowToast(t('admCommExt.spErrMissingBankTitle'), t('admCommExt.spErrMissingBankDesc'), 'error');
        return;
      }
      if (!accountNumber.trim()) {
        onShowToast(t('admCommExt.spErrMissingAcctTitle'), t('admCommExt.spErrMissingAcctDesc'), 'error');
        return;
      }
      if (!bankAccount.trim()) {
        onShowToast(t('admCommExt.spErrMissingHolderTitle'), t('admCommExt.spErrMissingHolderDesc'), 'error');
        return;
      }
    }

    // Require Step 2 security verification (2FA) before allowing bank account configuration saves
    setIsStep2ConfigModalOpen(true);
  };

  const handleRequestDisconnect = () => {
    setApiKey('');
    setBankAccount('');
    setAccountNumber('');
    setBankName('');
    setApiTestResult(null);
    setIsStep2ConfigModalOpen(true);
  };

  const executeSaveConfig = async () => {
    setIsSavingConfig(true);

    try {
      const nextApiKey = apiKey.trim();
      const nextAccountNumber = accountNumber.trim();
      const nextBankAccount = bankAccount.trim();
      const nextBankName = bankName.trim();
      const isClearingAll = !nextApiKey && !nextAccountNumber && !nextBankAccount;

      if (isClearingAll) {
        const cleared = await adminDataService.updateSePayConfig({
          clearConfig: true,
          clearApiKey: true,
          apiKey: '',
          bankAccount: '',
          accountNumber: '',
          bankName: '',
          paymentPrefix: paymentPrefix.trim() || 'UM',
          minQrAmount: Number(minQrAmount) > 0 ? Number(minQrAmount) : 2000,
          qrOrderExpiryMinutes: Number(qrOrderExpiryMinutes) > 0 ? Number(qrOrderExpiryMinutes) : 15,
          isConnected: false,
          webhookSecretSet: false,
          autoCreditCoreRatio: 1,
        } as any);
        setConfig(cleared);
        setApiTestResult(null);
        setIsSavingConfig(false);
        onShowToast(
          t('admCommExt.spDisconnectedTitle'),
          t('admCommExt.spDisconnectedDesc'),
          'info'
        );
        return;
      }

      const prevApiKey = (config?.apiKey || '').trim();
      const hasCompleteCredentials = Boolean(nextApiKey && nextBankName && nextAccountNumber && nextBankAccount);
      const nextIsConnected = hasCompleteCredentials
        ? nextApiKey === prevApiKey
          ? Boolean(config?.isConnected || apiTestResult?.success)
          : Boolean(apiTestResult?.success)
        : false;

      const updated = await adminDataService.updateSePayConfig({
        apiKey: nextApiKey,
        clearApiKey: !nextApiKey,
        bankAccount: nextBankAccount,
        accountNumber: nextAccountNumber,
        bankName: nextBankName,
        paymentPrefix: paymentPrefix.trim() || 'UM',
        minQrAmount: Number(minQrAmount) > 0 ? Number(minQrAmount) : 2000,
        qrOrderExpiryMinutes: Number(qrOrderExpiryMinutes) > 0 ? Number(qrOrderExpiryMinutes) : 15,
        isConnected: nextIsConnected,
        webhookSecretSet: Boolean(nextApiKey),
        autoCreditCoreRatio: 1,
      } as any);

      setConfig(updated);
      setIsSavingConfig(false);
      onShowToast(
        t('admCommExt.spSavedTitle'),
        t('admCommExt.spSavedDesc'),
        'success'
      );
    } catch (err: any) {
      setIsSavingConfig(false);
      onShowToast(t('admCommExt.spSaveErrTitle'), err?.message || t('admCommExt.spSyncErrDesc'), 'error');
    }
  };

  const handleTestApiKey = async () => {
    if (!apiKey.trim()) {
      onShowToast(t('admCommExt.spErrMissingKeyTitle'), t('admCommExt.spErrMissingKeyDesc'), 'error');
      return;
    }

    setIsTestingApiKey(true);
    setApiTestResult(null);

    const result = await adminDataService.testSePayApiKey(apiKey);
    setIsTestingApiKey(false);
    setApiTestResult(result);

    if (result.success) {
      onShowToast(
        t('admCommExt.spTestOkTitle'),
        t('admCommExt.spTestOkDesc', { message: result.message }),
        'success'
      );
    } else {
      onShowToast(t('admCommExt.spTestFailTitle'), result.message, 'error');
    }
  };

  const handleOpenSimulator = () => {
    const defaultM = members[0];
    const randTx = 'SEPAY' + Math.floor(100000 + Math.random() * 900000);
    setTestMemberId(defaultM?.id || 'usr-1');
    setTestAmount(50000);
    setTestTxId(randTx);
    setIsTestModalOpen(true);
  };

  const handleSimulateWebhook = (e: React.FormEvent) => {
    e.preventDefault();
    setIsSimulating(true);

    const m = members.find((x) => x.id === testMemberId) || members[0];
    const content = `${paymentPrefix} ${m?.id || 'usr-1'}`;

    setTimeout(() => {
      const log = adminDataService.simulateSePayWebhook({
        transactionId: testTxId,
        amount: testAmount,
        content: content,
        gateway: bankName || 'MBBank',
        accountNumber: accountNumber || '0987654321',
      });

      setIsSimulating(false);
      setIsTestModalOpen(false);

      if (log.status === 'SUCCESS') {
        onShowToast(
          t('admCommExt.spSimOkTitle'),
          t('admCommExt.spSimOkDesc', {
            core: formatCore(testAmount, language),
            vnd: formatCurrencyVND(testAmount, language),
            name: m?.displayName || t('admCommExt.commonCustomer'),
          }),
          'success'
        );
      } else {
        onShowToast(t('admCommExt.spSimFailTitle'), log.errorMessage || t('admCommExt.spSimFailDefault'), 'error');
      }

      loadSePayData();
    }, 600);
  };

  const handleOpenManualCredit = (prefill?: {
    transactionId?: string | number;
    amount?: number;
    content?: string;
    memberId?: string;
  }) => {
    if (prefill) {
      const safeTxId = prefill.transactionId !== undefined && prefill.transactionId !== null
        ? String(prefill.transactionId).trim()
        : `MANUAL_${Date.now()}`;
      setManualTxId(safeTxId);
      setManualAmount(Number(prefill.amount) || 50000);
      setManualNote(
        prefill.content
          ? t('admCommExt.spManualNotePrefill', { txId: safeTxId, content: prefill.content })
          : t('admCommExt.spManualNoteDefault')
      );
      // Auto detect member from prefill
      let foundMember = prefill.memberId
        ? members.find((m) => String(m.id).toLowerCase() === String(prefill.memberId).toLowerCase())
        : null;
      if (!foundMember && prefill.content) {
        const cLower = String(prefill.content).toLowerCase();
        foundMember = members.find(
          (m) =>
            (m.id && cLower.includes(String(m.id).toLowerCase())) ||
            (m.username && cLower.includes(String(m.username).toLowerCase())) ||
            (m.email && cLower.includes(String(m.email).toLowerCase()))
        ) || null;
      }
      setManualMemberId(foundMember?.id || members[0]?.id || '');
    } else {
      setManualTxId(`MANUAL_${Date.now()}`);
      setManualAmount(50000);
      setManualNote(t('admCommExt.spManualNoteBlank'));
      setManualMemberId(members[0]?.id || '');
    }
    setIsManualCreditModalOpen(true);
  };

  const handleConfirmManualCredit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanMemberId = String(manualMemberId || '').trim();
    const cleanAmount = Math.round(Number(manualAmount));
    const cleanTxId = String(manualTxId || '').trim();
    const cleanNote = String(manualNote || '').trim();

    if (!cleanMemberId) {
      onShowToast(t('admCommExt.spErrMissingMemberTitle'), t('admCommExt.spErrMissingMemberDesc'), 'error');
      return;
    }
    if (!cleanAmount || cleanAmount <= 0) {
      onShowToast(t('admCommExt.spErrInvalidAmountTitle'), t('admCommExt.spErrInvalidAmountDesc'), 'error');
      return;
    }

    setIsSubmittingCredit(true);
    try {
      const res = await adminDataService.creditSepayDepositManually({
        memberId: cleanMemberId,
        amount: cleanAmount,
        transactionId: cleanTxId,
        note: cleanNote,
        gateway: bankName || 'SePay',
      });

      setIsSubmittingCredit(false);
      if (res.success) {
        setIsManualCreditModalOpen(false);
        onShowToast(t('admCommExt.spCreditOkTitle'), res.message, 'success');
        await loadSePayData();
      } else {
        onShowToast(t('admCommExt.spCreditFailTitle'), res.message, 'error');
      }
    } catch (err: any) {
      setIsSubmittingCredit(false);
      onShowToast(t('admCommExt.spProcessErrTitle'), err?.message || t('admCommExt.commonServerError'), 'error');
    }
  };

  const hasValidPreviewAccount = hasLoaded && Boolean(bankName.trim()) && accountNumber.trim().length >= 4;
  const previewQrData = buildVietQrUrl({
    accountNumber: accountNumber.trim(),
    bankName: bankName || 'MBBank',
    amount: 50000,
    content: `${paymentPrefix || 'UM'} usr-1`,
    accountName: bankAccount,
  });

  const columns: Column<SePayWebhookLog>[] = [
    {
      key: 'transactionId',
      header: t('admCommExt.spColTxId'),
      sortable: true,
      render: (item) => (
        <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
          {item.transactionId}
        </span>
      ),
    },
    {
      key: 'transferAmount',
      header: t('admCommExt.spColAmount'),
      sortable: true,
      align: 'right',
      render: (item) => (
        <div className="text-right">
          <span className="font-mono text-xs font-bold text-emerald-600 dark:text-emerald-400 block">
            +{formatCurrencyVND(item.transferAmount, language)}
          </span>
          <span className="text-[10px] font-bold text-indigo-500 font-mono">
            {t('admCommExt.spConvertPrefix')} +{formatCore(item.transferAmount, language)}
          </span>
        </div>
      ),
    },
    {
      key: 'content',
      header: t('admCommExt.spColContent'),
      render: (item) => (
        <span className="font-mono text-xs text-slate-800 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2 py-1 rounded font-semibold">
          {item.content}
        </span>
      ),
    },
    {
      key: 'gateway',
      header: t('admCommExt.spColBank'),
      render: (item) => (
        <span className="text-xs text-slate-600 dark:text-slate-400">
          {item.gateway} ({item.accountNumber})
        </span>
      ),
    },
    {
      key: 'status',
      header: t('admCommExt.commonStatus'),
      sortable: true,
      render: (item) => (
        <div>
          <StatusBadge status={item.status} size="sm" />
          {item.note && (
            <p className="text-[10px] text-amber-500 font-mono mt-0.5 max-w-[200px] truncate" title={item.note}>
              {item.note.includes('UNDERPAID')
                ? t('admCommExt.spNoteUnderpaid')
                : item.note.includes('EXPIRED_PAYMENT')
                ? t('admCommExt.spNoteExpired')
                : item.note.includes('DUPLICATE_PAYMENT')
                ? t('admCommExt.spNoteDuplicate')
                : item.note.includes('UNAUTHORIZED')
                ? t('admCommExt.spNoteUnauthorized')
                : item.note.includes('UNMATCHED')
                ? t('admCommExt.spNoteUnmatched')
                : item.note}
            </p>
          )}
          {item.orderId && (
            <p className="text-[10px] text-indigo-400 font-mono">{t('admCommExt.spOrderPrefix')} {item.orderId}</p>
          )}
        </div>
      ),
    },
    {
      key: 'processedAt',
      header: t('admCommExt.spColReceivedAt'),
      sortable: true,
      render: (item) => (
        <span className="text-xs text-slate-500 dark:text-slate-400">
          {formatFullDateTime(item?.processedAt, language)}
        </span>
      ),
    },
    {
      key: 'id',
      header: t('admCommExt.commonActions'),
      align: 'center',
      render: (item) => (
        <div className="flex items-center justify-center gap-1.5">
          {item.status !== 'SUCCESS' ? (
            <button
              onClick={() =>
                handleOpenManualCredit({
                  transactionId: item.transactionId,
                  amount: item.transferAmount,
                  content: item.content,
                  memberId: (item as any).memberId,
                })
              }
              className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-[11px] font-bold text-white shadow-sm hover:bg-emerald-700 transition-colors"
              title={t('admCommExt.spApproveDepositTitle')}
            >
              <CheckCircle2 className="h-3 w-3" />
              <span>{t('admCommExt.spApproveDepositBtn')}</span>
            </button>
          ) : (
            <span className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
              <Check className="h-3 w-3" /> {t('admCommExt.spCreditedBadge')}
            </span>
          )}
        </div>
      ),
    },
  ];

  const baseWebhookUrl = config?.webhookUrl || 'https://universal-mall-shop.pages.dev/api/webhooks/sepay';
  const effectiveWebhookUrl = apiKey
    ? `${baseWebhookUrl.split('?')[0]}?key=${encodeURIComponent(apiKey)}`
    : baseWebhookUrl;

  // Banner turns green only after a complete, valid configuration is persisted on the server
  const isKeyEffective = Boolean(config?.isConnected && config?.accountNumber && config?.bankName);
  const isInitialLoading = !hasLoaded && isLoading;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {!platformWalletEnabled && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          <AlertCircle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <span>{t('pw.adminBannerOff')}</span>
        </div>
      )}
      {/* Top Banner & Quick Actions */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-slate-100 pb-5 dark:border-slate-800">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-500/10 text-teal-600 dark:text-teal-400">
              <Zap className="h-6 w-6" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  {t('admCommExt.spHeaderTitle')}
                </h3>
                {isInitialLoading ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-slate-500/10 px-2.5 py-0.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                    <RefreshCw className="h-3 w-3 animate-spin" />
                    {t('admCommExt.spBadgeLoading')}
                  </span>
                ) : isKeyEffective ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-0.5 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <Radio className="h-3 w-3 animate-pulse" />
                    {t('admCommExt.spBadgeActive')}
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/10 px-2.5 py-0.5 text-xs font-bold text-amber-600 dark:text-amber-400">
                    <AlertCircle className="h-3 w-3" />
                    {t('admCommExt.spBadgeNoKey')}
                  </span>
                )}
                <span className="inline-flex items-center gap-1 rounded-full bg-indigo-500/10 px-2.5 py-0.5 text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  <Coins className="h-3 w-3" />
                  {t('admCommExt.spRateBadge')}
                </span>
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                {t('admCommExt.spHeaderDesc')}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              onClick={() => handleOpenManualCredit()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-4 py-2 text-xs font-bold text-white shadow hover:opacity-95 transition-opacity"
            >
              <Coins className="h-4 w-4" />
              <span>{t('admCommExt.spBtnManualCredit')}</span>
            </button>

            <button
              onClick={handleTestApiKey}
              disabled={isTestingApiKey}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-bold text-slate-700 shadow-sm hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <Server className={`h-4 w-4 ${isTestingApiKey ? 'animate-spin' : 'text-indigo-600'}`} />
              <span>{isTestingApiKey ? t('admCommExt.spBtnTestingApi') : t('admCommExt.spBtnTestApi')}</span>
            </button>

            <button
              onClick={handleOpenSimulator}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 px-4 py-2 text-xs font-bold text-white shadow hover:opacity-95"
            >
              <Play className="h-4 w-4" />
              <span>{t('admCommExt.spBtnSimulate')}</span>
            </button>
          </div>
        </div>

        {/* Currency Rule & Security Highlights */}
        <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl bg-indigo-50/70 p-3.5 text-xs border border-indigo-100 dark:bg-indigo-950/30 dark:border-indigo-900/50">
            <div className="flex items-center gap-1.5 font-bold text-indigo-700 dark:text-indigo-300">
              <Coins className="h-4 w-4" />
              <span>{t('admCommExt.spCardRateTitle')}</span>
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              {t('admCommExt.spCardRateDesc', { vnd: formatCurrency(50000), core: formatCore(50000, language) })}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 p-3.5 text-xs border border-slate-100 dark:bg-slate-800/60 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center gap-1.5 font-semibold">
                <FileCode className="h-3.5 w-3.5 text-teal-600" /> Webhook Receiver
              </span>
              <button
                onClick={() => handleCopy(effectiveWebhookUrl, 'webhook')}
                className="text-indigo-600 hover:underline dark:text-indigo-400"
                title={t('admCommExt.spCopyWebhookTitle')}
              >
                {copiedKey === 'webhook' ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              </button>
            </div>
            <p className="mt-1 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate" title={effectiveWebhookUrl}>
              {effectiveWebhookUrl}
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 p-3.5 text-xs border border-slate-100 dark:bg-slate-800/60 dark:border-slate-800">
            <div className="flex items-center justify-between text-slate-400">
              <span className="flex items-center gap-1.5 font-semibold">
                <ShieldCheck className={`h-3.5 w-3.5 ${isKeyEffective ? 'text-emerald-600' : 'text-amber-500'}`} /> {t('admCommExt.spCardIdemTitle')}
              </span>
              {isInitialLoading ? (
                <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded dark:bg-slate-800 dark:text-slate-400">
                  {t('admCommExt.spBadgeSyncing')}
                </span>
              ) : isKeyEffective ? (
                <span className="text-[10px] font-bold text-emerald-600 bg-emerald-50 px-1.5 py-0.5 rounded dark:bg-emerald-900/40">
                  {t('admCommExt.spBadgeIdemActive')}
                </span>
              ) : (
                <span className="text-[10px] font-bold text-amber-600 bg-amber-50 px-1.5 py-0.5 rounded dark:bg-amber-900/40 dark:text-amber-300">
                  {t('admCommExt.spBadgeWaitKey')}
                </span>
              )}
            </div>
            <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400">
              {t('admCommExt.spCardIdemDesc')}
            </p>
          </div>
        </div>
      </div>

      {/* Main Grid: Form Config & QR Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: SePay Settings Form */}
        <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
            <div className="flex items-center gap-2">
              <KeyRound className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                {t('admCommExt.spConfigHeading')}
              </h4>
            </div>
            <span className="text-[11px] text-slate-500 font-mono">{t('admCommExt.spConfigBadge')}</span>
          </div>

          {apiTestResult && (
            <div
              className={`p-3.5 rounded-xl text-xs flex items-start gap-2.5 ${
                apiTestResult.success
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-800'
                  : 'bg-rose-50 text-rose-800 border border-rose-200 dark:bg-rose-950/30 dark:text-rose-300 dark:border-rose-800'
              }`}
            >
              {apiTestResult.success ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
              ) : (
                <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
              )}
              <div className="flex-1">
                <strong className="block font-bold">
                  {apiTestResult.success ? t('admCommExt.spTestResultOk') : t('admCommExt.spTestResultErr')}
                </strong>
                <span>{apiTestResult.message}</span>
              </div>
            </div>
          )}

          <form onSubmit={handleSaveConfig} className="space-y-4">
            {/* API Key Field */}
            <div>
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldApiKeyLabel')} <span className="text-rose-500">*</span>
                </label>
                <a
                  href="https://my.sepay.vn"
                  target="_blank"
                  rel="noreferrer"
                  className="text-[11px] text-indigo-600 hover:underline dark:text-indigo-400"
                >
                  {t('admCommExt.spGetApiKeyLink')}
                </a>
              </div>
              <div className="relative mt-1">
                <input
                  type={showApiKey ? 'text' : 'password'}
                  placeholder={t('admCommExt.spFieldApiKeyPlaceholder')}
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  className="w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-2.5 pr-10 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <button
                  type="button"
                  onClick={() => setShowApiKey(!showApiKey)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
              <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                {t('admCommExt.spFieldApiKeyHint')}
              </p>
            </div>

            {/* Bank Info Fields */}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldBankLabel')} <span className="text-rose-500">*</span>
                </label>
                <select
                  value={bankName ? normalizeBank(bankName).code : ''}
                  onChange={(e) => setBankName(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                >
                  <option value="">{t('admCommExt.spSelectBankOpt')}</option>
                  {SUPPORTED_BANKS.map((b) => (
                    <option key={b.code} value={b.code}>
                      {t(b.labelKey)}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldAcctNumLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder={t('admCommExt.spFieldAcctNumPlaceholder')}
                  value={accountNumber}
                  onChange={(e) => setAccountNumber(e.target.value)}
                  className="mt-1 w-full font-mono text-xs font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldHolderLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  placeholder={t('admCommExt.spFieldHolderPlaceholder')}
                  value={bankAccount}
                  onChange={(e) => setBankAccount(e.target.value)}
                  className="mt-1 w-full font-mono text-xs uppercase font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldPrefixLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  placeholder={t('admCommExt.spFieldPrefixPlaceholder')}
                  value={paymentPrefix}
                  onChange={(e) => setPaymentPrefix(e.target.value.toUpperCase())}
                  className="mt-1 w-full font-mono text-xs uppercase font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              {/* Minimum QR deposit & payment threshold */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldMinQrLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={100}
                  step={100}
                  value={minQrAmount}
                  onChange={(e) => setMinQrAmount(Math.max(100, Number(e.target.value) || 2000))}
                  className="mt-1 w-full font-mono text-xs font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <span className="text-[10px] text-slate-400">{t('admCommExt.spFieldMinQrHint')}</span>
              </div>

              {/* QR order expiration window */}
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.spFieldExpiryLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="number"
                  required
                  min={5}
                  max={60}
                  value={qrOrderExpiryMinutes}
                  onChange={(e) => setQrOrderExpiryMinutes(Math.max(5, Math.min(60, Number(e.target.value) || 15)))}
                  className="mt-1 w-full font-mono text-xs font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
                <span className="text-[10px] text-slate-400">{t('admCommExt.spFieldExpiryHint')}</span>
              </div>
            </div>

            {/* Save Button */}
            <div className="pt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1.5 text-xs text-slate-500">
                <ShieldCheck className="h-4 w-4 text-emerald-600 shrink-0" />
                <span>{t('admCommExt.spSecurityNote')}</span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleRequestDisconnect}
                  disabled={isSavingConfig}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-bold text-rose-700 hover:bg-rose-100 disabled:opacity-50 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-300"
                >
                  <span>{t('admCommExt.spDisconnectBtn')}</span>
                </button>
                <button
                  type="submit"
                  disabled={isSavingConfig}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition-all active:scale-95"
                >
                  <Save className="h-4 w-4" />
                  <span>{isSavingConfig ? t('admCommExt.commonSaving') : t('admCommExt.spSaveConfigBtn')}</span>
                </button>
              </div>
            </div>
          </form>
        </div>

        {/* Right 1 Col: Live VietQR Preview & Quick Guide */}
        <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4 flex flex-col justify-between">
          <div>
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <QrCode className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                  {t('admCommExt.spQrPreviewTitle')}
                </h4>
              </div>
              {isKeyEffective ? (
                <span className="text-[10px] font-bold bg-teal-50 text-teal-700 px-2 py-0.5 rounded-full dark:bg-teal-900/40 dark:text-teal-300">
                  {t('admCommExt.spBadgeLive')}
                </span>
              ) : (
                <span className="text-[10px] font-bold bg-slate-100 text-slate-600 px-2 py-0.5 rounded-full dark:bg-slate-800 dark:text-slate-400">
                  {t('admCommExt.spBadgePreview')}
                </span>
              )}
            </div>

            <p className="text-xs text-slate-500 dark:text-slate-400 mt-2">
              {t('admCommExt.spQrPreviewDesc')}
            </p>

            {/* QR Display */}
            <div className="mt-4 p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-col items-center text-center">
              <div className="w-44 h-44 bg-white rounded-xl p-2 shadow-sm flex items-center justify-center">
                {isInitialLoading ? (
                  <div className="w-full h-full rounded-lg bg-slate-200 dark:bg-slate-700 animate-pulse flex flex-col items-center justify-center gap-2 text-slate-400">
                    <RefreshCw className="h-5 w-5 animate-spin" />
                    <span className="text-[10px] font-semibold">{t('admCommExt.spQrLoading')}</span>
                  </div>
                ) : hasValidPreviewAccount ? (
                  <img
                    src={previewQrData.primaryUrl}
                    alt="SePay VietQR Preview"
                    className="w-full h-full object-contain"
                    onError={(e) => {
                      const target = e.target as HTMLImageElement;
                      if (target.src !== previewQrData.fallbackUrl) {
                        target.src = previewQrData.fallbackUrl;
                      }
                    }}
                  />
                ) : (
                  <div className="w-full h-full rounded-lg border border-dashed border-slate-300 flex flex-col items-center justify-center p-3 text-slate-400">
                    <QrCode className="h-8 w-8 mb-1.5 opacity-60" />
                    <span className="text-[10px] font-medium leading-tight">
                      {t('admCommExt.spQrEmptyHint')}
                    </span>
                  </div>
                )}
              </div>

              <div className="mt-3 space-y-1">
                <p className="text-xs font-mono font-bold text-slate-800 dark:text-slate-200">
                  {isInitialLoading
                    ? t('admCommExt.spQrSyncingD1')
                    : hasValidPreviewAccount
                      ? `${accountNumber} - ${previewQrData.bankInfo.shortName}`
                      : t('admCommExt.spQrUnconfigured')}
                </p>
                <p className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 font-bold">
                  {t('admCommExt.spQrContentPrefix')} {paymentPrefix || 'UM'} usr-1
                </p>
                <p className="text-[10px] text-emerald-600 font-bold">
                  {t('admCommExt.spQrSampleAmount', { vnd: formatCurrency(50000), core: formatCore(50000, language) })}
                </p>
              </div>
            </div>
          </div>

          <div className="p-3.5 rounded-xl bg-slate-50 text-[11px] text-slate-600 dark:bg-slate-800/40 dark:text-slate-400 border border-slate-100 dark:border-slate-800 space-y-1.5">
            <span className="font-bold text-slate-800 dark:text-slate-200 block">
              {t('admCommExt.spGuideTitle')}
            </span>
            <ol className="list-decimal list-inside space-y-1">
              <li>{t('admCommExt.spGuideStep1')}</li>
              <li>{t('admCommExt.spGuideStep2Prefix')} <code className="bg-slate-200/80 dark:bg-slate-700 px-1 py-0.5 rounded font-mono text-[10px] text-indigo-600 dark:text-indigo-400 select-all">{effectiveWebhookUrl}</code></li>
              <li>{t('admCommExt.spGuideStep3Prefix')}<code className="bg-slate-200/80 dark:bg-slate-700 px-1 py-0.5 rounded font-mono text-[10px]">Apikey</code>{t('admCommExt.spGuideStep3Suffix')}</li>
            </ol>
          </div>
        </div>
      </div>

      {/* Webhook Logs Table */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h4 className="text-sm font-bold text-slate-900 dark:text-white">
              {t('admCommExt.spLogsHeading', { count: logs.length })}
            </h4>
            <p className="text-xs text-slate-500">
              {t('admCommExt.spLogsDesc')}
            </p>
          </div>
          <button
            onClick={loadSePayData}
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 self-start sm:self-auto"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('admCommExt.commonRefresh')}</span>
          </button>
        </div>

        <DataTable
          data={logs}
          columns={columns}
          keyExtractor={(item) => item.id}
          isLoading={isLoading}
          searchPlaceholder={t('admCommExt.spLogsSearchPlaceholder')}
          searchKeys={['transactionId', 'content', 'gateway']}
          onRefresh={loadSePayData}
        />
      </div>

      {/* Simulator Modal */}
      <FormModal
        isOpen={isTestModalOpen}
        onClose={() => setIsTestModalOpen(false)}
        title={t('admCommExt.spSimModalTitle')}
        subtitle={t('admCommExt.spSimModalSub')}
        maxWidth="md"
      >
        <form onSubmit={handleSimulateWebhook} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.spSimSelectMemberLabel')} <span className="text-rose-500">*</span>
            </label>
            <select
              value={testMemberId}
              onChange={(e) => setTestMemberId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.email}) - {t('admCommExt.walOptionBalancePrefix')} {formatCore(m.balance, language)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.spSimTxIdLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={testTxId}
                onChange={(e) => setTestTxId(e.target.value)}
                className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.spSimAmountLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min={1000}
                step={10000}
                required
                value={testAmount}
                onChange={(e) => setTestAmount(Number(e.target.value))}
                className="mt-1 w-full font-mono font-bold text-xs rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div className="rounded-xl bg-indigo-50/70 p-3.5 text-xs border border-indigo-100 dark:bg-indigo-950/30 dark:border-indigo-900/40 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">{t('admCommExt.spSimSyntaxLabel')}</span>
              <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400">
                {paymentPrefix} {testMemberId}
              </span>
            </div>
            <div className="flex items-center justify-between font-bold text-emerald-600 dark:text-emerald-400">
              <span>{t('admCommExt.spSimCoreLabel')}</span>
              <span>+{formatCore(testAmount, language)}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsTestModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              disabled={isSimulating}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-teal-700 disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              <span>{isSimulating ? t('admCommExt.spSimRunningBtn') : t('admCommExt.spSimFireBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Manual Credit / Compensation Modal */}
      <FormModal
        isOpen={isManualCreditModalOpen}
        onClose={() => setIsManualCreditModalOpen(false)}
        title={t('admCommExt.spManModalTitle')}
        subtitle={t('admCommExt.spManModalSub')}
        maxWidth="md"
      >
        <form onSubmit={handleConfirmManualCredit} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.spManSelectMemberLabel')} <span className="text-rose-500">*</span>
            </label>
            <select
              value={manualMemberId}
              onChange={(e) => setManualMemberId(e.target.value)}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              {members.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.displayName} ({m.username ? `@${m.username}` : m.email}) - {t('admCommExt.spManWalletShort')} {formatCore(m.balance, language)}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.spManTxIdLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={manualTxId}
                onChange={(e) => setManualTxId(e.target.value)}
                placeholder={t('admCommExt.spManTxIdPlaceholder')}
                className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.spManAmountLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min={1000}
                step={1000}
                required
                value={manualAmount}
                onChange={(e) => setManualAmount(Number(e.target.value))}
                className="mt-1 w-full font-mono font-bold text-xs rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.spManNoteLabel')}
            </label>
            <input
              type="text"
              value={manualNote}
              onChange={(e) => setManualNote(e.target.value)}
              placeholder={t('admCommExt.spManNotePlaceholder')}
              className="mt-1 w-full text-xs rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="rounded-xl bg-emerald-50/70 p-3.5 text-xs border border-emerald-100 dark:bg-emerald-950/30 dark:border-emerald-900/40 space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">{t('admCommExt.spManRateLabel')}</span>
              <span className="font-semibold text-slate-700 dark:text-slate-300">1 VND = 1 Core</span>
            </div>
            <div className="flex items-center justify-between font-bold text-emerald-600 dark:text-emerald-400">
              <span>{t('admCommExt.spManCoreLabel')}</span>
              <span className="text-sm">+{formatCore(manualAmount, language)}</span>
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsManualCreditModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingCredit}
              className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-emerald-700 disabled:opacity-50"
            >
              <Coins className={`h-4 w-4 ${isSubmittingCredit ? 'animate-spin' : ''}`} />
              <span>{isSubmittingCredit ? t('admCommExt.spManSubmittingBtn') : t('admCommExt.spManConfirmBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Step 2 Security Verification (2FA) Modal */}
      <Step2VerificationModal
        isOpen={isStep2ConfigModalOpen}
        onClose={() => setIsStep2ConfigModalOpen(false)}
        onSuccess={executeSaveConfig}
        title={t('admCommExt.spStep2Title')}
        actionTitle={t('admCommExt.spStep2ActionTitle')}
        actionDetails={
          <div className="space-y-2 text-xs">
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700/60 space-y-1.5 font-mono text-left">
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-sans">{t('admCommExt.spStep2BankLabel')}</span>
                <span className="font-bold text-slate-800 dark:text-slate-200">{bankName}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-sans">{t('admCommExt.spStep2AcctLabel')}</span>
                <span className="font-bold text-indigo-600 dark:text-indigo-400">{accountNumber}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-sans">{t('admCommExt.spStep2HolderLabel')}</span>
                <span className="font-bold uppercase text-slate-800 dark:text-slate-200">{bankAccount}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-sans">{t('admCommExt.spStep2PrefixLabel')}</span>
                <span className="font-bold text-amber-600 dark:text-amber-400">{paymentPrefix}</span>
              </div>
              <div className="flex justify-between items-center">
                <span className="text-slate-500 font-sans">API Key:</span>
                <span className="text-slate-600 dark:text-slate-400">
                  {apiKey ? `${apiKey.slice(0, 8)}••••••••` : t('admCommExt.spStep2Unset')}
                </span>
              </div>
            </div>
            <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-[11px] leading-relaxed text-left">
              ⚠️ <strong>{t('admCommExt.spStep2WarnPrefix')}</strong> {t('admCommExt.spStep2WarnBody')}
            </div>
          </div>
        }
        confirmButtonText={t('admCommExt.spStep2ConfirmBtn')}
        variant="warning"
      />
    </div>
  );
};
