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
  const isEn = language === 'en';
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
  const [adjReason, setAdjReason] = useState('Điều chỉnh số dư ví thủ công');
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
    setAdjReason('Điều chỉnh số dư ví thủ công');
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
          setD1Error(res.error || 'Failed to load D1 wallet ledger');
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
          isEn ? 'Data Refreshed' : 'Đã làm mới dữ liệu',
          isEn
            ? 'Wallet ledger and member balances synced directly from Cloudflare D1.'
            : 'Sổ cái giao dịch và ví thành viên đã được đồng bộ trực tiếp từ Cloudflare D1.',
          'success'
        );
      }
    } catch {
      onShowToast(
        isEn ? 'Sync Error' : 'Lỗi đồng bộ',
        isEn ? 'Unable to reach server.' : 'Không thể kết nối đến máy chủ.',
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
      onShowToast('Lỗi', 'Vui lòng chọn thành viên.', 'error');
      return;
    }

    const targetMember = members.find((m) => m.id === targetMemberId);
    const amount = adjType === 'ADD' ? Math.abs(adjAmount) : -Math.abs(adjAmount);
    const currentBal = Number(targetMember?.balance) || 0;
    const newBal = Math.max(0, currentBal + amount);

    // Require Step 2 Verification code before executing
    setStep2Action({
      type: 'ADJUST_BALANCE',
      title: 'Xác Minh Bước 2: Điều Chỉnh Số Dư Ví',
      actionTitle: `Điều chỉnh số dư ví cho ${targetMember?.displayName || targetMemberId}`,
      details: (
        <div className="space-y-1">
          <p>
            Thành viên: <strong className="text-slate-900 dark:text-white">{targetMember?.displayName}</strong> ({targetMember?.email || targetMember?.id})
          </p>
          <p>
            Biến động:{' '}
            <strong className={amount >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-rose-600 dark:text-rose-400 font-mono'}>
              {amount >= 0 ? '+' : '-'}{formatCore(Math.abs(amount), language)}
            </strong>
          </p>
          <p>
            Số dư sau điều chỉnh:{' '}
            <strong className="text-slate-900 dark:text-white font-mono">{formatCore(newBal, language)}</strong>{' '}
            <span className="text-slate-400 text-[10px]">(Trước: {formatCore(currentBal, language)})</span>
          </p>
          <p>
            Lý do: <em>{adjReason}</em>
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
      onShowToast('Chưa khớp mã', 'Vui lòng gõ chính xác RESET_ZERO để tiếp tục.', 'error');
      return;
    }
    setIsResetAllModalOpen(false);
    setStep2Action({
      type: 'RESET_ALL',
      title: 'Xác Minh Bước 2: Reset Dữ Liệu Ví & Doanh Thu',
      actionTitle: 'CẢNH BÁO NGUY HIỂM: Reset toàn bộ ví và tổng doanh thu về 0 đồng',
      details: (
        <div className="space-y-1 text-rose-700 dark:text-rose-300">
          <p>
            • Đưa số dư ví của <strong>TẤT CẢ ({members.length}) thành viên</strong> về <strong>0đ</strong>.
          </p>
          <p>• Xóa sạch toàn bộ lịch sử sổ cái giao dịch ví.</p>
          <p>• <strong>Reset tổng doanh thu bán hàng về 0 đồng</strong> trên toàn hệ thống (bao gồm Cloudflare Edge/KV/D1).</p>
          <p className="font-bold underline pt-1">Hành động này KHÔNG THỂ HOÀN TÁC!</p>
        </div>
      ),
    });
  };

  const handleStep2Success = async () => {
    if (!step2Action) return;

    if (step2Action.type === 'RESET_ALL') {
      await adminDataService.resetAllWalletsAndRevenueToZero('Xác thực bước 2 thành công: Reset toàn bộ ví và doanh thu về 0 đồng');
      const refreshedMembers = adminDataService.getMembers();
      setMembers(refreshedMembers);
      setTransactions([]);
      setD1Summary({ totalDeposit: 0, totalPurchase: 0, totalRefund: 0, totalMemberBalance: 0, memberCount: refreshedMembers.length, sepayReceivedVnd: 0 });
      setIsResetAllModalOpen(false);
      await loadFromD1Sequenced(typeFilterRef.current);
      onShowToast('Thành công', 'Đã xác minh mật khẩu bước 2! Đã reset toàn bộ ví thành viên, sổ cái và tổng doanh thu về 0 đồng.', 'success');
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
          'Đã ghi nhận sổ cái',
          `Xác thực bước 2 thành công! Đã ${type === 'ADD' ? 'cộng' : 'trừ'} ${formatCore(Math.abs(amount), language)} cho ${result.member?.displayName || targetMemberId}. Số dư mới: ${formatCore(balanceAfter, language)}.`,
          'success'
        );
        setIsAdjustModalOpen(false);
        setMembers(adminDataService.getMembers());
        await loadFromD1Sequenced(typeFilter);
      } else {
        onShowToast('Thất bại', result.error || 'Không thể điều chỉnh số dư ví.', 'error');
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
    onShowToast('Xuất sổ cái thành công', 'File CSV sổ cái tài chính đã tải về máy.', 'success');
  };

  const columns: Column<WalletTransaction>[] = [
    {
      key: 'referenceId',
      header: isEn ? 'Ref / Tx ID' : 'Mã GD / Tham Chiếu',
      sortable: true,
      render: (item) => (
        <div className="font-mono text-xs">
          <span className="font-bold text-slate-800 dark:text-slate-200">{item?.referenceId || '—'}</span>
          <p className="text-[10px] text-slate-400">{item?.id || ''}</p>
        </div>
      ),
    },
    {
      key: 'memberEmail',
      header: isEn ? 'Member' : 'Thành Viên',
      render: (item: any) => (
        <div className="text-xs">
          <p className="font-bold text-slate-800 dark:text-slate-200">
            {item?.memberName ? (
              <>
                <span>{item.memberName}</span>{' '}
                <span className="text-[11px] font-normal text-slate-400">
                  ({item?.memberEmail || item?.memberId})
                </span>
              </>
            ) : (
              item?.memberEmail || item?.memberId || (isEn ? 'Guest' : 'Khách vãng lai')
            )}
          </p>
        </div>
      ),
    },
    {
      key: 'type',
      header: isEn ? 'Type' : 'Loại Giao Dịch',
      sortable: true,
      render: (item) => <StatusBadge status={item?.type || 'DEPOSIT'} size="sm" />,
    },
    {
      key: 'amount',
      header: isEn ? 'Delta (Core)' : 'Số Tiền Biến Động',
      sortable: true,
      align: 'right',
      render: (item) => {
        const amt = Number(item?.amount) || 0;
        return (
          <div className="text-right font-mono text-xs">
            <span
              className={`font-bold block ${
                amt >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-600 dark:text-rose-400'
              }`}
            >
              {amt >= 0 ? '+' : '-'}
              {formatCore(Math.abs(amt), language)}
            </span>
          </div>
        );
      },
    },
    {
      key: 'balanceAfter',
      header: isEn ? 'Balance After' : 'Số Dư Sau Biến Động',
      align: 'right',
      render: (item) => (
        <div className="text-xs font-mono text-right">
          <p className="font-bold text-slate-800 dark:text-slate-200">
            {formatCore(Number(item?.balanceAfter) || 0, language)}
          </p>
          <p className="text-[10px] text-slate-400">
            {isEn ? 'Before:' : 'Trước:'} {formatCore(Number(item?.balanceBefore) || 0, language)}
          </p>
        </div>
      ),
    },
    {
      key: 'note',
      header: isEn ? 'Note / Description' : 'Ghi Chú / Nội Dung',
      render: (item) => (
        <span className="text-xs text-slate-600 dark:text-slate-400 max-w-xs truncate block" title={item?.note || ''}>
          {item?.note || '—'}
        </span>
      ),
    },
    {
      key: 'createdAt',
      header: isEn ? 'Timestamp' : 'Thời Gian',
      sortable: true,
      render: (item) => (
        <div className="text-xs">
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 block">
            {formatFullDateTime(item?.createdAt, language)}
          </span>
          <span className="text-[10px] text-slate-400 dark:text-slate-500 block mt-0.5">
            {formatTimeAgo(item?.createdAt, language)}
          </span>
        </div>
      ),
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
              {isEn
                ? `Unable to load D1 wallet ledger: ${d1Error}`
                : `Không thể tải sổ cái ví D1: ${d1Error}`}
            </span>
          </div>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-rose-700 cursor-pointer shrink-0"
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isEn ? 'Retry' : 'Thử lại'}</span>
          </button>
        </div>
      )}

      {/* Financial KPIs (Consistent Core Unit · 1 Core = 1 đ · Direct D1 Admin API SSOT) */}
      <div
        data-wallet-source="d1.wallets.transactions"
        className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4"
      >
        <StatCard
          title={isEn ? 'Total Deposits (Core)' : 'Tổng Tiền Nạp (Deposit)'}
          value={formatD1CoreKpi(totalDeposits)}
          icon={ArrowDownLeft}
          color="emerald"
          subtext={isEn ? 'Bank VietQR & SePay (1 Core = 1 VND)' : 'Qua ngân hàng & SePay (1 Core = 1 đ)'}
        />
        <StatCard
          title={isEn ? 'Wallet Order Spend' : 'Chi Tiêu Đơn Hàng Ví'}
          value={formatD1CoreKpi(totalSpent)}
          icon={ArrowUpRight}
          color="indigo"
          subtext={isEn ? 'Paid via member wallets' : 'Thanh toán từ số dư ví'}
        />
        <StatCard
          title={isEn ? 'Total Refunds' : 'Tổng Hoàn Tiền (Refund)'}
          value={formatD1CoreKpi(totalRefunds)}
          icon={RefreshCw}
          color="amber"
          subtext={isEn ? 'Dispute & order refunds' : 'Các đơn khiếu nại & hoàn tiền'}
        />
        <StatCard
          title={isEn ? 'Total Member Balance' : 'Tổng Số Dư Thành Viên'}
          value={formatD1CoreKpi(totalMemberBalance)}
          icon={Scale}
          color="purple"
          subtext={
            d1Summary !== null
              ? isEn
                ? `Available across ${d1Summary.memberCount} D1 members`
                : `Khả dụng trên ${d1Summary.memberCount} thành viên (D1)`
              : d1Error
                ? isEn
                  ? 'D1 ledger unavailable'
                  : 'Chưa tải được sổ cái D1'
                : isEn
                  ? 'Loading D1 member balances...'
                  : 'Đang tải số dư thành viên (D1)...'
          }
        />
      </div>

      {/* Real-time Recent Balance Changes Feed */}
      <RecentBalanceChangesWidget
        transactions={transactions}
        title={isEn ? 'Recent Balance Changes' : 'Biến Động Số Dư Gần Nhất'}
        subtitle={
          isEn
            ? 'Real-time D1 ledger of SePay deposits, purchases, refunds & admin adjustments'
            : 'Dòng tiền nạp rút SePay, mua code, hoàn tiền & biến động số dư thành viên trực tiếp từ D1'
        }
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
        searchPlaceholder="Tìm theo tên thành viên, mã GD, email, ghi chú..."
        searchKeys={['referenceId', 'memberName', 'memberUsername', 'memberEmail', 'memberId', 'note', 'type']}
        onRefresh={handleManualRefresh}
        onExportCsv={handleExportCsv}
        filters={[
          {
            key: 'type',
            label: 'Loại GD',
            selectedValue: typeFilter,
            options: [
              { label: 'Tất cả giao dịch', value: 'ALL' },
              { label: 'Nạp tiền (DEPOSIT)', value: 'DEPOSIT' },
              { label: 'Thanh toán đơn (ORDER_PAYMENT)', value: 'ORDER_PAYMENT' },
              { label: 'Hoàn tiền (REFUND)', value: 'REFUND' },
              { label: 'Admin điều chỉnh (ADMIN_ADJUST)', value: 'ADMIN_ADJUST' },
              { label: 'Thưởng đóng góp (REWARD)', value: 'REWARD' },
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
              <span>Điều Chỉnh Ví</span>
            </button>
          </div>
        }
      />

      {/* Vùng Nguy Hiểm (Danger Zone): Tách biệt hoàn toàn khỏi thanh công cụ chính */}
      <div className="rounded-2xl border-2 border-dashed border-rose-300 dark:border-rose-900/70 bg-rose-50/60 dark:bg-rose-950/20 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-rose-700 dark:text-rose-400 font-bold text-sm">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Vùng Nguy Hiểm (Danger Zone)</span>
          </div>
          <p className="text-xs text-rose-600/90 dark:text-rose-300/80 max-w-2xl">
            Thao tác dưới đây sẽ đặt lại số dư toàn bộ thành viên về 0 và xóa thống kê doanh thu. Yêu cầu nhập mã xác nhận <code>RESET_ZERO</code> và xác thực 2FA trước khi thực thi.
          </p>
        </div>
        <button
          type="button"
          onClick={handleOpenResetAllModal}
          data-action-danger="true"
          data-testid="btn-danger-reset-wallets"
          className="inline-flex items-center justify-center gap-2 rounded-xl border border-rose-300 dark:border-rose-800 bg-white dark:bg-rose-950/60 hover:bg-rose-600 hover:text-white dark:hover:bg-rose-600 px-4 py-2.5 text-xs font-bold text-rose-600 dark:text-rose-300 shadow-xs transition-all cursor-pointer shrink-0"
          title="CẢNH BÁO NGUY HIỂM: Đặt lại số dư tất cả thành viên về 0 và reset tổng doanh thu"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset Ví & Doanh Thu</span>
        </button>
      </div>

      {/* Manual Wallet Adjustment Modal */}
      <FormModal
        isOpen={isAdjustModalOpen}
        onClose={() => setIsAdjustModalOpen(false)}
        title="Điều Chỉnh Sổ Cái & Số Dư Ví"
        subtitle="Hệ thống tự động tính toán (Balance After = Balance Before + Amount) và lưu vết bất biến."
        maxWidth="md"
      >
        <form onSubmit={handleAdjustSubmit} className="space-y-4">
          {/* Ô TÌM KIẾM & CHỌN THÀNH VIÊN MỞ RỘNG */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <User className="w-3.5 h-3.5 text-indigo-500" />
                <span>Chọn Thành Viên Cần Điều Chỉnh</span>
                <span className="text-rose-500">*</span>
              </label>
              <span className="text-[11px] font-semibold text-slate-400">
                {memberSearchQuery.trim()
                  ? `Khớp ${filteredMembers.length} / ${members.length} thành viên`
                  : `Tổng ${members.length} thành viên`}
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
                placeholder="🔍 Gõ tìm theo tên hiển thị, username, email, SĐT hoặc ID..."
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-2 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:ring-1 focus:ring-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:placeholder:text-slate-500 shadow-2xs"
              />
              {memberSearchQuery && (
                <button
                  type="button"
                  onClick={() => setMemberSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 p-0.5 rounded cursor-pointer"
                  title="Xóa tìm kiếm"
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
                      {m.displayName} ({m.email}) - Số dư: {formatCore(m.balance || 0, language)}
                    </option>
                  ))}
                </select>

                {/* Danh Sách Gợi Ý Bấm Chọn Nhanh khi đang tìm kiếm */}
                {memberSearchQuery.trim() && (
                  <div className="max-h-44 overflow-y-auto space-y-1 rounded-xl border border-slate-200 bg-slate-50/60 p-1.5 dark:border-slate-700 dark:bg-slate-900/60 scrollbar-thin">
                    <span className="text-[10px] uppercase font-bold text-slate-400 tracking-wider px-2 pt-0.5 block">
                      Kết quả tìm kiếm ({filteredMembers.length}):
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
                    Không tìm thấy thành viên nào khớp với <strong>"{memberSearchQuery}"</strong>.
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMemberSearchQuery('')}
                  className="text-[11px] font-bold text-amber-700 dark:text-amber-400 underline hover:opacity-80 shrink-0 cursor-pointer"
                >
                  Xóa lọc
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
                      {selectedMember.email} {selectedMember.phone ? `• SĐT: ${selectedMember.phone}` : ''}
                    </p>
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <span className="text-[10px] text-slate-400 block font-medium">Số dư hiện tại</span>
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
              + Nạp Tiền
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
              - Khấu Trừ
            </button>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Số Tiền Core (1 Core = 1 VND) <span className="text-rose-500">*</span>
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
              Lý Do Giao Dịch <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder="VD: Nạp tiền đối soát chuyển khoản MBBank"
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* DỰ KIẾN SỐ DƯ SAU ĐIỀU CHỈNH */}
          {selectedMember && (
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 text-xs flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400 font-medium">Dự kiến số dư sau giao dịch:</span>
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
              Hủy
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700"
            >
              <CheckCircle2 className="h-4 w-4" />
              <span>Thực Hiện Giao Dịch</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Danger Zone: Modal Xác Nhận Gõ RESET_ZERO */}
      <FormModal
        isOpen={isResetAllModalOpen}
        onClose={() => setIsResetAllModalOpen(false)}
        title="🚨 VÙNG NGUY HIỂM: Reset Toàn Bộ Ví & Doanh Thu"
        subtitle="Hành động này sẽ xóa sổ toàn bộ dữ liệu tài chính ví và đưa doanh thu về 0."
        maxWidth="md"
      >
        <div className="space-y-4 py-1">
          <div className="p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs space-y-1.5">
            <div className="flex items-center gap-2 font-bold text-sm text-rose-600 dark:text-rose-400">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>CẢNH BÁO MẤT DỮ LIỆU VĨNH VIỄN</span>
            </div>
            <p>• Số dư của <strong>TẤT CẢ ({members.length}) thành viên</strong> sẽ bị đưa về <strong>0 VNĐ</strong>.</p>
            <p>• Toàn bộ lịch sử giao dịch sổ cái ví ({transactions.length} dòng) sẽ bị xóa trắng.</p>
            <p>• Tổng doanh thu sàn sẽ bị reset về 0 trên toàn bộ D1 Database và Cloudflare Edge.</p>
            <p className="font-bold underline text-rose-600 dark:text-rose-400 pt-1">HÀNH ĐỘNG NÀY TUYỆT ĐỐI KHÔNG THỂ HOÀN TÁC!</p>
          </div>

          <div className="space-y-2">
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Để tiếp tục, vui lòng gõ chính xác: <span className="font-mono text-rose-600 dark:text-rose-400 font-bold bg-rose-50 dark:bg-rose-950/60 px-2 py-0.5 rounded border border-rose-200 dark:border-rose-800">RESET_ZERO</span>
            </label>
            <input
              type="text"
              value={resetConfirmInput}
              onChange={(e) => setResetConfirmInput(e.target.value)}
              placeholder="Gõ RESET_ZERO vào đây"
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
              Hủy Bỏ
            </button>
            <button
              type="button"
              onClick={handleProceedTo2FA}
              disabled={resetConfirmInput.trim() !== 'RESET_ZERO'}
              data-testid="btn-confirm-reset-zero"
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-40 disabled:cursor-not-allowed text-xs font-bold text-white shadow-sm transition-all cursor-pointer flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Tiếp Tục Xác Thực 2FA →</span>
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
              ? 'Xác Nhận Reset Về 0'
              : 'Xác Nhận Thay Đổi Số Dư'
          }
          variant={step2Action.type === 'RESET_ALL' ? 'danger' : 'warning'}
        />
      )}
    </div>
  );
};
