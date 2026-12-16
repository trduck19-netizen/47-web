import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import {
  ArrowDownLeft,
  ArrowUpRight,
  RefreshCw,
  PlusCircle,
  CheckCircle2,
  Scale,
  RotateCcw,
  Search,
  X,
  User,
  Wallet,
  AlertCircle,
  AlertTriangle,
  Check,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { StatCard } from '../components/ui/StatCard';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { Step2VerificationModal } from '../components/ui/Step2VerificationModal';
import { RecentBalanceChangesWidget } from '../components/RecentBalanceChangesWidget';
import { adminDataService } from '../services/adminDataService';
import { WalletTransaction, MemberRecord } from '../types/adminTypes';
import { formatCore, formatFullDateTime, formatTimeAgo, smartVietnameseMatch, normalizeVietnamese } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';

interface WalletModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const WalletModule: React.FC<WalletModuleProps> = ({ onShowToast }) => {
  const { language, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [transactions, setTransactions] = useState<WalletTransaction[]>([]);
  const [d1Summary, setD1Summary] = useState<{
    totalDeposit: number;
    totalPurchase: number;
    totalRefund: number;
    totalMemberBalance: number;
    memberCount: number;
    sepayReceivedVnd?: number | null;
    sepayReconciliationStatus?: 'ok' | 'table_missing' | 'error';
    sepayReconciliationError?: string | null;
  } | null>(null);
  const [d1Error, setD1Error] = useState<string | null>(null);
  const [members, setMembers] = useState<MemberRecord[]>(() => adminDataService.getMembers());
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(false);
  const reqSeqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const isMountedRef = useRef(true);
  const typeFilterRef = useRef(typeFilter);
  typeFilterRef.current = typeFilter;
  const loadedTypeFilterRef = useRef<string | null>(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  // Manual Adjustment Form
  const [isAdjustModalOpen, setIsAdjustModalOpen] = useState(false);
  const [isResetAllModalOpen, setIsResetAllModalOpen] = useState(false);
  const [resetConfirmInput, setResetConfirmInput] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState('');
  const [adjAmount, setAdjAmount] = useState(100000);
  const [adjType, setAdjType] = useState<'ADD' | 'SUBTRACT'>('ADD');
  const [adjReason, setAdjReason] = useState(() => t('admCommExt.walDefaultAdjReason'));
  const [memberSearchQuery, setMemberSearchQuery] = useState('');

  // Map tra cứu nhanh thành viên theo ID và email
  const memberMap = useMemo(() => {
    const map = new Map<string, MemberRecord>();
    members.forEach((m) => {
      if (m?.id) map.set(m.id, m);
      if (m?.email) map.set(m.email.toLowerCase(), m);
    });
    return map;
  }, [members]);

  // Làm giàu dữ liệu sổ cái để tìm kiếm theo tên thành viên
  const enrichedTransactions = useMemo(() => {
    return transactions.map((t) => {
      const m = memberMap.get(t.memberId) || (t.memberEmail ? memberMap.get(t.memberEmail.toLowerCase()) : undefined);
      return {
        ...t,
        memberName: m?.displayName || '',
        memberUsername: m?.username || '',
      };
    });
  }, [transactions, memberMap]);

  // Bộ lọc mở rộng danh sách thành viên trong modal điều chỉnh ví (hỗ trợ tên, username, email, SĐT, ID)
  const filteredMembers = useMemo(() => {
    if (!memberSearchQuery.trim()) {
      return members;
    }
    const q = memberSearchQuery.trim();
    return members.filter((m) => {
      const searchTargets = [
        m.displayName,
        m.username,
        m.email,
        m.phone,
        m.id,
        m.role,
      ];
      return smartVietnameseMatch(searchTargets, q);
    });
  }, [members, memberSearchQuery]);

  // Thành viên đang được chọn hiện tại
  const selectedMember = useMemo(() => {
    if (selectedMemberId) {
      const found = members.find((m) => m.id === selectedMemberId);
      if (found) return found;
    }
    return filteredMembers.length > 0 ? filteredMembers[0] : (members.length > 0 ? members[0] : null);
  }, [members, selectedMemberId, filteredMembers]);

  const handleOpenAdjustModal = (memberId?: string) => {
    setMemberSearchQuery('');
    const targetId = memberId || (members.length > 0 ? members[0].id : '');
    setSelectedMemberId(targetId);
    setAdjAmount(100000);
    setAdjType('ADD');
    setAdjReason(t('admCommExt.walDefaultAdjReason'));
    setIsAdjustModalOpen(true);
  };

  // Step 2 Security Verification (2FA Confirmation)
  const [step2Action, setStep2Action] = useState<{
    type: 'RESET_ALL' | 'ADJUST_BALANCE';
    title: string;
    actionTitle: string;
    details: string | React.ReactNode;
    payload?: any;
  } | null>(null);

  const loadFromD1Sequenced = useCallback(
    async (activeType: string, opts?: { alsoPullKv?: boolean; showSpinner?: boolean }) => {
      const seq = ++reqSeqRef.current;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (opts?.showSpinner) setIsLoading(true);
      if (opts?.alsoPullKv) {
        // Refresh member dropdown asynchronously in background without blocking or aborting D1 ledger render
        adminDataService
          .fetchFromCloudflareKV()
          .then(() => {
            if (isMountedRef.current) setMembers(adminDataService.getMembers());
          })
          .catch(() => {});
      }

      try {
        const res = await adminDataService.fetchAdminWalletTransactions({
          page: 1,
          limit: 100,
          type: activeType,
          signal: controller.signal,
        });
        if (!isMountedRef.current || controller.signal.aborted || seq !== reqSeqRef.current) {
          return false;
        }
        setMembers(adminDataService.getMembers());
        if (res.ok) {
          loadedTypeFilterRef.current = activeType;
          setTransactions(res.data.transactions);
          setD1Summary(res.data.summary);
          setD1Error(null);
          return true;
        }
        if (!res.aborted) {
          if (loadedTypeFilterRef.current !== activeType) {
            // Avoid displaying rows from a different filter under the newly selected filter dropdown
            setTransactions([]);
          }
          setD1Error(res.error || t('admCommExt.walErrLoadD1'));
        }
        return false;
      } finally {
        if (isMountedRef.current && seq === reqSeqRef.current) {
          setIsLoading(false);
        }
      }
    },
    []
  );

  // Mount-only background KV pull (for member adjust dropdown) + cross-tab wallet/order listeners
  useEffect(() => {
    adminDataService
      .fetchFromCloudflareKV()
      .then(() => {
        if (isMountedRef.current) setMembers(adminDataService.getMembers());
      })
      .catch(() => {});

    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('pine_data_sync');
      channel.onmessage = (e) => {
        if (!isMountedRef.current) return;
        const evType = e.data?.type;
        if (evType === 'KV_DATA_PULLED') {
          setMembers(adminDataService.getMembers());
          return;
        }
        if (
          evType === 'TRANSACTIONS_UPDATED' ||
          evType === 'ORDERS_UPDATED' ||
          evType === 'MEMBERS_UPDATED'
        ) {
          loadFromD1Sequenced(typeFilterRef.current);
        }
      };
    }

    const onDataUpdated = (ev: Event) => {
      if (!isMountedRef.current) return;
      const evType = (ev as CustomEvent)?.detail?.type;
      if (!evType || evType === 'KV_DATA_PULLED') {
        setMembers(adminDataService.getMembers());
        return;
      }
      if (
        evType === 'TRANSACTIONS_UPDATED' ||
        evType === 'ORDERS_UPDATED' ||
        evType === 'MEMBERS_UPDATED'
      ) {
        loadFromD1Sequenced(typeFilterRef.current);
      }
    };

    window.addEventListener('pine_admin_data_updated', onDataUpdated);

    return () => {
      channel?.close();
      window.removeEventListener('pine_admin_data_updated', onDataUpdated);
    };
  }, [loadFromD1Sequenced]);

  // Reload D1 ledger whenever typeFilter changes (no redundant full KV pull or channel churn)
  useEffect(() => {
    loadFromD1Sequenced(typeFilter, { alsoPullKv: false, showSpinner: true });
  }, [typeFilter, loadFromD1Sequenced]);

  const handleManualRefresh = async () => {
    try {
      const applied = await loadFromD1Sequenced(typeFilter, { alsoPullKv: true, showSpinner: true });
      if (applied) {
        onShowToast(
          t('admCommExt.memRefreshedTitle'),
          t('admCommExt.walRefreshedDesc'),
          'success'
        );
      }
    } catch {
      onShowToast(
        t('admCommExt.memSyncErrTitle'),
        t('admCommExt.commonServerError'),
        'error'
      );
    }
  };

  // Financial summary calculations (strict D1 Admin API SSOT via GET /api/admin/wallets/transactions — zero local cache fallback)
  const totalDeposits = d1Summary !== null ? d1Summary.totalDeposit : null;
  const totalSpent = d1Summary !== null ? d1Summary.totalPurchase : null;
  const totalRefunds = d1Summary !== null ? d1Summary.totalRefund : null;
  const totalMemberBalance =
    d1Summary !== null && Number.isFinite(d1Summary.totalMemberBalance)
      ? d1Summary.totalMemberBalance
      : null;
  const formatD1CoreKpi = (val: number | null) =>
    val !== null ? formatCore(val, language) : d1Error ? '—' : '...';

  const handleAdjustSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const targetMemberId = selectedMemberId || (members.length > 0 ? members[0].id : '');
    if (!targetMemberId) {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.walErrSelectMember'), 'error');
      return;
    }

    const targetMember = members.find((m) => m.id === targetMemberId);
    const amount = adjType === 'ADD' ? Math.abs(adjAmount) : -Math.abs(adjAmount);
    const currentBal = Number(targetMember?.balance) || 0;
    const newBal = Math.max(0, currentBal + amount);

    // Require Step 2 Verification code before executing
    setStep2Action({
      type: 'ADJUST_BALANCE',
      title: t('admCommExt.memStep2Title'),
      actionTitle: t('admCommExt.memStep2ActionTitle', { name: targetMember?.displayName || targetMemberId }),
      details: (
        <div className="space-y-1">
          <p>
            {t('admCommExt.memStep2MemberLabel')} <strong className="text-slate-900 dark:text-white">{targetMember?.displayName}</strong> ({targetMember?.email || targetMember?.id})
          </p>
          <p>
            {t('admCommExt.memStep2DeltaLabel')}{' '}
            <strong className={amount >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-rose-600 dark:text-rose-400 font-mono'}>
              {amount >= 0 ? '+' : '-'}{formatCore(Math.abs(amount), language)}
            </strong>
          </p>
          <p>
            {t('admCommExt.memStep2BalanceAfterLabel')}{' '}
            <strong className="text-slate-900 dark:text-white font-mono">{formatCore(newBal, language)}</strong>{' '}
            <span className="text-slate-400 text-[10px]">({t('admCommExt.memStep2BeforeLabel')} {formatCore(currentBal, language)})</span>
          </p>
          <p>
            {t('admCommExt.memStep2ReasonLabel')} <em>{adjReason}</em>
          </p>
        </div>
      ),
      payload: {
        targetMemberId,
        amount,
        adjReason,
      },
    });
  };

  const handleOpenResetAllModal = () => {
    setResetConfirmInput('');
    setIsResetAllModalOpen(true);
  };

  const handleProceedTo2FA = () => {
    if (resetConfirmInput.trim() !== 'RESET_ZERO') {
      onShowToast(t('admCommExt.walResetCodeMismatchTitle'), t('admCommExt.walResetCodeMismatchDesc'), 'error');
      return;
    }
    setIsResetAllModalOpen(false);
    setStep2Action({
      type: 'RESET_ALL',
      title: t('admCommExt.walResetStep2Title'),
      actionTitle: t('admCommExt.walResetStep2ActionTitle'),
      details: (
        <div className="space-y-1 text-rose-700 dark:text-rose-300">
          <p>{t('admCommExt.walResetBulletMembers', { count: members.length })}</p>
          <p>{t('admCommExt.walResetBulletHistory')}</p>
          <p>{t('admCommExt.walResetBulletRev')}</p>
          <p className="font-bold underline pt-1">{t('admCommExt.walResetIrreversible')}</p>
        </div>
      ),
    });
  };

  const handleStep2Success = async () => {
    if (!step2Action) return;

    if (step2Action.type === 'RESET_ALL') {
      await adminDataService.resetAllWalletsAndRevenueToZero(t('admCommExt.walResetAuditNote'));
      const refreshedMembers = adminDataService.getMembers();
      setMembers(refreshedMembers);
      setTransactions([]);
      setD1Summary({ totalDeposit: 0, totalPurchase: 0, totalRefund: 0, totalMemberBalance: 0, memberCount: refreshedMembers.length, sepayReceivedVnd: 0 });
      setIsResetAllModalOpen(false);
      await loadFromD1Sequenced(typeFilterRef.current);
      onShowToast(t('admCommExt.commonSuccess'), t('admCommExt.walResetSuccessDesc'), 'success');
    } else if (step2Action.type === 'ADJUST_BALANCE' && step2Action.payload) {
      const { targetMemberId, amount, adjReason } = step2Action.payload;
      const type: 'ADD' | 'SUBTRACT' = amount >= 0 ? 'ADD' : 'SUBTRACT';
      const result = await adminDataService.adjustMemberBalanceRemote(
        targetMemberId,
        Math.abs(amount),
        type,
        adjReason,
        `adj_${targetMemberId}_${Date.now()}`
      );

      if (result.success) {
        const balanceAfter = result.member?.balance ?? result.transaction?.balanceAfter ?? 0;
        onShowToast(
          t('admCommExt.walLedgerRecordedTitle'),
          t(type === 'ADD' ? 'admCommExt.walAdjCreditSuccessDesc' : 'admCommExt.walAdjDebitSuccessDesc', {
            amount: formatCore(Math.abs(amount), language),
            name: result.member?.displayName || targetMemberId,
            balance: formatCore(balanceAfter, language),
          }),
          'success'
        );
        setIsAdjustModalOpen(false);
        setMembers(adminDataService.getMembers());
        await loadFromD1Sequenced(typeFilter);
      } else {
        onShowToast(t('admCommExt.memFailedTitle'), result.error || t('admCommExt.walAdjFailedDesc'), 'error');
      }
    }

    setStep2Action(null);
  };

  const handleExportCsv = () => {
    const header = 'ID,ReferenceID,MemberID,MemberEmail,Type,Amount,BalanceBefore,BalanceAfter,Status,Note,Timestamp\n';
    const rows = transactions
      .map(
        (t) =>
          `"${t.id}","${t.referenceId}","${t.memberId}","${t.memberEmail || ''}","${t.type}",${t.amount},${t.balanceBefore},${t.balanceAfter},"${t.status}","${t.note}","${t.createdAt}"`
      )
      .join('\n');

    const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `so_cai_tai_chinh_${Date.now()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onShowToast(t('admCommExt.walCsvExportTitle'), t('admCommExt.walCsvExportDesc'), 'success');
  };

  const columns: Column<WalletTransaction>[] = [
    {
      key: 'referenceId',
      header: t('admCommExt.walColRef'),
      sortable: true,
      width: '15%',
      render: (item) => (
        <div className="font-mono text-xs min-w-0 overflow-hidden">
          <span className="font-bold text-slate-800 dark:text-slate-200 truncate block" title={item?.referenceId || '—'}>{item?.referenceId || '—'}</span>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={item?.id || ''}>{item?.id || ''}</p>
        </div>
      ),
    },
    {
      key: 'memberEmail',
      header: t('admCommExt.memColMember'),
      width: '20%',
      render: (item: any) => {
        const memberTitle = item?.memberName
          ? `${item.memberName} (${item?.memberEmail || item?.memberId})`
          : item?.memberEmail || item?.memberId || t('admCommExt.walGuest');
        return (
          <div className="text-xs min-w-0 overflow-hidden">
            <p className="font-bold text-slate-800 dark:text-slate-200 truncate" title={memberTitle}>
              {item?.memberName || item?.memberEmail || item?.memberId || t('admCommExt.walGuest')}
            </p>
            {item?.memberName && (
              <p className="text-[11px] font-normal text-slate-500 dark:text-slate-400 truncate" title={item?.memberEmail || item?.memberId}>
                {item?.memberEmail || item?.memberId}
              </p>
            )}
          </div>
        );
      },
    },
    {
      key: 'type',
      header: t('admCommExt.walColType'),
      sortable: true,
      width: '11%',
      render: (item) => <StatusBadge status={item?.type || 'DEPOSIT'} size="sm" />,
    },
    {
      key: 'amount',
      header: t('admCommExt.walColDelta'),
      sortable: true,
      align: 'right',
      width: '12%',
      render: (item) => {
        const amt = Number(item?.amount) || 0;
        const text = `${amt >= 0 ? '+' : '-'}${formatCore(Math.abs(amt), language)}`;
        return (
          <div className="text-right font-mono text-xs min-w-0 overflow-hidden">
            <span
              className={`font-bold truncate block ${
                amt >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
              title={text}
            >
              {text}
            </span>
          </div>
        );
      },
    },
    {
      key: 'balanceAfter',
      header: t('admCommExt.walColBalanceAfter'),
      align: 'right',
      width: '13%',
      render: (item) => {
        const afterStr = formatCore(Number(item?.balanceAfter) || 0, language);
        const beforeStr = `${t('admCommExt.memStep2BeforeLabel')} ${formatCore(Number(item?.balanceBefore) || 0, language)}`;
        return (
          <div className="text-xs font-mono text-right min-w-0 overflow-hidden">
            <p className="font-bold text-slate-800 dark:text-slate-200 truncate" title={afterStr}>
              {afterStr}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate" title={beforeStr}>
              {beforeStr}
            </p>
          </div>
        );
      },
    },
    {
      key: 'note',
      header: t('admCommExt.walColNote'),
      width: '15%',
      render: (item) => (
        <span className="text-xs text-slate-600 dark:text-slate-400 truncate block max-w-full" title={item?.note || ''}>
          {item?.note || '—'}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: t('admCommExt.walColTime'),
      sortable: true,
      width: '14%',
      render: (item) => {
        const dt = formatFullDateTime(item?.createdAt, language);
        const ago = formatTimeAgo(item?.createdAt, language);
        return (
          <div className="text-xs min-w-0 overflow-hidden">
            <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 truncate block" title={dt}>
              {dt}
            </span>
            <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate block mt-0.5" title={ago}>
              {ago}
            </span>
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {!platformWalletEnabled && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <span>{t('pw.adminBannerOff')}</span>
        </div>
      )}

      {d1Error && (
        <div
          role="alert"
          data-testid="wallet-d1-error-banner"
          className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800 dark:border-rose-800 dark:bg-rose-950/50 dark:text-rose-200"
        >
          <div className="flex items-center gap-2 min-w-0">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <span className="truncate">
              {t('admCommExt.walD1ErrBanner', { error: d1Error })}
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{t('admCommExt.commonRetry')}</span>
          </button>
        </div>
      )}

      {/* Financial KPIs (Consistent Core Unit · 1 Core = 1 VND · Direct D1 Admin API SSOT) */}
      <div
        data-wallet-source="d1.wallets.transactions"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          title={t('admCommExt.walKpiDepositsTitle')}
          value={formatD1CoreKpi(totalDeposits)}
          icon={ArrowDownLeft}
          color="emerald"
          subtext={t('admCommExt.walKpiDepositsSub')}
        />
        <StatCard
          title={t('admCommExt.walKpiSpendTitle')}
          value={formatD1CoreKpi(totalSpent)}
          icon={ArrowUpRight}
          color="indigo"
          subtext={t('admCommExt.walKpiSpendSub')}
        />
        <StatCard
          title={t('admCommExt.walKpiRefundsTitle')}
          value={formatD1CoreKpi(totalRefunds)}
          icon={RefreshCw}
          color="amber"
          subtext={t('admCommExt.walKpiRefundsSub')}
        />
        <StatCard
          title={t('admCommExt.walKpiBalanceTitle')}
          value={formatD1CoreKpi(totalMemberBalance)}
          icon={Scale}
          color="purple"
          subtext={
            d1Summary !== null
              ? t('admCommExt.walKpiBalanceSubLoaded', { count: d1Summary.memberCount })
              : d1Error
                ? t('admCommExt.walKpiBalanceSubErr')
                : t('admCommExt.walKpiBalanceSubLoading')
          }
        />
      </div>

      {/* Real-time Recent Balance Changes Feed */}
      <RecentBalanceChangesWidget
        transactions={transactions}
        title={t('admCommExt.walRecentTitle')}
        subtitle={t('admCommExt.walRecentSub')}
        limit={8}
        compact={false}
        onAdjustWallet={() => handleOpenAdjustModal()}
        onRefresh={handleManualRefresh}
      />

      {/* Ledger DataTable */}
      <DataTable
        data={enrichedTransactions}
        columns={columns}
        keyExtractor={(item) => item?.id || `tx_${Math.random()}`}
        isLoading={isLoading}
        searchPlaceholder={t('admCommExt.walSearchPlaceholder')}
        searchKeys={['referenceId', 'memberName', 'memberUsername', 'memberEmail', 'memberId', 'note', 'type']}
        onRefresh={handleManualRefresh}
        onExportCsv={handleExportCsv}
        filters={[
          {
            key: 'type',
            label: t('admCommExt.walFilterTypeLabel'),
            selectedValue: typeFilter,
            options: [
              { label: t('admCommExt.walFilterAllTx'), value: 'ALL' },
              { label: t('admCommExt.walFilterDeposit'), value: 'DEPOSIT' },
              { label: t('admCommExt.walFilterOrderPay'), value: 'ORDER_PAYMENT' },
              { label: t('admCommExt.walFilterRefund'), value: 'REFUND' },
              { label: t('admCommExt.walFilterAdminAdj'), value: 'ADMIN_ADJUST' },
              { label: t('admCommExt.walFilterReward'), value: 'REWARD' },
            ],
            onChange: setTypeFilter,
          },
        ]}
        actions={
          <div className="flex flex-wrap items-center justify-end gap-3 w-full sm:w-auto">
            <button
              onClick={() => handleOpenAdjustModal()}
              data-testid="btn-open-adjust-wallet"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 px-4 py-2 text-xs font-bold text-white shadow-sm transition-all cursor-pointer active:scale-95"
            >
              <PlusCircle className="h-4 w-4" />
              <span>{t('admCommExt.walAdjustWalletBtn')}</span>
            </button>
          </div>
        }
      />

      {/* Vùng Nguy Hiểm (Danger Zone): Tách biệt hoàn toàn khỏi thanh công cụ chính */}
      <div className="rounded-2xl border-2 border-dashed border-rose-300 dark:border-rose-900/70 bg-rose-50/60 dark:bg-rose-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>{t('admCommExt.walDangerTitle')}</span>
          </div>
          <p className="text-xs text-rose-600/90 dark:text-rose-300/80 max-w-2xl">
            {t('admCommExt.walDangerDescPrefix')}<code>RESET_ZERO</code>{t('admCommExt.walDangerDescSuffix')}
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenResetAllModal}
          data-action-danger="true"
          data-testid="btn-danger-reset-wallets"
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-rose-950/60 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-600 px-4 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-300 shadow-xs transition-all cursor-pointer shrink-0"
          title={t('admCommExt.walDangerResetBtnTitle')}
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>{t('admCommExt.walDangerResetBtn')}</span>
        </button>
      </div>

      {/* Manual Wallet Adjustment Modal */}
      <FormModal
        isOpen={isAdjustModalOpen}
        onClose={() => setIsAdjustModalOpen(false)}
        title={t('admCommExt.walAdjModalTitle')}
        subtitle={t('admCommExt.walAdjModalSub')}
        maxWidth="md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          {/* Ô TÌM KIẾM & CHỌN THÀNH VIÊN MỞ RỘNG */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-500" />
                <span>{t('admCommExt.walSelectMemberLabel')}</span>
                <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] font-semibold text-slate-400">
                {memberSearchQuery.trim()
                  ? t('admCommExt.walMemberMatchedCount', { matched: filteredMembers.length, total: members.length })
                  : t('admCommExt.walMemberTotalCount', { total: members.length })}
              </span>
            </div>

            {/* Ô Tìm Kiếm Mở Rộng */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={memberSearchQuery}
                onChange={(e) => {
                  const val = e.target.value;
                  setMemberSearchQuery(val);
                }}
                placeholder={t('admCommExt.walMemberSearchPlaceholder')}
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 shadow-2xs"
              />
              {memberSearchQuery && (
                <button
                  type="button"
                  onClick={() => setMemberSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded cursor-pointer"
                  title={t('admCommExt.walClearSearchTitle')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Dropdown Select Đã Được Lọc */}
            {filteredMembers.length > 0 ? (
              <div className="space-y-1.5">
                <select
                  required
                  value={selectedMember?.id || (filteredMembers[0]?.id || '')}
                  onChange={(e) => setSelectedMemberId(e.target.value)}
                  className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer"
                >
                  {filteredMembers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.displayName} ({m.email}) - {t('admCommExt.walOptionBalancePrefix')} {formatCore(m.balance || 0, language)}
                    </option>
                  ))}
                </select>

                {/* Danh Sách Gợi Ý Bấm Chọn Nhanh khi đang tìm kiếm */}
                {memberSearchQuery.trim() && (
                  <div className="max-h-44 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/60 p-1.5 dark:border-slate-700 dark:bg-slate-900/60 scrollbar-thin">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 pt-0.5 block">
                      {t('admCommExt.walSearchResultsHeader', { count: filteredMembers.length })}
                    </span>
                    {filteredMembers.slice(0, 5).map((m) => {
                      const isSelected = selectedMember?.id === m.id;
                      return (
                        <div
                          key={m.id}
                          onClick={() => setSelectedMemberId(m.id)}
                          className={`flex items-center justify-between p-2 rounded-lg cursor-pointer transition-all text-xs ${
                            isSelected
                              ? 'bg-indigo-600 text-white shadow-xs font-semibold'
                              : 'bg-white hover:bg-slate-100 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200 border border-slate-200/60 dark:border-slate-700/60'
                          }`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <div
                              className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] shrink-0 ${
                                isSelected ? 'bg-white/20 text-white' : 'bg-indigo-100 text-indigo-700 dark:bg-indigo-950 dark:text-indigo-300'
                              }`}
                            >
                              {(m.displayName || m.email || 'U').charAt(0).toUpperCase()}
                            </div>
                            <div className="min-w-0">
                              <p className="truncate font-bold leading-tight">{m.displayName}</p>
                              <p className={`text-[10px] truncate ${isSelected ? 'text-indigo-100' : 'text-slate-400'}`}>
                                {m.email} {m.phone ? `• ${m.phone}` : ''}
                              </p>
                            </div>
                          </div>
                          <div className="text-right shrink-0 pl-2">
                            <span className={`font-mono text-xs font-bold block ${isSelected ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`}>
                              {formatCore(m.balance || 0, language)}
                            </span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
                  <span>
                    {t('admCommExt.walNoMemberFound', { query: memberSearchQuery })}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMemberSearchQuery('')}
                  className="text-[11px] font-bold text-amber-700 dark:text-amber-400 underline hover:opacity-80 shrink-0 cursor-pointer"
                >
                  {t('admCommExt.walClearFilterBtn')}
                </button>
              </div>
            )}

            {/* Thẻ Xem Trước Thành Viên Đang Được Chọn */}
            {selectedMember && (
              <div className="mt-2 p-3 rounded-xl border border-indigo-100 bg-indigo-50/50 dark:border-indigo-900/40 dark:bg-indigo-950/20 flex items-center justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-9 h-9 rounded-full bg-gradient-to-tr from-indigo-600 to-purple-600 text-white font-bold text-xs flex items-center justify-center shrink-0 shadow-xs">
                    {(selectedMember.displayName || selectedMember.email || 'U').charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate flex items-center gap-1.5">
                      <span>{selectedMember.displayName}</span>
                      {selectedMember.username && (
                        <span className="text-[10px] text-slate-400 font-normal">(@{selectedMember.username})</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {selectedMember.email} {selectedMember.phone ? `• ${t('admCommExt.walPhonePrefix')} ${selectedMember.phone}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] text-slate-400 block font-medium">{t('admCommExt.walCurrentBalanceShort')}</span>
                  <span className="text-xs font-bold font-mono text-emerald-600 dark:text-emerald-400">
                    {formatCore(selectedMember.balance || 0, language)}
                  </span>
                </div>
              </div>
            )}
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setAdjType('ADD')}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                adjType === 'ADD'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {t('admCommExt.walAddBtn')}
            </button>
            <button
              type="button"
              onClick={() => setAdjType('SUBTRACT')}
              className={`rounded-xl py-2 text-xs font-bold transition-all ${
                adjType === 'SUBTRACT'
                  ? 'bg-rose-600 text-white shadow'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {t('admCommExt.walSubtractBtn')}
            </button>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.memAdjAmountLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="number"
              min={1}
              step={1}
              required
              value={adjAmount}
              onChange={(e) => setAdjAmount(Math.max(1, Math.floor(Number(e.target.value))))}
              className="mt-1 w-full font-mono text-sm font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.walTxReasonLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder={t('admCommExt.walTxReasonPlaceholder')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* DỰ KIẾN SỐ DƯ SAU ĐIỀU CHỈNH */}
          {selectedMember && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400 font-medium">{t('admCommExt.walExpectedBalanceLabel')}</span>
              <span className={`font-mono font-bold text-sm ${
                adjType === 'ADD' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
              }`}>
                {formatCore(
                  adjType === 'ADD'
                    ? (Number(selectedMember.balance) || 0) + Math.abs(adjAmount)
                    : Math.max(0, (Number(selectedMember.balance) || 0) - Math.abs(adjAmount)),
                  language
                )}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsAdjustModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>{t('admCommExt.walExecuteTxBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Danger Zone: Modal Xác Nhận Gõ RESET_ZERO */}
      <FormModal
        isOpen={isResetAllModalOpen}
        onClose={() => setIsResetAllModalOpen(false)}
        title={t('admCommExt.walResetModalTitle')}
        subtitle={t('admCommExt.walResetModalSub')}
        maxWidth="md"
      >
        <div className="space-y-4 py-1">
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-600 dark:text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{t('admCommExt.walResetWarnBannerTitle')}</span>
            </div>
            <p>{t('admCommExt.walResetBulletMembers', { count: members.length })}</p>
            <p>{t('admCommExt.walResetModalBullet2', { count: transactions.length })}</p>
            <p>{t('admCommExt.walResetModalBullet3')}</p>
            <p className="font-bold underline text-rose-600 dark:text-rose-400 pt-1">{t('admCommExt.walResetIrreversible')}</p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.walResetInputPrompt')} <span className="font-mono text-rose-600 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800">RESET_ZERO</span>
            </label>
            <input
              type="text"
              value={resetConfirmInput}
              onChange={(e) => setResetConfirmInput(e.target.value)}
              placeholder={t('admCommExt.walResetInputPlaceholder')}
              className="w-full px-3.5 py-2 rounded-xl text-xs font-mono font-bold border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white focus:ring-2 focus:ring-rose-500 focus:border-rose-500 outline-none"
              autoFocus
            />
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsResetAllModalOpen(false)}
              className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:bg-slate-50 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="button"
              onClick={handleProceedTo2FA}
              disabled={resetConfirmInput.trim() !== 'RESET_ZERO'}
              data-testid="btn-confirm-reset-zero"
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{t('admCommExt.walProceed2faBtn')}</span>
            </button>
          </div>
        </div>
      </FormModal>

      {/* Step 2 Security Verification (2FA Confirmation) */}
      {step2Action && (
        <Step2VerificationModal
          isOpen={Boolean(step2Action)}
          onClose={() => setStep2Action(null)}
          onSuccess={handleStep2Success}
          title={step2Action.title}
          actionTitle={step2Action.actionTitle}
          actionDetails={step2Action.details}
          confirmButtonText={
            step2Action.type === 'RESET_ALL'
              ? t('admCommExt.walStep2ConfirmResetBtn')
              : t('admCommExt.memAdjConfirmBtn')
          }
          variant={step2Action.type === 'RESET_ALL' ? 'danger' : 'warning'}
        />
      )}
    </div>
  );
};
