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
  const tRef = useRef(t);
  tRef.current = t;
  const [roleFilter, setRoleFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [isLoading, setIsLoading] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [trustDrawerMember, setTrustDrawerMember] = useState<MemberRecord | null>(null);

  // Wallet adjustment modal state
  const [adjustingMember, setAdjustingMember] = useState<MemberRecord | null>(null);
  const [adjAmount, setAdjAmount] = useState<number>(100);
  const [adjType, setAdjType] = useState<'ADD' | 'SUBTRACT'>('ADD');
  const [adjReason, setAdjReason] = useState(() => t('admCommExt.memDefaultAdjReason'));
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
  const [banReason] = useState(() => t('admCommExt.memDefaultBanReason'));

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
              name: newMember?.displayName || newMember?.username || tRef.current('admCommExt.commonCustomer'),
              email: newMember?.email || tRef.current('admCommExt.memDefaultNew'),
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
            name: m.displayName || m.username || tRef.current('admCommExt.commonCustomer'),
            email: m.email || tRef.current('admCommExt.memDefaultNew'),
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
        t('admCommExt.memRefreshedTitle'),
        t('admCommExt.memRefreshedDesc', { count }),
        'success'
      );
    } catch {
      onShowToast(
        t('admCommExt.memSyncErrTitle'),
        t('admCommExt.memSyncErrDesc'),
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
          t('admCommExt.memFailedTitle'),
          result.error || t('admCommExt.memAdjustFailedDesc'),
          'error'
        );
        return;
      }

      const balanceAfter = result.member?.balance ?? result.transaction?.balanceAfter ?? 0;
      onShowToast(
        t('admCommExt.memAdjustSuccessTitle'),
        t(type === 'ADD' ? 'admCommExt.memAdjustCreditSuccessDesc' : 'admCommExt.memAdjustDebitSuccessDesc', {
          amount: formatCore(Math.abs(amount), language),
          name: member.displayName,
          balance: formatCore(balanceAfter, language),
        }),
        'success'
      );
      setAdjustingMember(null);
      setStep2Action(null);
      setRefreshTrigger((prev) => prev + 1);
    } catch (err: any) {
      onShowToast(
        t('admCommExt.commonError'),
        t('admCommExt.memGenericErrDesc', { error: err.message || t('admCommExt.memUnknownErr') }),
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
          forbidden ? t('admCommExt.memPermDeniedTitle') : t('admCommExt.memRoleNotSavedTitle'),
          forbidden
            ? t('admCommExt.memRoleForbiddenDesc', { code: res.code || 'HTTP 403' })
            : t('admCommExt.memD1RejectedDesc', { error: res.error }),
          'error'
        );
        return;
      }
      onShowToast(
        t('admCommExt.memRoleUpdatedTitle'),
        t('admCommExt.memRoleUpdatedDesc', {
          name: roleChangingMember.displayName || roleChangingMember.id,
          role: res.member.role,
        }),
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
          res.status === 403 ? t('admCommExt.memPermDeniedTitle') : t('admCommExt.memActionFailedTitle'),
          t('admCommExt.memD1RejectedDesc', { error: res.error }),
          'error'
        );
        return;
      }

      if (wasActive) {
        onShowToast(
          t('admCommExt.memBannedTitle'),
          t('admCommExt.memBannedDesc', { name: banningMember.displayName }),
          'info'
        );
      } else {
        onShowToast(
          t('admCommExt.memUnbannedTitle'),
          t('admCommExt.memUnbannedDesc', { name: banningMember.displayName }),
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
      onShowToast(t('admCommExt.commonError'), t('admCommExt.memPassMinLenErr'), 'error');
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
          t('admCommExt.memPassResetTitle'),
          t('admCommExt.memPassResetDesc', { name: resetPassMember.displayName }),
          'success'
        );
        setResetPassMember(null);
        setNewMemberPassword('');
        setRefreshTrigger((prev) => prev + 1);
      } else {
        onShowToast(
          t('admCommExt.commonError'),
          data.error || data.message || t('admCommExt.memPassResetFailed'),
          'error'
        );
      }
    } catch {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.commonServerError'), 'error');
    } finally {
      setIsResettingPassword(false);
    }
  };

  const columns: Column<MemberRecord>[] = [
    {
      key: 'displayName',
      header: t('admCommExt.memColMember'),
      sortable: true,
      width: '24%',
      render: (item) => {
        const name = item?.displayName || item?.id || t('admCommExt.commonCustomer');
        const email = item?.email || t('admCommExt.memNoEmail');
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
      header: t('admCommExt.memColRole'),
      sortable: true,
      width: '11%',
      render: (item) => <StatusBadge status={item?.role || 'MEMBER'} size="sm" />,
    },
    {
      key: 'balance',
      header: t('admCommExt.memColBalanceSpent'),
      sortable: true,
      width: '17%',
      render: (item) => {
        const bal = Number(item?.balance) || 0;
        const spent = Number(item?.totalSpent) || 0;
        return (
          <div className="text-xs">
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 block truncate">
              {formatCore(bal, language)}
            </span>
            <span className="text-[10px] text-slate-400 font-mono block truncate">
              {t('admCommExt.memSpentPrefix')} {formatCore(spent, language)}
            </span>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: t('admCommExt.commonStatus'),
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
      header: t('admCommExt.memColActions'),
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
            title={t('admCommExt.memBtnWalletTitle')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Wallet className="h-3 w-3 text-emerald-500" />
            <span>{t('admCommExt.memBtnWallet')}</span>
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
            title={t('admCommExt.memBtnRoleTitle')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <Shield className="h-3 w-3 text-indigo-500" />
            <span>{t('admCommExt.memBtnRole')}</span>
          </button>
          <button
            onClick={() => {
              setResetPassMember(item);
              setNewMemberPassword('');
            }}
            title={t('admCommExt.memBtnPassTitle')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 cursor-pointer shadow-xs whitespace-nowrap"
          >
            <KeyRound className="h-3 w-3 text-amber-500" />
            <span>{t('admCommExt.memBtnPass')}</span>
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
                ? t('admCommExt.memBtnBanTitle')
                : t('admCommExt.memBtnUnbanTitle')
            }
            className={`rounded-lg px-1.5 py-1 text-[11px] font-semibold border flex items-center gap-1 cursor-pointer transition-colors whitespace-nowrap shadow-xs ${
              item?.status === 'ACTIVE'
                ? 'border-rose-500/30 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40'
                : 'border-emerald-500/30 text-emerald-500 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
            }`}
          >
            {item?.status === 'ACTIVE' ? <UserX className="h-3.5 w-3.5" /> : <UserCheck className="h-3.5 w-3.5" />}
            <span>{item?.status === 'ACTIVE' ? t('admCommExt.memBtnBan') : t('admCommExt.memBtnUnban')}</span>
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
          title={t('admCommExt.memKpiTotalTitle')}
          value={totalMembersCount}
          subtext={t('admCommExt.memKpiTotalSub')}
          icon={Users}
          color="indigo"
        />
        <StatCard
          title={t('admCommExt.memKpiVipTitle')}
          value={vipMembersCount}
          subtext={t('admCommExt.memKpiVipSub')}
          icon={Crown}
          color="amber"
        />
        <StatCard
          title={t('admCommExt.memKpiBalanceTitle')}
          value={formatCore(totalSystemBalance, language)}
          subtext={`~${formatVnd(totalSystemBalance)}`}
          icon={Coins}
          color="emerald"
        />
        <StatCard
          title={t('admCommExt.memKpiSpentTitle')}
          value={formatCore(totalSystemSpent, language)}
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
        searchPlaceholder={t('admCommExt.memSearchPlaceholder')}
        searchKeys={['displayName', 'email', 'phone', 'id']}
        onRefresh={handleManualRefresh}
        filters={[
          {
            key: 'role',
            label: t('admCommExt.memColRole'),
            selectedValue: roleFilter,
            options: [
              { label: t('admCommExt.memFilterAllRoles'), value: 'ALL' },
              { label: 'Super Admin', value: 'SUPER_ADMIN' },
              { label: 'Admin', value: 'ADMIN' },
              { label: 'Moderator', value: 'MODERATOR' },
              { label: 'VIP Gold', value: 'VIP' },
              { label: t('admCommExt.memRoleMember'), value: 'MEMBER' },
            ],
            onChange: setRoleFilter,
          },
          {
            key: 'status',
            label: t('admCommExt.commonStatus'),
            selectedValue: statusFilter,
            options: [
              { label: t('admCommExt.commonAllStatus'), value: 'ALL' },
              { label: t('admCommExt.memStatusActiveOpt'), value: 'ACTIVE' },
              { label: t('admCommExt.memStatusBannedOpt'), value: 'BANNED' },
            ],
            onChange: setStatusFilter,
          },
        ]}
      />

      {/* Adjust Wallet Balance Modal */}
      <FormModal
        isOpen={Boolean(adjustingMember)}
        onClose={() => setAdjustingMember(null)}
        title={t('admCommExt.memAdjModalTitle', { name: adjustingMember?.displayName || adjustingMember?.id || '' })}
        subtitle={t('admCommExt.memAdjModalSub')}
        maxWidth="md"
      >
        <form onSubmit={handleAdjustWalletSubmit} className="space-y-4">
          <div className="rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/60">
            <p className="text-slate-500 dark:text-slate-400">{t('admCommExt.memCurrentBalanceLabel')}</p>
            <p className="text-lg font-mono font-bold text-emerald-600 dark:text-emerald-400">
              {formatCore(Number(adjustingMember?.balance) || 0, language)}{' '}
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
              {t('admCommExt.memAdjCreditBtn')}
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
              {t('admCommExt.memAdjDebitBtn')}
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
              {t('admCommExt.memAdjReasonLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={adjReason}
              onChange={(e) => setAdjReason(e.target.value)}
              placeholder={t('admCommExt.memAdjReasonPlaceholder')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setAdjustingMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingAdjust || adjAmount <= 0}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isSubmittingAdjust ? t('admCommExt.commonProcessing') : t('admCommExt.memAdjConfirmBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* Change Role Modal */}
      <FormModal
        isOpen={Boolean(roleChangingMember)}
        onClose={() => setRoleChangingMember(null)}
        title={t('admCommExt.memRoleModalTitle', { name: roleChangingMember?.displayName || roleChangingMember?.id || '' })}
        maxWidth="sm"
      >
        <form onSubmit={handleChangeRoleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.memRoleSelectLabel')}
            </label>
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as any)}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            >
              <option value="MEMBER">{t('admCommExt.memRoleOptMember')}</option>
              <option value="VIP">{t('admCommExt.memRoleOptVip')}</option>
              <option value="ADMIN">{t('admCommExt.memRoleOptAdmin')}</option>
              <option value="SUPER_ADMIN">{t('admCommExt.memRoleOptSuperAdmin')}</option>
            </select>
          </div>

          <div
            data-testid="member-role-vs-api-scope-note"
            className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-[11px] leading-relaxed text-indigo-900 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-200"
          >
            <p className="font-bold">
              {t('admCommExt.memRoleScopeTitle')}
            </p>
            <p className="mt-1">
              {t('admCommExt.memRoleScopeNote1')}
            </p>
            <p className="mt-1">
              {t('admCommExt.memRoleScopeNote2', { table: 'mission_ai_api_keys' })}
            </p>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setRoleChangingMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              disabled={isSubmittingRole}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isSubmittingRole ? t('admCommExt.memSavingD1') : t('admCommExt.memSaveRoleBtn')}</span>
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
        title={banningMember?.status === 'ACTIVE' ? t('admCommExt.memBanModalTitle') : t('admCommExt.memUnbanModalTitle')}
        message={
          banningMember?.status === 'ACTIVE' ? (
            <span>
              {t('admCommExt.memBanConfirmPrefix')}
              <strong className="text-rose-600 dark:text-rose-400">{banningMember.displayName || banningMember.id}</strong>
              {t('admCommExt.memBanConfirmSuffix')}
            </span>
          ) : (
            <span>
              {t('admCommExt.memUnbanConfirmPrefix')}
              <strong>{banningMember?.displayName || banningMember?.id}</strong>.
            </span>
          )
        }
        confirmText={banningMember?.status === 'ACTIVE' ? t('admCommExt.memBanConfirmBtn') : t('admCommExt.memUnbanConfirmBtn')}
        variant={banningMember?.status === 'ACTIVE' ? 'danger' : 'success'}
      />

      {/* Step 2 Security Verification (2FA Confirmation) */}
      {step2Action && (
        <Step2VerificationModal
          isOpen={Boolean(step2Action)}
          onClose={() => setStep2Action(null)}
          onSuccess={handleStep2Success}
          title={t('admCommExt.memStep2Title')}
          actionTitle={t('admCommExt.memStep2ActionTitle', { name: step2Action.member.displayName || step2Action.member.id })}
          actionDetails={
            <div className="space-y-1">
              <p>
                {t('admCommExt.memStep2MemberLabel')} <strong>{step2Action.member.displayName}</strong> ({step2Action.member.email || step2Action.member.id})
              </p>
              <p>
                {t('admCommExt.memStep2DeltaLabel')}{' '}
                <strong className={step2Action.amount >= 0 ? 'text-emerald-600 dark:text-emerald-400 font-mono' : 'text-rose-600 dark:text-rose-400 font-mono'}>
                  {step2Action.amount >= 0 ? '+' : ''}{formatCore(step2Action.amount, language)}
                </strong>{' '}
                <span className="text-slate-400 text-[10px]">({step2Action.amount >= 0 ? '+' : ''}{formatVnd(step2Action.amount)})</span>
              </p>
              <p>
                {t('admCommExt.memStep2BalanceAfterLabel')}{' '}
                <strong className="text-slate-900 dark:text-white font-mono">
                  {formatCore(Math.max(0, (Number(step2Action.member.balance) || 0) + step2Action.amount), language)}
                </strong>{' '}
                <span className="text-slate-400 text-[10px]">({t('admCommExt.memStep2BeforeLabel')} {formatCore(step2Action.member.balance, language)})</span>
              </p>
              <p>
                {t('admCommExt.memStep2ReasonLabel')} <em>{step2Action.reason}</em>
              </p>
            </div>
          }
          confirmButtonText={t('admCommExt.memAdjConfirmBtn')}
          variant="warning"
        />
      )}

      {/* Reset Member Password Modal */}
      <FormModal
        isOpen={Boolean(resetPassMember)}
        onClose={() => setResetPassMember(null)}
        title={t('admCommExt.memResetPassTitle', { name: resetPassMember?.displayName || resetPassMember?.id || '' })}
        subtitle={t('admCommExt.memResetPassSub')}
        maxWidth="sm"
      >
        <form onSubmit={handleResetMemberPasswordSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.memNewPassLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={6}
              value={newMemberPassword}
              onChange={(e) => setNewMemberPassword(e.target.value)}
              placeholder={t('admCommExt.memNewPassPlaceholder')}
              className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setResetPassMember(null)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              disabled={isResettingPassword}
              className="inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-amber-700 disabled:opacity-50 cursor-pointer"
            >
              <Save className="h-4 w-4" />
              <span>{isResettingPassword ? t('admCommExt.commonSaving') : t('admCommExt.memSaveNewPassBtn')}</span>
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
