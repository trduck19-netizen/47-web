import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import {
  Shield,
  ShieldCheck,
  Wallet,
  UserCheck,
  UserX,
  Save,
  Users,
  Crown,
  Coins,
  TrendingUp,
  KeyRound,
} from 'lucide-react';
import { DataTable, Column } from '../components/ui/DataTable';
import { StatusBadge } from '../components/ui/StatusBadge';
import { StatCard } from '../components/ui/StatCard';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { Step2VerificationModal } from '../components/ui/Step2VerificationModal';
import { adminDataService } from '../services/adminDataService';
import { MemberRecord, UserRole } from '../types/adminTypes';
import { formatCore } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getClientTrustTier } from '../../utils/trustTier';

const AdminTrustDrawer = React.lazy(() => import('../components/AdminTrustDrawer'));

interface MembersModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const MembersModule: React.FC<MembersModuleProps> = ({ onShowToast }) => {
  const { language, formatCurrency, t } = useLanguage();
  const isEn = language === 'en';
  const tRef = useRef(t);
  tRef.current = t;
  const isEnRef = useRef(isEn);
  isEnRef.current = isEn;
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [trustDrawerMember, setTrustDrawerMember] = useState<MemberRecord | null>(null);

  // Wallet adjustment modal state
  const [adjustingMember, setAdjustingMember] = useState<MemberRecord | null>(null);
  const [adjAmount, setAdjAmount] = useState<number>(100);
  const [adjType, setAdjType] = useState<'ADD' | 'SUBTRACT'>('ADD');
  const [adjReason, setAdjReason] = useState('Thưởng sự kiện thành viên tích cực');
  const [isSubmittingAdjust, setIsSubmittingAdjust] = useState<boolean>(false);

  // Step 2 Security Verification (2FA Confirmation)
  const [step2Action, setStep2Action] = useState<{
    member: MemberRecord;
    amount: number;
    reason: string;
  } | null>(null);

  // Change Role modal state
  const [roleChangingMember, setRoleChangingMember] = useState<MemberRecord | null>(null);
  const [newRole, setNewRole] = useState<UserRole>('MEMBER');

  // Ban modal state
  const [banningMember, setBanningMember] = useState<MemberRecord | null>(null);
  const [banReason] = useState('Vi phạm chính sách cộng đồng');

  // Reset Member Password modal state
  const [resetPassMember, setResetPassMember] = useState<MemberRecord | null>(null);
  const [newMemberPassword, setNewMemberPassword] = useState('');
  const [isResettingPassword, setIsResettingPassword] = useState(false);

  // Load members data memoized
  const members = useMemo(() => {
    const filterObj: any = {};
    if (roleFilter !== 'ALL') filterObj.role = roleFilter;
    if (statusFilter !== 'ALL') filterObj.status = statusFilter;
    return adminDataService.getMembers(filterObj);
  }, [roleFilter, statusFilter, refreshTrigger]);

  // Initial load & Instant Realtime Sync from Cloudflare KV & BroadcastChannel
  useEffect(() => {
    let isMounted = true;
    let prevMemberCount = adminDataService.getMembers().length;

    const loadFromKV = async (silent = false) => {
      try {
        if (!silent) setIsLoading(true);
        await adminDataService.fetchFromCloudflareKV();
        if (isMounted) {
          const currentList = adminDataService.getMembers();
          if (currentList.length > prevMemberCount) {
            const newest = currentList[0];
            if (newest && !silent) {
              onShowToast(
                tRef.current('toast.adminNewMemberTitle'),
                tRef.current('toast.adminNewMemberDesc', {
                  name: newest.displayName,
                  email: newest.email || newest.phone || newest.id,
                }),
                'success'
              );
            }
          }
          prevMemberCount = currentList.length;
          setRefreshTrigger((prev) => prev + 1);
        }
      } catch {} finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    };

    // 1. Initial fetch
    loadFromKV(true);

    // 2. BroadcastChannel for cross-tab instant notification (0ms delay)
    let channel: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      channel = new BroadcastChannel('pine_data_sync');
      channel.onmessage = (e) => {
        if (!isMounted) return;
        if (e.data?.type === 'MEMBER_REGISTERED') {
          const newMember = e.data.payload || e.data.user;
          onShowToast(
            tRef.current('toast.adminNewMemberTitle'),
            tRef.current('toast.adminNewMemberDesc', {
              name: newMember?.displayName || newMember?.username || (isEnRef.current ? 'Customer' : 'Khách hàng'),
              email: newMember?.email || (isEnRef.current ? 'New' : 'Mới'),
            }),
            'success'
          );
          setRefreshTrigger((prev) => prev + 1);
        } else if (e.data?.type === 'MEMBERS_UPDATED' || e.data?.type === 'KV_DATA_PULLED') {
          setRefreshTrigger((prev) => prev + 1);
        }
      };
    }

    // 3. Listen to same-window custom events
    const onSync = (e: any) => {
      if (!isMounted) return;
      if (e?.detail?.type === 'MEMBERS_UPDATED' || e?.detail?.type === 'MEMBER_REGISTERED') {
        setRefreshTrigger((prev) => prev + 1);
      } else {
        setRefreshTrigger((prev) => prev + 1);
      }
    };

    const onUserRegistered = (e: any) => {
      if (!isMounted) return;
      const m = e?.detail?.member || e?.detail?.user;
      if (m) {
        onShowToast(
          tRef.current('toast.adminNewMemberTitle'),
          tRef.current('toast.adminNewMemberDesc', {
            name: m.displayName || m.username || (isEnRef.current ? 'Customer' : 'Khách hàng'),
            email: m.email || (isEnRef.current ? 'New' : 'Mới'),
          }),
          'success'
        );
      }
      setRefreshTrigger((prev) => prev + 1);
    };

    window.addEventListener('pine_admin_data_updated', onSync);
    window.addEventListener('pine_user_registered', onUserRegistered);
    window.addEventListener('storage', (e) => {
      if (e.key?.includes('member') || e.key?.includes('user')) {
        setRefreshTrigger((prev) => prev + 1);
      }
    });

    return () => {
      isMounted = false;
      if (channel) channel.close();
      window.removeEventListener('pine_admin_data_updated', onSync);
      window.removeEventListener('pine_user_registered', onUserRegistered);
    };
  }, []);

  const handleManualRefresh = async () => {
    setIsLoading(true);
    try {
      await adminDataService.fetchFromCloudflareKV();
      setRefreshTrigger((prev) => prev + 1);
      const count = adminDataService.getMembers().length;
      onShowToast(
        isEn ? 'Data Refreshed' : 'Đã làm mới dữ liệu',
        isEn ? `Synced ${count} members from Cloudflare D1.` : `Đã đồng bộ thành công ${count} thành viên từ Cloudflare D1.`,
        'success'
      );
    } catch {
      onShowToast(
        isEn ? 'Sync Error' : 'Lỗi đồng bộ',
        isEn ? 'Could not connect to Cloudflare D1.' : 'Không thể kết nối đến Cloudflare D1.',
        'error'
      );
    } finally {
      setIsLoading(false);
    }
  };

  const formatVnd = (val: number) => {
    return formatCurrency(val);
  };

  // Metrics Calculations (Defensive)
  const allMembers = useMemo(() => adminDataService.getMembers(), [refreshTrigger]);
  const totalMembersCount = allMembers.length;
  const vipMembersCount = allMembers.filter((m) => m && (m.role === 'VIP' || m.role === 'SUPER_ADMIN')).length;
  const totalSystemBalance = allMembers.reduce((sum, m) => sum + (Number(m?.balance) || 0), 0);
  const totalSystemSpent = allMembers.reduce((sum, m) => sum + (Number(m?.totalSpent) || 0), 0);

  const handleAdjustWalletSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustingMember) return;

    const amount = adjType === 'ADD' ? Math.abs(adjAmount) : -Math.abs(adjAmount);
    // Open Step 2 Security Verification Modal
    setStep2Action({
      member: adjustingMember,
      amount,
      reason: adjReason,
    });
  };

  const handleStep2Success = async () => {
    if (!step2Action || isSubmittingAdjust) return;
    const { member, amount, reason } = step2Action;
    setIsSubmittingAdjust(true);

    try {
      const type: 'ADD' | 'SUBTRACT' = amount >= 0 ? 'ADD' : 'SUBTRACT';
      const result = await adminDataService.adjustMemberBalanceRemote(
        member.id,
        Math.abs(amount),
        type,
        reason,
        `adj_${member.id}_${Date.now()}`
      );

      if (!result.success) {
        onShowToast(
          isEn ? 'Failed' : 'Thất bại',
          result.error || (isEn ? 'Could not adjust member wallet balance.' : 'Không thể điều chỉnh số dư ví của thành viên.'),
          'error'
        );
        return;
      }

      const balanceAfter = result.member?.balance ?? result.transaction?.balanceAfter ?? 0;
      onShowToast(
        isEn ? 'Wallet Balance Adjusted' : 'Đã điều chỉnh số dư ví',
        isEn
          ? `Step-2 verified! ${type === 'ADD' ? 'Credited' : 'Debited'} ${formatCore(Math.abs(amount))}. ${member.displayName}'s balance is now ${formatCore(balanceAfter)}.`
          : `Xác thực bước 2 thành công! Đã ${type === 'ADD' ? 'cộng' : 'trừ'} ${formatCore(Math.abs(amount))}. Số dư của ${member.displayName} hiện là ${formatCore(balanceAfter)}.`,
        'success'
      );
      setAdjustingMember(null);
      setStep2Action(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      onShowToast(
        isEn ? 'Error' : 'Lỗi',
        isEn ? `An error occurred: ${err.message || 'Unknown'}` : `Đã xảy ra sự cố: ${err.message || 'Không xác định'}`,
        'error'
      );
    } finally {
      setIsSubmittingAdjust(false);
    }
  };

  // §4(m) post-55979bb: role changes are persisted to D1 via PUT /api/admin/members/:id (fail-closed on 403).
  const [isSubmittingRole, setIsSubmittingRole] = useState(false);
  const handleChangeRoleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roleChangingMember || isSubmittingRole) return;

    setIsSubmittingRole(true);
    try {
      const res = await adminDataService.updateMemberD1(roleChangingMember.id, { role: newRole });
      if (!res.ok) {
        const forbidden = res.status === 403;
        onShowToast(
          forbidden ? (isEn ? 'Permission Denied' : 'Không đủ quyền') : (isEn ? 'Role Not Saved' : 'Chưa lưu được vai trò'),
          forbidden
            ? isEn
              ? `Only SUPER_ADMIN or an ADMIN_FULL key can grant or change ADMIN / SUPER_ADMIN (${res.code || 'HTTP 403'}). Nothing was changed.`
              : `Chỉ SUPER_ADMIN hoặc khóa ADMIN_FULL mới được cấp/đổi vai trò ADMIN / SUPER_ADMIN (${res.code || 'HTTP 403'}). Không có thay đổi nào được lưu.`
            : isEn
              ? `D1 rejected the change: ${res.error}`
              : `D1 từ chối thay đổi: ${res.error}`,
          'error'
        );
        return;
      }
      onShowToast(
        isEn ? 'Role Updated' : 'Cập nhật vai trò',
        isEn
          ? `Saved ${roleChangingMember.displayName || roleChangingMember.id}'s role as ${res.member.role} in D1.`
          : `Đã lưu vai trò ${res.member.role} cho ${roleChangingMember.displayName || roleChangingMember.id} trên D1.`,
        'success'
      );
      setRoleChangingMember(null);
      setRefreshTrigger((prev) => prev + 1);
    } finally {
      setIsSubmittingRole(false);
    }
  };

  const [isSubmittingBan, setIsSubmittingBan] = useState(false);
  const handleBanToggleConfirm = async () => {
    if (!banningMember || isSubmittingBan) return;

    setIsSubmittingBan(true);
    try {
      const wasActive = banningMember.status === 'ACTIVE';
      const res = wasActive
        ? await adminDataService.banMemberD1(banningMember.id, banReason)
        : await adminDataService.unbanMemberD1(banningMember.id);

      if (!res.ok) {
        onShowToast(
          res.status === 403 ? (isEn ? 'Permission Denied' : 'Không đủ quyền') : (isEn ? 'Action Failed' : 'Thao tác thất bại'),
          isEn
            ? `D1 rejected the change: ${res.error}`
            : `D1 từ chối thao tác: ${res.error}`,
          'error'
        );
        return;
      }

      if (wasActive) {
        onShowToast(
          isEn ? 'Account Suspended' : 'Đã khóa tài khoản',
          isEn ? `Account ${banningMember.displayName} has been disabled.` : `Tài khoản ${banningMember.displayName} đã bị vô hiệu hóa.`,
          'info'
        );
      } else {
        onShowToast(
          isEn ? 'Account Reactivated' : 'Đã mở khóa tài khoản',
          isEn ? `Account ${banningMember.displayName} is active again.` : `Tài khoản ${banningMember.displayName} đã hoạt động trở lại.`,
          'success'
        );
      }
      setBanningMember(null);
      setRefreshTrigger((prev) => prev + 1);
    } finally {
      setIsSubmittingBan(false);
    }
  };

  const handleResetMemberPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPassMember) return;
    if (newMemberPassword.length < 6) {
      onShowToast(isEn ? 'Error' : 'Lỗi', isEn ? 'New password must be at least 6 characters.' : 'Mật khẩu mới phải có ít nhất 6 ký tự.', 'error');
      return;
    }

    setIsResettingPassword(true);
    try {
      const token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
      const res = await fetch(`/api/admin/members/${encodeURIComponent(resetPassMember.id)}/reset-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({ newPassword: newMemberPassword }),
      });

      const data = await res.json().catch(() => ({}));

      if (res.ok && data.success) {
        onShowToast(
          isEn ? 'Password Reset' : 'Đã đổi mật khẩu thành viên',
          isEn
            ? `New password for account ${resetPassMember.displayName} saved successfully.`
            : `Mật khẩu mới cho tài khoản ${resetPassMember.displayName} đã được lưu thành công.`,
          'success'
        );
        setResetPassMember(null);
        setNewMemberPassword('');
        setRefreshTrigger((prev) => prev + 1);
      } else {
        onShowToast(
          isEn ? 'Error' : 'Lỗi',
          data.error || data.message || (isEn ? 'Failed to reset member password.' : 'Không thể đổi mật khẩu cho thành viên.'),
          'error'
        );
      }
    } catch {
      onShowToast(isEn ? 'Error' : 'Lỗi', isEn ? 'Server connection error.' : 'Không thể kết nối đến máy chủ để đổi mật khẩu.', 'error');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const columns: Column<MemberRecord>[] = [
    {
      key: 'displayName',
      header: isEn ? 'Member' : 'Thành Viên',
      sortable: true,
      width: '24%',
      render: (item) => {
        const name = item?.displayName || item?.id || (isEn ? 'Customer' : 'Khách hàng');
        const email = item?.email || (isEn ? 'Email not set' : 'Chưa cập nhật email');
        const avatarUrl =
          item?.avatar ||
          `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(name)}&backgroundColor=0b0d19,16192e,241a45`;
        return (
          <div className="flex items-center gap-2 min-w-0">
            <img
              src={avatarUrl}
              alt={name}
              className="h-8 w-8 rounded-xl object-cover border border-slate-200 dark:border-slate-700 shrink-0"
              onError={(e) => {
                (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/bottts/svg?seed=fallback`;
              }}
            />
            <div className="min-w-0">
              <p className="font-bold text-slate-900 dark:text-white text-xs truncate" title={name}>{name}</p>
              <p className="text-[11px] text-slate-400 truncate" title={`${email} ${item?.phone ? `• ${item.phone}` : ''}`}>
                {email} {item?.phone ? `• ${item.phone}` : ''}
              </p>
            </div>
          </div>
        );
      },
    },
    {
      key: 'role',
      header: isEn ? 'Role' : 'Vai Trò',
      sortable: true,
      width: '11%',
      render: (item) => <StatusBadge status={item?.role || 'MEMBER'} size="sm" />,
    },
    {
      key: 'balance',
      header: isEn ? 'Balance & Spent' : 'Số Dư & Đã Mua',
      sortable: true,
      width: '17%',
      render: (item) => {
        const bal = Number(item?.balance) || 0;
        const spent = Number(item?.totalSpent) || 0;
        return (
          <div className="text-xs">
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block truncate">
              {formatCore(bal)}
            </span>
            <span className="text-[10px] text-slate-400 font-mono block truncate">
              {isEn ? 'Spent:' : 'Đã mua:'} {formatCore(spent)}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: isEn ? 'Status' : 'Trạng Thái',
      sortable: true,
      width: '13%',
      render: (item) => {
        const trust = getClientTrustTier(item?.trustScore, 70);
        return (
          <div className="space-y-1">
            <StatusBadge status={item?.status || 'ACTIVE'} size="sm" />
            <div>
              <span className={`inline-flex items-center px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${trust.badgeClass}`}>
                {trust.score}/100
              </span>
            </div>
          </div>
        );
      },
    },
    {
      key: 'actions',
      header: isEn ? 'Admin Actions' : 'Thao Tác Quản Trị',
      width: '35%',
      align: 'right',
      sticky: 'right',
      render: (item) => (
        <div className="flex items-center justify-end gap-1 flex-nowrap" onClick={(e) => e.stopPropagation()}>
          <button
            onClick={() => {
              setAdjustingMember(item);
              setAdjAmount(50000);
            }}
            title={isEn ? 'Adjust wallet balance (Credit / Debit)' : 'Điều chỉnh số dư ví (Nạp / Trừ)'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Wallet className="h-3 w-3 text-emerald-500" />
            <span>{isEn ? 'Wallet' : 'Ví'}</span>
          </button>
          <button
            onClick={() => {
              setRoleChangingMember(item);
              const normalizedRole = String(item?.role || '').toUpperCase().trim();
              setNewRole(
                (['MEMBER', 'VIP', 'ADMIN', 'SUPER_ADMIN'].includes(normalizedRole)
                  ? normalizedRole
                  : 'MEMBER') as UserRole
              );
            }}
            title={isEn ? 'Change member role' : 'Đổi phân quyền'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Shield className="h-3 w-3 text-indigo-500" />
            <span>{isEn ? 'Role' : 'Quyền'}</span>
          </button>
          <button
            onClick={() => {
              setResetPassMember(item);
              setNewMemberPassword('');
            }}
            title={isEn ? 'Reset member password' : 'Đổi mật khẩu tài khoản'}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <KeyRound className="h-3 w-3 text-amber-500" />
            <span>Pass</span>
          </button>
          <button
            type="button"
            onClick={() => setTrustDrawerMember(item)}
            title={t('trust.admin.drawerTitleMember')}
            className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-white px-2 py-1 text-[11px] font-semibold text-sky-600 hover:bg-sky-50 dark:bg-slate-800 dark:text-sky-300 dark:hover:bg-sky-950/40 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <ShieldCheck className="h-3 w-3 text-sky-500" />
            <span>{t('trust.admin.actionBtn')}</span>
          </button>
          <button
            onClick={() => setBanningMember(item)}
            title={
              item?.status === 'ACTIVE'
                ? (isEn ? 'Ban account' : 'Khóa tài khoản')
                : (isEn ? 'Unban account' : 'Mở khóa')
            }
            className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shadow-xs ${
              item?.status === 'ACTIVE'
                ? 'border-rose-500/30 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                : 'border-emerald-500/30 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
            }`}
          >
            {item?.status === 'ACTIVE' ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
            <span>{item?.status === 'ACTIVE' ? (isEn ? 'Ban' : 'Khóa') : (isEn ? 'Unban' : 'Mở')}</span>
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Customer / Member KPI Summary Cards */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={isEn ? 'Total Customers / Members' : 'Tổng Khách Hàng / Thành Viên'}
          value={totalMembersCount}
          subtext={isEn ? 'Real-time 24/7 sync from store' : 'Đồng bộ tự động 24/7 từ web khách'}
          icon={Users}
          color="indigo"
        />
        <StatCard
          title={isEn ? 'VIP Customers & Depositors' : 'Khách Hàng VIP & Nạp Tiền'}
          value={vipMembersCount}
          subtext={isEn ? 'Funded accounts & trusted members' : 'Tài khoản nạp Core & thành viên uy tín'}
          icon={Crown}
          color="amber"
        />
        <StatCard
          title={isEn ? 'Total System Wallet Balances' : 'Tổng Số Dư Ví Toàn Hệ Thống'}
          value={formatCore(totalSystemBalance)}
          subtext={`~${formatVnd(totalSystemBalance)}`}
          icon={Coins}
          color="emerald"
        />
        <StatCard
          title={isEn ? 'Total Spent / Consumed' : 'Tổng Core Đã Mua / Tiêu Thụ'}
          value={formatCore(totalSystemSpent)}
          subtext={`~${formatVnd(totalSystemSpent)}`}
          icon={TrendingUp}
          color="sky"
        />
      </div>

      <DataTable
        data={members}
        columns={columns}
        keyExtractor={(item) => item?.id || `usr_${Math.random()}`}
        isLoading={isLoading}
        searchPlaceholder={isEn ? 'Search by display name, email, phone, account ID...' : 'Tìm theo tên hiển thị, email, số điện thoại, ID tài khoản...'}
        searchKeys={['displayName', 'email', 'phone', 'id']}
        onRefresh={handleManualRefresh}
        filters={[
          {
            key: 'role',
            label: isEn ? 'Role' : 'Vai trò',
            selectedValue: roleFilter,
            options: [
              { label: isEn ? 'All Roles' : 'Tất cả vai trò', value: 'ALL' },
              { label: 'Super Admin', value: 'SUPER_ADMIN' },
              { label: 'Admin', value: 'ADMIN' },
              { label: 'Moderator', value: 'MODERATOR' },
              { label: 'VIP Gold', value: 'VIP' },
              { label: isEn ? 'Member' : 'Thành viên', value: 'MEMBER' },
            ],
            onChange: setRoleFilter,
          },
          {
            key: 'status',
            label: isEn ? 'Status' : 'Trạng thái',
            selectedValue: statusFilter,
            options: [
              { label: isEn ? 'All Status' : 'Tất cả trạng thái', value: 'ALL' },
              { label: isEn ? 'Active (ACTIVE)' : 'Hoạt động (ACTIVE)', value: 'ACTIVE' },
              { label: isEn ? 'Banned (BANNED)' : 'Bị khóa (BANNED)', value: 'BANNED' },
            ],
            onChange: setStatusFilter,
          },
        ]}
      />

      {/* Adjust Wallet Balance Modal */}
      <FormModal
        isOpen={Boolean(adjustingMember)}
        onClose={() => setAdjustingMember(null)}
        title={isEn ? `Adjust Wallet Balance: ${adjustingMember?.displayName || adjustingMember?.id}` : `Điều Chỉnh Số Dư Ví: ${adjustingMember?.displayName || adjustingMember?.id}`}
        subtitle={isEn ? 'All balance modifications will be logged in Ledger and Security Audit Trail.' : 'Mọi thay đổi số dư sẽ được ghi nhận vào Sổ Cái Tài Chính (Ledger) và Nhật Ký Bảo Mật.'}
        maxWidth="md"
      >
        <form onSubmit={handleAdjustWalletSubmit} className="space-y-4">
          <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
            <p className="text-slate-500 dark:text-slate-400">{isEn ? 'Current Balance:' : 'Số dư hiện tại:'}</p>
            <p className="text-lg font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {formatCore(Number(adjustingMember?.balance) || 0)}{' '}
              <span className="text-xs font-normal text-slate-500">(~{formatVnd(Number(adjustingMember?.balance) || 0)})</span>
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => setAdjType('ADD')}
              className={`rounded-xl py-2 text-xs font-bold transition-all cursor-pointer ${
                adjType === 'ADD'
                  ? 'bg-emerald-600 text-white shadow'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {isEn ? '+ Credit Balance' : '+ Cộng Tiền Số Dư'}
            </button>
            <button
              type="button"
              onClick={() => setAdjType('SUBTRACT')}
              className={`rounded-xl py-2 text-xs font-bold transition-all cursor-pointer ${
                adjType === 'SUBTRACT'
                  ? 'bg-rose-600 text-white shadow'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
              }`}
            >
              {isEn ? '- Debit Balance' : '- Trừ Tiền Số Dư'}
            </button>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {isEn ? 'Amount Core (1 Core = 1 VND)' : 'Số Tiền Core (1 Core = 1 VND)'} <span className="text-rose-500">*</span>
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
              {isEn ? 'Adjustment Reason' : 'Lý Do Điều Chỉnh'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder={isEn ? 'e.g. Event bonus / Order refund' : 'VD: Thưởng sự kiện / Hoàn tiền đơn lỗi'}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAdjustingMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingAdjust || adjAmount <= 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isSubmittingAdjust ? (isEn ? 'Processing...' : 'Đang xử lý...') : (isEn ? 'Confirm Balance Change' : 'Xác Nhận Thay Đổi Số Dư')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Change Role Modal */}
      <FormModal
        isOpen={Boolean(roleChangingMember)}
        onClose={() => setRoleChangingMember(null)}
        title={isEn ? `Change Role: ${roleChangingMember?.displayName || roleChangingMember?.id}` : `Thay Đổi Vai Trò: ${roleChangingMember?.displayName || roleChangingMember?.id}`}
        maxWidth="sm"
      >
        <form onSubmit={handleChangeRoleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {isEn ? 'Select New Role' : 'Chọn Vai Trò Mới'}
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as any)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="MEMBER">{isEn ? 'Regular Member' : 'Thành viên thông thường'}</option>
              <option value="VIP">{isEn ? 'VIP Gold (Discounts & Codes)' : 'VIP Gold (Ưu đãi nạp & code)'}</option>
              <option value="ADMIN">{isEn ? 'Admin (Content & inventory)' : 'Admin (Quản lý nội dung & kho)'}</option>
              <option value="SUPER_ADMIN">{isEn ? 'Super Admin (Full access)' : 'Super Admin (Toàn quyền)'}</option>
            </select>
          </div>

          <div
            data-testid="member-role-vs-api-scope-note"
            className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-[11px] leading-relaxed text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200"
          >
            <p className="font-bold">
              {isEn ? 'Human account role ≠ API key scope' : 'Vai trò tài khoản người ≠ Phạm vi khóa API'}
            </p>
            <p className="mt-1">
              {isEn
                ? 'This sets the human login role stored in D1 members.role: MEMBER / VIP (no admin access), ADMIN (admin portal), SUPER_ADMIN (full, incl. Tier-0). Only SUPER_ADMIN or an ADMIN_FULL key can grant or change ADMIN / SUPER_ADMIN (server answers 403 otherwise).'
                : 'Mục này đổi vai trò đăng nhập của người dùng lưu tại D1 members.role: MEMBER / VIP (không vào quản trị), ADMIN (cổng quản trị), SUPER_ADMIN (toàn quyền, gồm Tier-0). Chỉ SUPER_ADMIN hoặc khóa ADMIN_FULL mới cấp/đổi được ADMIN / SUPER_ADMIN (máy chủ trả 403 nếu không đủ quyền).'}
            </p>
            <p className="mt-1">
              {isEn
                ? 'Machine/bot access is separate: API keys (mission_ai_api_keys) carry Tier-0 / Tier-1 / Tier-2 scopes managed in the API Keys module.'
                : 'Quyền cho máy/bot là riêng biệt: khóa API (mission_ai_api_keys) mang phạm vi Tier-0 / Tier-1 / Tier-2, quản lý tại mục Khóa API.'}
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setRoleChangingMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingRole}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isSubmittingRole ? (isEn ? 'Saving to D1...' : 'Đang lưu D1...') : (isEn ? 'Save Role Permission' : 'Lưu Phân Quyền')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Ban / Unban Modal */}
      <ConfirmModal
        isOpen={Boolean(banningMember)}
        onClose={() => { if (!isSubmittingBan) setBanningMember(null); }}
        onConfirm={() => { void handleBanToggleConfirm(); }}
        isLoading={isSubmittingBan}
        title={banningMember?.status === 'ACTIVE' ? (isEn ? 'Block Member Account' : 'Khóa Tài Khoản Thành Viên') : (isEn ? 'Unblock Member Account' : 'Mở Khóa Tài Khoản')}
        message={
          banningMember?.status === 'ACTIVE' ? (
            <span>
              {isEn ? 'Are you sure you want to block ' : 'Bạn có chắc chắn muốn khóa tài khoản '}
              <strong className="text-rose-600 dark:text-rose-400">{banningMember.displayName || banningMember.id}</strong>? {isEn ? 'Member will not be able to log in, redeem codes, or execute wallet transactions.' : 'Thành viên sẽ không thể đăng nhập, nhận code hay thực hiện giao dịch ví.'}
            </span>
          ) : (
            <span>
              {isEn ? 'Confirm unblocking account for ' : 'Xác nhận kích hoạt lại tài khoản cho '}
              <strong>{banningMember?.displayName || banningMember?.id}</strong>.
            </span>
          )
        }
        confirmText={banningMember?.status === 'ACTIVE' ? (isEn ? 'Block Account' : 'Khóa tài khoản') : (isEn ? 'Unblock Now' : 'Mở khóa ngay')}
        variant={banningMember?.status === 'ACTIVE' ? 'danger' : 'success'}
      />

      {/* Step 2 Security Verification (2FA Confirmation) */}
      {step2Action && (
        <Step2VerificationModal
          isOpen={Boolean(step2Action)}
          onClose={() => setStep2Action(null)}
          onSuccess={handleStep2Success}
          title={isEn ? 'Step 2 Verification: Wallet Balance Adjustment' : 'Xác Minh Bước 2: Điều Chỉnh Số Dư Ví'}
          actionTitle={isEn ? `Adjust wallet balance for ${step2Action.member.displayName || step2Action.member.id}` : `Điều chỉnh số dư ví cho ${step2Action.member.displayName || step2Action.member.id}`}
          actionDetails={
            <div className="space-y-1">
              <p>
                {isEn ? 'Member:' : 'Thành viên:'} <strong>{step2Action.member.displayName}</strong> ({step2Action.member.email || step2Action.member.id})
              </p>
              <p>
                {isEn ? 'Change:' : 'Biến động:'}{' '}
                <strong className={step2Action.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-rose-600 dark:text-rose-400 font-mono'}>
                  {step2Action.amount >= 0 ? '+' : ''}{formatCore(step2Action.amount)}
                </strong>{' '}
                <span className="text-slate-400 text-[10px]">({step2Action.amount >= 0 ? '+' : ''}{formatVnd(step2Action.amount)})</span>
              </p>
              <p>
                {isEn ? 'Balance after adjustment:' : 'Số dư sau điều chỉnh:'}{' '}
                <strong className="text-slate-900 dark:text-white font-mono">
                  {formatCore(Math.max(0, (Number(step2Action.member.balance) || 0) + step2Action.amount))}
                </strong>{' '}
                <span className="text-slate-400 text-[10px]">({isEn ? 'Before:' : 'Trước:'} {formatCore(step2Action.member.balance)})</span>
              </p>
              <p>
                {isEn ? 'Reason:' : 'Lý do:'} <em>{step2Action.reason}</em>
              </p>
            </div>
          }
          confirmButtonText={isEn ? 'Confirm Balance Change' : 'Xác Nhận Thay Đổi Số Dư'}
          variant="warning"
        />
      )}

      {/* Reset Member Password Modal */}
      <FormModal
        isOpen={Boolean(resetPassMember)}
        onClose={() => setResetPassMember(null)}
        title={isEn ? `Reset Member Password: ${resetPassMember?.displayName || resetPassMember?.id}` : `Đổi Mật Khẩu Thành Viên: ${resetPassMember?.displayName || resetPassMember?.id}`}
        subtitle={isEn ? 'New password will be hashed and updated directly in the database for the member to log in.' : 'Mật khẩu mới sẽ được mã hóa và cập nhật trực tiếp vào cơ sở dữ liệu để thành viên có thể đăng nhập.'}
        maxWidth="sm"
      >
        <form onSubmit={handleResetMemberPasswordSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {isEn ? 'New Password (min 6 chars)' : 'Mật Khẩu Mới (Tối thiểu 6 ký tự)'} <span className="text-rose-500">*</span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={newMemberPassword}
              onChange={(e) => setNewMemberPassword(e.target.value)}
              placeholder={isEn ? 'Enter new password...' : 'Nhập mật khẩu mới...'}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setResetPassMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t?.glossary?.cancel || (isEn ? 'Cancel' : 'Hủy')}
            </button>
            <button
              type="submit"
              disabled={isResettingPassword}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isResettingPassword ? (isEn ? 'Saving...' : 'Đang lưu...') : (isEn ? 'Save New Password' : 'Lưu Mật Khẩu Mới')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      <Suspense fallback={null}>
        {trustDrawerMember && (
          <AdminTrustDrawer
            isOpen={Boolean(trustDrawerMember)}
            entityType="MEMBER"
            entityId={String(trustDrawerMember.id)}
            entityName={String(trustDrawerMember.displayName || trustDrawerMember.email || trustDrawerMember.id)}
            initialScore={trustDrawerMember.trustScore ?? 70}
            onClose={() => setTrustDrawerMember(null)}
            onAdjusted={() => {
              setRefreshTrigger((prev) => prev + 1);
            }}
            onShowToast={onShowToast}
          />
        )}
      </Suspense>
    </div>
  );
};
