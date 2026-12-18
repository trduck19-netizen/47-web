import React, { useState, useEffect } from 'react';
import { appConfirm } from '../utils/appDialog';
import {
  X,
  User,
  Shield,
  KeyRound,
  Wallet,
  Copy,
  Check,
  Sparkles,
  Mail,
  Phone,
  Image as ImageIcon,
  Save,
  LogOut,
  AlertCircle,
  CheckCircle2,
  Lock,
  Eye,
  EyeOff,
  Coins,
  Package,
  Target,
  Globe,
  Sun,
  Moon,
  Send,
  Bell,
  ExternalLink,
  Unlink,
  Trash2,
  Award,
  Search,
  Clock,
  Gift,
  RefreshCw,
  ArrowRight,
  Store,
} from 'lucide-react';
import confetti from 'canvas-confetti';
import type { UserProfile } from '../types/game';
import { authService } from '../services/authService';
import { dataService } from '../services/dataService';
import { telegramService, type TelegramUserStatus } from '../services/telegramService';
import { missionService } from '../services/missionService';
import type { Mission } from '../types/mission';
import { MissionDetailModal } from './MissionDetailModal';
import { UserAiKeysManager } from './UserAiKeysManager';
import { WebPushToggleCard } from './shared/WebPushToggleCard';
import { PasskeySecurityCard } from './auth/PasskeySecurityCard';
const LazyUserAiApprovalsCard = React.lazy(() =>
  import('./shared/UserAiApprovalsCard').then((m) => ({ default: m.UserAiApprovalsCard }))
);
import { formatCore, formatFullDateTime } from '../utils/textUtils';
import { LanguageSelector } from './LanguageSelector';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { getSellerPortalHref } from '../i18n/storefrontMultilangText';
import { getActiveBrandIdentity } from '../utils/brandRuntime';
import { getClientTrustTier } from '../utils/trustTier';
import { AccessibleModalShell } from './ui/AccessibleModalShell';

interface UserProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onUpdateUser?: (user: UserProfile) => void;
  onOpenWallet: () => void;
  onOpenReceivedCodes?: (initialTab?: 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace') => void;
  onLogout?: () => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  isDarkMode?: boolean;
  onToggleTheme?: () => void;
  initialTab?: 'profile' | 'security' | 'telegram' | 'missions' | 'ai_keys';
  onOpenAuth?: () => void;
  onNavigateToSellerCenter?: () => void;
}

// 12 Curated Gaming/Cyber Chibi Avatar Presets
const AVATAR_PRESETS = [
  { id: 'av_1', nameKey: 'userProfile.avatars.av1', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=DragonWarrior&backgroundColor=f59e0b,ef4444' },
  { id: 'av_2', nameKey: 'userProfile.avatars.av2', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=ShadowNinja&backgroundColor=0f172a,312e81' },
  { id: 'av_3', nameKey: 'userProfile.avatars.av3', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=FrostMage&backgroundColor=0284c7,06b6d4' },
  { id: 'av_4', nameKey: 'userProfile.avatars.av4', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=CyberGunner&backgroundColor=10b981,047857' },
  { id: 'av_5', nameKey: 'userProfile.avatars.av5', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=SwordMaster&backgroundColor=8b5cf6,6d28d9' },
  { id: 'av_6', nameKey: 'userProfile.avatars.av6', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=LightGoddess&backgroundColor=ec4899,f43f5e' },
  { id: 'av_7', nameKey: 'userProfile.avatars.av7', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=MechaTitan&backgroundColor=3b82f6,1d4ed8' },
  { id: 'av_8', nameKey: 'userProfile.avatars.av8', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=PirateLegend&backgroundColor=d97706,b45309' },
  { id: 'av_9', nameKey: 'userProfile.avatars.av9', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=KitsuneSpirit&backgroundColor=f97316,ea580c' },
  { id: 'av_10', nameKey: 'userProfile.avatars.av10', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=CyberValkyrie&backgroundColor=6366f1,4f46e5' },
  { id: 'av_11', nameKey: 'userProfile.avatars.av11', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=AegisKnight&backgroundColor=14b8a6,0f766e' },
  { id: 'av_12', nameKey: 'userProfile.avatars.av12', url: 'https://api.dicebear.com/7.x/bottts/svg?seed=ProChampion&backgroundColor=e11d48,be123c' },
];

export const UserProfileModal: React.FC<UserProfileModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onUpdateUser,
  onOpenWallet,
  onOpenReceivedCodes,
  onLogout,
  onShowToast,
  isDarkMode,
  onToggleTheme,
  initialTab = 'profile',
  onOpenAuth,
  onNavigateToSellerCenter,
}) => {
  const { language, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const intlLocale = ({ vi: 'vi-VN', en: 'en-US', zh: 'zh-CN', lo: 'lo-LA', th: 'th-TH', ru: 'ru-RU' } as Record<string, string>)[language] || 'vi-VN';
  const [activeTab, setActiveTab] = useState<'profile' | 'security' | 'telegram' | 'missions' | 'ai_keys'>(initialTab);

  // Sync initialTab when modal opens
  useEffect(() => {
    if (isOpen && initialTab) {
      setActiveTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Missions States
  const [missions, setMissions] = useState<Mission[]>(() => {
    try {
      const cached = localStorage.getItem('pine_cached_missions_v1');
      if (cached) return JSON.parse(cached) || [];
    } catch {}
    return [];
  });
  const [isLoadingMissions, setIsLoadingMissions] = useState(false);
  const [missionSearch, setMissionSearch] = useState('');
  const [missionFilter, setMissionFilter] = useState<'all' | 'active' | 'reward_wallet' | 'reward_code'>('all');
  const [selectedMission, setSelectedMission] = useState<Mission | null>(null);

  const loadMissions = async () => {
    setIsLoadingMissions(true);
    try {
      const res = await missionService.getMissions(false);
      if (res.success && res.missions) {
        setMissions(res.missions);
        try {
          localStorage.setItem('pine_cached_missions_v1', JSON.stringify(res.missions));
        } catch {}
      }
    } catch (e) {
      console.warn('[UserProfileModal] Load missions error:', e);
    } finally {
      setIsLoadingMissions(false);
    }
  };

  useEffect(() => {
    if (isOpen && activeTab === 'missions') {
      loadMissions();
    }
  }, [isOpen, activeTab]);

  const filteredMissions = (missions || []).filter((m) => {
    const rewardTypeUpper = String(m.reward_type || '').toUpperCase();
    const isWalletMission =
      rewardTypeUpper === 'WALLET' || rewardTypeUpper === 'WALLET_CORE' || rewardTypeUpper === 'WALLET_BALANCE';
    if (!platformWalletEnabled && isWalletMission) return false;
    if (missionSearch.trim()) {
      const q = missionSearch.toLowerCase().trim();
      const matchTitle = (m.title || '').toLowerCase().includes(q);
      const matchDesc = (m.description || '').toLowerCase().includes(q);
      const matchCat = (m.category || '').toLowerCase().includes(q);
      if (!matchTitle && !matchDesc && !matchCat) return false;
    }
    if (missionFilter === 'active') {
      const isExpired = m.end_time ? new Date(m.end_time).getTime() < Date.now() : false;
      const isFull = (m.participants_count || 0) >= (m.max_participants || 99999);
      return m.status === 'ACTIVE' && !isExpired && !isFull;
    }
    if (missionFilter === 'reward_wallet') {
      return m.reward_type === 'WALLET' || m.reward_type === 'WALLET_CORE';
    }
    if (missionFilter === 'reward_code') {
      return m.reward_type === 'CODE' || m.reward_type === 'GIFTCODE';
    }
    return true;
  });

  // Form states
  const [displayName, setDisplayName] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [phone, setPhone] = useState('');

  // Password states
  const [oldPassword, setOldPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showOldPass, setShowOldPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);

  // Status & UI
  const [isSaving, setIsSaving] = useState(false);
  const [isCopiedUid, setIsCopiedUid] = useState(false);
  const [customAvatarInput, setCustomAvatarInput] = useState('');
  const [isVerifyingEmail, setIsVerifyingEmail] = useState(false);
  const [showEmailOtpInput, setShowEmailOtpInput] = useState(false);
  const [emailOtpCode, setEmailOtpCode] = useState('');
  const [isSendingEmailOtp, setIsSendingEmailOtp] = useState(false);

  const handleRequestEmailOtp = async () => {
    if (!currentUser) return;
    setIsSendingEmailOtp(true);
    try {
      const res = await dataService.verifyEmail(undefined, 'send_code');
      if (res.success) {
        setShowEmailOtpInput(true);
        onShowToast(
          t('userProfile.otpSentTitle'),
          res.message,
          'success'
        );
      } else {
        onShowToast(
          t('userProfile.otpSendFailedTitle'),
          res.message,
          'error'
        );
      }
    } catch (e: any) {
      onShowToast(
        t('userProfile.errorTitle'),
        e?.message || t('userProfile.otpSendError'),
        'error'
      );
    } finally {
      setIsSendingEmailOtp(false);
    }
  };

  const handleConfirmEmailOtp = async () => {
    if (!currentUser || !emailOtpCode.trim()) return;
    setIsVerifyingEmail(true);
    try {
      const res = await dataService.verifyEmail(emailOtpCode.trim());
      if (res.success && res.email_verified) {
        onShowToast(
          t('userProfile.successTitle'),
          res.message,
          'success'
        );
        confetti({
          particleCount: 50,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#10B981', '#3B82F6', '#F59E0B'],
        });
        const updated = dataService.getCurrentUser();
        if (updated) {
          onUpdateUser?.(updated);
        }
        setShowEmailOtpInput(false);
        setEmailOtpCode('');
      } else {
        onShowToast(
          t('userProfile.verifyFailedTitle'),
          res.message,
          'error'
        );
      }
    } catch (e: any) {
      onShowToast(
        t('userProfile.errorTitle'),
        e?.message || t('userProfile.otpVerifyError'),
        'error'
      );
    } finally {
      setIsVerifyingEmail(false);
    }
  };

  // Telegram states
  const [telegramStatus, setTelegramStatus] = useState<TelegramUserStatus | null>(null);
  const [isLoadingTelegram, setIsLoadingTelegram] = useState(false);
  const [isLinkingTelegram, setIsLinkingTelegram] = useState(false);
  const [isUnlinkingTelegram, setIsUnlinkingTelegram] = useState(false);
  const [linkTokenData, setLinkTokenData] = useState<{ token: string; bot_username: string; expires_in?: number; deep_link: string; link_url?: string } | null>(null);
  const [prefNewCode, setPrefNewCode] = useState(true);
  const [prefExpiring, setPrefExpiring] = useState(true);
  const [prefEvent, setPrefEvent] = useState(true);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);

  const loadTelegramStatus = async () => {
    const token = authService.getToken();
    if (!token) {
      setTelegramStatus({
        is_linked: false,
        telegram_username: null,
        telegram_linked_at: null,
        subscriptions: [],
      });
      return;
    }
    setIsLoadingTelegram(true);
    try {
      const res = await telegramService.getUserStatus(token);
      if (res) {
        setTelegramStatus(res);
        const types = res.subscriptions?.[0]?.notify_types?.split(',') || ['new_code', 'expiring', 'event'];
        setPrefNewCode(types.includes('new_code'));
        setPrefExpiring(types.includes('expiring'));
        setPrefEvent(types.includes('event'));
      }
    } catch (err) {
      console.error('Failed to load telegram status', err);
    } finally {
      setIsLoadingTelegram(false);
    }
  };

  useEffect(() => {
    if (activeTab === 'telegram' && isOpen) {
      loadTelegramStatus();
    }
  }, [activeTab, isOpen]);

  const handleGenerateTelegramLink = async () => {
    const token = authService.getToken();
    if (!token) {
      onShowToast(t('userProfile.notLoggedInTitle'), t('userProfile.telegramLoginRequired'), 'error');
      return;
    }
    setIsLinkingTelegram(true);
    try {
      const res = await telegramService.generateLinkToken(token);
      const linkUrl = res.link_url || res.deep_link || res.data?.link_url;
      if (res.success && linkUrl) {
        setLinkTokenData({
          link_url: linkUrl,
          deep_link: linkUrl,
          token: res.token || res.data?.token || '',
          bot_username: res.bot_username || res.data?.bot_username || 'CodeGameAdminbot',
        });
        onShowToast(t('userProfile.linkCreatedTitle'), t('userProfile.linkCreatedDesc'), 'success');
        window.open(linkUrl, '_blank');
      } else {
        onShowToast(t('userProfile.linkCreateErrorTitle'), res.error || t('userProfile.linkCreateErrorDesc'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('userProfile.connectionErrorTitle'), err.message || t('userProfile.serverConnectError'), 'error');
    } finally {
      setIsLinkingTelegram(false);
    }
  };

  const handleUnlinkTelegram = async () => {
    if (!(await appConfirm(t('userProfile.unlinkConfirm')))) return;
    const token = authService.getToken();
    if (!token) return;
    setIsUnlinkingTelegram(true);
    try {
      const res = await telegramService.unlinkTelegram(token);
      if (res.success) {
        onShowToast(t('userProfile.unlinkedTitle'), t('userProfile.unlinkedDesc'), 'info');
        setLinkTokenData(null);
        await loadTelegramStatus();
      } else {
        onShowToast(t('userProfile.unlinkErrorTitle'), res.error || t('userProfile.actionFailed'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('userProfile.connectionErrorTitle'), err.message, 'error');
    } finally {
      setIsUnlinkingTelegram(false);
    }
  };

  const handleSaveTelegramPrefs = async () => {
    const token = authService.getToken();
    if (!token) return;
    setIsSavingPrefs(true);
    try {
      const types: string[] = [];
      if (prefNewCode) types.push('new_code');
      if (prefExpiring) types.push('expiring');
      if (prefEvent) types.push('event');
      const res = await telegramService.updatePreferences(token, types.join(','));
      if (res.success) {
        onShowToast(t('userProfile.successTitle'), t('userProfile.telegramPrefsSaved'), 'success');
        await loadTelegramStatus();
      } else {
        onShowToast(t('userProfile.errorTitle'), res.error || t('userProfile.prefsSaveError'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('userProfile.connectionErrorTitle'), err.message, 'error');
    } finally {
      setIsSavingPrefs(false);
    }
  };

  const handleToggleGamePref = async (slug: string, type: 'new_code' | 'expiring' | 'event') => {
    const token = authService.getToken();
    if (!token) return;
    const sub = telegramStatus?.subscriptions.find((s) => s.game_slug === slug);
    const currentTypes = new Set(sub?.notify_types ? sub.notify_types.split(',') : ['new_code', 'expiring', 'event']);
    if (currentTypes.has(type)) {
      currentTypes.delete(type);
    } else {
      currentTypes.add(type);
    }
    const updatedString = Array.from(currentTypes).join(',');
    const res = await telegramService.updatePreferences(token, updatedString, slug);
    if (res.success) {
      await loadTelegramStatus();
    }
  };

  const handleUnfollowTelegramGame = async (slug: string) => {
    const token = authService.getToken();
    if (!token) return;
    try {
      const res = await telegramService.toggleFollowGame(token, slug, false);
      if (res.success) {
        onShowToast(t('userProfile.unfollowedTitle'), t('userProfile.unfollowedDesc'), 'info');
        await loadTelegramStatus();
      } else {
        onShowToast(t('userProfile.errorTitle'), res.error || t('userProfile.unfollowError'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('userProfile.connectionErrorTitle'), err.message, 'error');
    }
  };

  useEffect(() => {
    if (currentUser) {
      setDisplayName(currentUser.displayName || currentUser.username || '');
      setAvatarUrl(currentUser.avatar_url || '');
      setPhone(currentUser.phone || '');
      setCustomAvatarInput(currentUser.avatar_url || '');
    }
    setOldPassword('');
    setNewPassword('');
    setConfirmPassword('');
  }, [currentUser, isOpen]);

  // Sync real Core balance from Cloudflare D1 when opening the account modal
  useEffect(() => {
    if (isOpen && currentUser?.id) {
      const expectedUserId = currentUser.id;
      dataService.refreshCurrentUserBalance().then(() => {
        const freshUser = dataService.getCurrentUser();
        if (freshUser && freshUser.id === expectedUserId) {
          onUpdateUser?.(freshUser);
        }
      }).catch(() => {});
    }
  }, [isOpen, currentUser?.id, onUpdateUser]);

  if (!isOpen || !currentUser) return null;

  const userUid = currentUser.id ? `WCG-${currentUser.id.replace(/[^a-zA-Z0-9]/g, '').slice(-8).toUpperCase()}` : 'WCG-MEMBER';

  const handleCopyUid = () => {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(userUid);
      setIsCopiedUid(true);
      onShowToast(t('userProfile.uidCopiedTitle'), t('userProfile.uidCopiedDesc', { uid: userUid }), 'success');
      setTimeout(() => setIsCopiedUid(false), 2000);
    }
  };

  const handleSelectPreset = (url: string) => {
    setAvatarUrl(url);
    setCustomAvatarInput(url);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!displayName.trim()) {
      onShowToast(t('userProfile.errorTitle'), t('userProfile.displayNameRequired'), 'error');
      return;
    }

    if (newPassword) {
      if (newPassword.length < 8) {
        onShowToast(t('userProfile.errorTitle'), t('userProfile.passwordMinLength'), 'error');
        return;
      }
      if (newPassword !== confirmPassword) {
        onShowToast(t('userProfile.errorTitle'), t('userProfile.passwordMismatch'), 'error');
        return;
      }
    }

    setIsSaving(true);
    try {
      const res = await authService.updateProfile({
        displayName: displayName.trim(),
        avatar_url: avatarUrl.trim(),
        phone: phone.trim(),
        oldPassword: oldPassword ? oldPassword.trim() : undefined,
        newPassword: newPassword ? newPassword.trim() : undefined,
      });

      if (res.success && res.passwordChanged) {
        onShowToast(t('userProfile.successTitle'), res.message || t('userProfile.profileSaved'), 'success');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        authService.logout();
        onClose();
      } else if (res.success && res.user) {
        onUpdateUser?.(res.user);
        confetti({
          particleCount: 40,
          spread: 60,
          origin: { y: 0.6 },
          colors: ['#10B981', '#6366F1', '#F59E0B'],
        });
        onShowToast(t('userProfile.successTitle'), res.message || t('userProfile.profileSaved'), 'success');
        setOldPassword('');
        setNewPassword('');
        setConfirmPassword('');
        onClose();
      } else {
        onShowToast(t('userProfile.updateErrorTitle'), res.message || t('userProfile.saveChangesError'), 'error');
      }
    } catch {
      onShowToast(t('userProfile.systemErrorTitle'), t('userProfile.systemErrorDesc'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const roleLabel =
    currentUser.role === 'admin' || currentUser.role === 'SUPER_ADMIN'
      ? t('userProfile.roleAdmin')
      : currentUser.role === 'VIP'
      ? t('userProfile.roleVip')
      : t('userProfile.roleMember');

  const roleColor =
    currentUser.role === 'admin' || currentUser.role === 'SUPER_ADMIN'
      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-400 border-amber-500/30'
      : currentUser.role === 'VIP'
      ? 'bg-purple-500/15 text-purple-700 dark:text-purple-400 border-purple-500/30'
      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 border-emerald-500/30';

  if (typeof document === 'undefined') return null;

  return (
    <>
      <AccessibleModalShell
        isOpen={Boolean(isOpen && currentUser)}
        onClose={onClose}
        disableDismiss={Boolean(selectedMission)}
        labelledBy="user-profile-modal-title"
        backdropTone="dark"
        containerClassName="items-center justify-center p-2 sm:p-4 animate-fade-in"
        panelClassName="relative w-full max-w-2xl bg-card border border-border/90 rounded-3xl overflow-hidden shadow-2xl animate-scale-in max-h-[90dvh] flex flex-col"
      >
        {/* Ambient Top Glow */}
        <div className="absolute top-0 left-1/2 -translate-x-1/2 w-72 h-16 bg-primary/20 blur-2xl pointer-events-none" />

        {/* Modal Header */}
        <div className="p-4 sm:p-5 border-b border-border/80 flex items-center justify-between shrink-0 bg-card/95 backdrop-blur-md sticky top-0 z-20">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-primary/15 text-primary dark:text-primary-light border border-primary/30 flex items-center justify-center shadow-sm shrink-0">
              <User className="w-5 h-5 text-primary dark:text-primary-light" />
            </div>
            <div>
              <h3 id="user-profile-modal-title" className="font-heading font-black text-base sm:text-lg text-foreground flex items-center gap-2">
                <span>{t('userProfile.headerTitle')}</span>
                <Sparkles className="w-4 h-4 text-amber-500 dark:text-amber-400 animate-pulse" />
              </h3>
              <p className="text-[11px] sm:text-xs text-muted-foreground">
                {t('userProfile.headerSubtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted/80 transition-all cursor-pointer"
            aria-label={t('userProfile.close')}
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Tab Navigation - Smooth horizontal scroll on mobile when needed */}
        <div className="flex items-center border-b border-border/60 px-2 sm:px-6 bg-muted/30 shrink-0 overflow-x-auto scrollbar-none">
          <button
            type="button"
            onClick={() => setActiveTab('profile')}
            className={`py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'profile'
                ? 'border-primary text-primary-light bg-primary/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <User className="w-4 h-4" />
            <span>{t('userProfile.tabProfile')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('missions')}
            className={`py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'missions'
                ? 'border-amber-400 text-amber-600 dark:text-amber-400 bg-amber-500/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Award className="w-4 h-4 text-amber-600 dark:text-amber-400" />
            <span>{t('userProfile.tabMissions')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('telegram')}
            className={`py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'telegram'
                ? 'border-[#229ED9] text-[#229ED9] bg-[#229ED9]/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Send className="w-4 h-4 text-[#229ED9]" />
            <span>{t('userProfile.tabTelegram')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('security')}
            className={`py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'security'
                ? 'border-primary text-primary-light bg-primary/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <KeyRound className="w-4 h-4" />
            <span>{t('userProfile.tabSecurity')}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('ai_keys')}
            className={`py-3 px-3 sm:px-4 text-xs sm:text-sm font-bold border-b-2 transition-all flex items-center gap-1.5 sm:gap-2 cursor-pointer whitespace-nowrap shrink-0 ${
              activeTab === 'ai_keys'
                ? 'border-indigo-400 text-indigo-600 dark:text-indigo-400 bg-indigo-500/5'
                : 'border-transparent text-muted-foreground hover:text-foreground'
            }`}
          >
            <Sparkles className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>{t('userProfile.tabAiKeys')}</span>
          </button>
        </div>

        {/* Modal Scrollable Body */}
        <div className="overflow-y-auto p-4 sm:p-6 space-y-6 flex-1 text-xs sm:text-sm">
          {activeTab === 'profile' ? (
            <form onSubmit={handleSaveProfile} className="space-y-6">
              {/* 1. Identity & Card Overview */}
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-primary/10 via-accent/5 to-muted/40 border border-border/80 flex flex-col sm:flex-row items-center gap-4">
                {/* Avatar Preview with Glowing Frame */}
                <div className="relative group shrink-0">
                  <div className="w-20 h-20 sm:w-22 sm:h-22 rounded-2xl bg-muted overflow-hidden border-2 border-primary/50 shadow-md flex items-center justify-center p-1 bg-gradient-to-b from-card to-muted">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={t('userProfile.avatarAlt')}
                        className="w-full h-full object-cover rounded-xl"
                        onError={(e) => {
                          (e.target as HTMLImageElement).src = `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(displayName || 'User')}`;
                        }}
                      />
                    ) : (
                      <User className="w-10 h-10 text-muted-foreground" />
                    )}
                  </div>
                  <span className="absolute bottom-1 right-1 w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-card shadow-sm" />
                </div>

                {/* Info Text & Badges */}
                <div className="flex-1 text-center sm:text-left space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                    <h4 className="text-base sm:text-lg font-black text-foreground truncate">
                      {displayName || currentUser.username}
                    </h4>
                    <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${roleColor}`}>
                      {roleLabel}
                    </span>
                  </div>

                  {/* UID Box with One-Click Copy */}
                  <div className="flex items-center justify-center sm:justify-start gap-2">
                    <span className="text-[11px] text-muted-foreground">{t('userProfile.uidLabel')}</span>
                    <button
                      type="button"
                      onClick={handleCopyUid}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-card hover:bg-muted border border-border text-foreground font-mono font-bold text-xs transition-all active:scale-95 cursor-pointer shadow-sm"
                      title={t('userProfile.copyUid')}
                    >
                      <span>{userUid}</span>
                      {isCopiedUid ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <Copy className="w-3.5 h-3.5 text-muted-foreground" />
                      )}
                    </button>
                  </div>

                  {/* Core Balance Box */}
                  {platformWalletEnabled && (
                  <div className="flex items-center justify-center sm:justify-start gap-3 pt-1">
                    <div className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Coins className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                      <span>{t('userProfile.balanceLabel')}</span>
                      <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
                        {formatCore(currentUser.wallet_balance)}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenWallet();
                      }}
                      className="text-[11px] text-primary-light hover:underline font-bold flex items-center gap-1 cursor-pointer"
                    >
                      <Wallet className="w-3 h-3" />
                      <span>{t('userProfile.topUp')}</span>
                    </button>
                  </div>
                  )}

                  {/* Buyer Trust Score & Postpaid Eligibility Pill */}
                  {(() => {
                    const trust = getClientTrustTier(currentUser.trust_score, 70);
                    const postpaidOk = trust.score >= 60;
                    return (
                      <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1 text-[11px]">
                        <span className="inline-flex items-center gap-1 text-muted-foreground font-semibold">
                          <Shield className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                          <span>{t('trust.scoreLabel')}:</span>
                          <strong className="font-mono text-foreground">{trust.score}/100</strong>
                        </span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${trust.badgeClass}`}>
                          {t(`trust.tiers.${trust.tier}`)}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-semibold border ${
                            postpaidOk
                              ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/25'
                              : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/25'
                          }`}
                        >
                          {postpaidOk
                            ? t('trust.postpaidEligible', { score: trust.score })
                            : t('trust.postpaidBlocked')}
                        </span>
                      </div>
                    );
                  })()}

                  {/* Quick Action: Code Vault & Seller Center */}
                  <div className="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-2 border-t border-border/40">
                    {onOpenReceivedCodes && (
                      <button
                        type="button"
                        onClick={() => {
                          onClose();
                          onOpenReceivedCodes();
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/20 to-emerald-500/20 hover:from-amber-500/30 hover:to-emerald-500/30 text-foreground border border-amber-500/30 text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                      >
                        <Package className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>{t('userProfile.myCodes')}</span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 bg-emerald-500/20 px-2 py-0.5 rounded-full border border-emerald-500/30 flex items-center gap-1">
                          <Target className="w-2.5 h-2.5" />
                          {t('userProfile.giftCodesBadge')}
                        </span>
                      </button>
                    )}

                    {/* Seller Center section (§1: visible to every signed-in member) */}
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        if (onNavigateToSellerCenter) onNavigateToSellerCenter();
                        else window.open(getSellerPortalHref(language), '_blank', 'noopener,noreferrer');
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-purple-500/20 to-indigo-500/20 hover:from-purple-500/30 hover:to-indigo-500/30 text-purple-800 dark:text-purple-200 border border-purple-500/40 text-xs font-bold transition-all cursor-pointer shadow-sm active:scale-95"
                    >
                      <Store className="w-3.5 h-3.5 text-purple-600 dark:text-purple-400" />
                      <span>{t('userProfile.sellerChannel')}</span>
                      <span className="text-[10px] text-purple-700 dark:text-purple-300 bg-purple-500/30 px-2 py-0.5 rounded-full border border-purple-500/40 font-semibold">
                        {t('userProfile.storeBadge')}
                      </span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Shortcuts: Missions, Seller Center & Utilities */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onNavigateToSellerCenter) onNavigateToSellerCenter();
                    else window.open(getSellerPortalHref(language), '_blank', 'noopener,noreferrer');
                  }}
                  className="p-2.5 rounded-xl bg-purple-500/10 hover:bg-purple-500/20 border border-purple-500/30 text-purple-700 dark:text-purple-300 font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm col-span-2 sm:col-span-1"
                >
                  <Store className="w-5 h-5 text-purple-600 dark:text-purple-400 group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.sellerChannel')}</span>
                  <span className="text-[9px] font-normal text-purple-400/80">{t('userProfile.sellerChannelDesc')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('missions')}
                  className="p-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm"
                >
                  <Award className="w-5 h-5 text-amber-600 dark:text-amber-400 group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.tabMissions')}</span>
                  <span className="text-[9px] font-normal text-amber-400/80">{t('userProfile.missionsShortcutDesc')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('telegram')}
                  className="p-2.5 rounded-xl bg-[#229ED9]/10 hover:bg-[#229ED9]/20 border border-[#229ED9]/30 text-[#229ED9] font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm"
                >
                  <Send className="w-5 h-5 text-[#229ED9] group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.tabTelegram')}</span>
                  <span className="text-[9px] font-normal text-[#229ED9]/80">{t('userProfile.telegramShortcutDesc')}</span>
                </button>

                {platformWalletEnabled && (
                <button
                  type="button"
                  onClick={onOpenWallet}
                  className="p-2.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm"
                >
                  <Wallet className="w-5 h-5 text-emerald-600 dark:text-emerald-400 group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.walletShortcut')}</span>
                  <span className="text-[9px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">{formatCore(currentUser.wallet_balance)}</span>
                </button>
                )}

                <button
                  type="button"
                  onClick={() => setActiveTab('security')}
                  className="p-2.5 rounded-xl bg-card hover:bg-muted border border-border text-foreground font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm"
                >
                  <KeyRound className="w-5 h-5 text-primary-light group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.securityShortcut')}</span>
                  <span className="text-[9px] font-normal text-muted-foreground">{t('userProfile.securityShortcutDesc')}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('ai_keys')}
                  className="p-2.5 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 font-bold text-xs flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer active:scale-95 group shadow-sm"
                >
                  <Sparkles className="w-5 h-5 text-indigo-600 dark:text-indigo-400 group-hover:scale-110 transition-transform" />
                  <span className="text-center font-bold">{t('userProfile.tabAiKeys')}</span>
                  <span className="text-[9px] font-normal text-indigo-300/80">{t('userProfile.aiKeysShortcutDesc')}</span>
                </button>
              </div>

              {/* 2. Choose Avatar Presets (12 Game Chibi/Cyber Characters) */}
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                    <ImageIcon className="w-4 h-4 text-primary-light" />
                    <span>{t('userProfile.avatarGalleryLabel')}</span>
                  </label>
                  <span className="text-[11px] text-muted-foreground">{t('userProfile.avatarGalleryHint')}</span>
                </div>

                <div className="grid grid-cols-4 sm:grid-cols-6 gap-2 sm:gap-2.5 p-3 rounded-2xl bg-muted/30 border border-border/60">
                  {AVATAR_PRESETS.map((preset) => {
                    const isSelected = avatarUrl === preset.url;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => handleSelectPreset(preset.url)}
                        className={`flex flex-col items-center gap-1 p-1.5 rounded-xl border transition-all cursor-pointer group ${
                          isSelected
                            ? 'bg-primary/20 border-primary shadow-sm scale-105 ring-2 ring-primary/40'
                            : 'bg-card hover:bg-muted border-border/80 hover:border-primary/40'
                        }`}
                        title={t(preset.nameKey)}
                      >
                        <div className="w-10 h-10 sm:w-11 sm:h-11 rounded-lg overflow-hidden bg-card border border-border/60">
                          <img
                            src={preset.url}
                            alt={t(preset.nameKey)}
                            className="w-full h-full object-cover group-hover:scale-110 transition-transform"
                          />
                        </div>
                        <span className="text-[9px] font-bold text-slate-300 truncate w-full text-center">
                          {t(preset.nameKey)}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {/* Custom Avatar Link Input */}
                <div className="pt-1">
                  <input
                    type="url"
                    value={customAvatarInput}
                    onChange={(e) => {
                      setCustomAvatarInput(e.target.value);
                      setAvatarUrl(e.target.value);
                    }}
                    placeholder={t('userProfile.customAvatarPlaceholder')}
                    className="w-full px-3.5 py-2 text-xs rounded-xl bg-muted/60 border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {/* 3. Character & Account Details Form */}
              <div className="space-y-4">
                {/* Character Name / Display Name */}
                <div className="space-y-1.5">
                  <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                    <User className="w-4 h-4 text-primary-light" />
                    <span>{t('userProfile.displayNameLabel')}</span>
                    <span className="text-rose-500">*</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={50}
                    placeholder={t('userProfile.displayNamePlaceholder')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-medium"
                  />
                  <p className="text-[11px] text-muted-foreground">
                    {t('userProfile.displayNameHint')}
                  </p>
                </div>

                {/* Read-Only: Username & Email */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="font-bold text-muted-foreground text-xs flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-muted-foreground" />
                      <span>{t('userProfile.usernameLabel')}</span>
                    </label>
                    <input
                      type="text"
                      disabled
                      value={currentUser.username || 'user'}
                      className="w-full px-3.5 py-2 rounded-xl bg-muted/50 border border-border text-muted-foreground font-mono text-xs cursor-not-allowed"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="font-bold text-muted-foreground text-xs flex items-center gap-1.5">
                        <Mail className="w-3.5 h-3.5 text-muted-foreground" />
                        <span>{t('userProfile.emailLabel')}</span>
                      </label>
                      {currentUser.email_verified ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" />
                          <span>{t('userProfile.emailVerified')}</span>
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-[10px] font-bold flex items-center gap-1">
                          <AlertCircle className="w-3 h-3" />
                          <span>{t('userProfile.emailUnverified')}</span>
                        </span>
                      )}
                    </div>
                    <input
                      type="text"
                      disabled
                      value={currentUser.email || t('userProfile.emailNotSet')}
                      className="w-full px-3.5 py-2 rounded-xl bg-muted/50 border border-border text-muted-foreground font-mono text-xs cursor-not-allowed"
                    />
                    {!currentUser.email_verified && (
                      <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 mt-1.5 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 leading-tight">
                            {t('userProfile.verifyEmailPromptPrefix')} <strong>{t('userProfile.verifyEmailPromptOffer')}</strong>
                          </div>
                          {!showEmailOtpInput && (
                            <button
                              type="button"
                              disabled={isSendingEmailOtp || !currentUser.email}
                              onClick={handleRequestEmailOtp}
                              className="px-2.5 py-1 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs shrink-0 cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                            >
                              {isSendingEmailOtp ? t('userProfile.sending') : t('userProfile.verifyNow')}
                            </button>
                          )}
                        </div>

                        {showEmailOtpInput && (
                          <div className="flex items-center gap-1.5 pt-1 border-t border-amber-500/20">
                            <input
                              type="text"
                              maxLength={6}
                              value={emailOtpCode}
                              onChange={(e) => setEmailOtpCode(e.target.value)}
                              placeholder={t('userProfile.otpPlaceholder')}
                              className="w-32 px-2.5 py-1 text-center font-mono text-xs rounded-lg bg-card border border-primary/50 text-foreground"
                            />
                            <button
                              type="button"
                              disabled={isVerifyingEmail || emailOtpCode.trim().length !== 6}
                              onClick={handleConfirmEmailOtp}
                              className="px-2.5 py-1 rounded-lg bg-primary hover:bg-primary/90 text-primary-foreground font-bold text-xs cursor-pointer transition-all active:scale-95 disabled:opacity-50"
                            >
                              {isVerifyingEmail ? t('userProfile.verifying') : t('userProfile.confirmOtp')}
                            </button>
                            <button
                              type="button"
                              disabled={isSendingEmailOtp}
                              onClick={handleRequestEmailOtp}
                              className="text-[11px] text-muted-foreground hover:text-foreground underline px-1 cursor-pointer"
                            >
                              {isSendingEmailOtp ? t('userProfile.sending') : t('userProfile.resend')}
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                    {currentUser.email_verified && (
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-1 font-medium">
                        <Check className="w-3 h-3 shrink-0" />
                        <span>{t('userProfile.emailVerifiedNote')}</span>
                      </p>
                    )}
                  </div>
                </div>

                {/* Contact Phone Number */}
                <div className="space-y-1.5">
                  <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>{t('userProfile.phoneLabel')}</span>
                  </label>
                  <input
                    type="tel"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder={t('userProfile.phonePlaceholder')}
                    className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-medium"
                  />
                </div>
              </div>

              {/* 4. Appearance & Display Language Settings */}
              <div className="space-y-3 p-4 rounded-2xl bg-muted/30 border border-border/80">
                <div className="flex items-center justify-between border-b border-border/60 pb-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="w-4 h-4 text-primary-light" />
                    <h4 className="font-bold text-foreground text-xs sm:text-sm">
                      {t('userProfileTheme.heading')}
                    </h4>
                  </div>
                  <span className="text-[10px] text-muted-foreground">{t('userProfileTheme.subtitle')}</span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* Light / Dark Theme Mode */}
                  <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-card border border-border/60">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center text-primary-light shrink-0">
                        {isDarkMode ? <Moon className="w-4 h-4 text-indigo-600 dark:text-indigo-400" aria-hidden="true" /> : <Sun className="w-4 h-4 text-amber-600 dark:text-amber-400" aria-hidden="true" />}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-foreground text-xs truncate">
                          {isDarkMode ? t('userProfileTheme.darkTitle') : t('userProfileTheme.lightTitle')}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate">
                          {isDarkMode ? t('userProfileTheme.darkDesc') : t('userProfileTheme.lightDesc')}
                        </div>
                      </div>
                    </div>
                    {onToggleTheme && (
                      <button
                        type="button"
                        onClick={onToggleTheme}
                        className="px-3 py-1.5 rounded-lg text-xs font-bold bg-primary/20 hover:bg-primary/30 text-primary-light border border-primary/40 transition-all cursor-pointer active:scale-95 shrink-0 whitespace-nowrap"
                      >
                        {isDarkMode ? t('userProfileTheme.switchToLightBtn') : t('userProfileTheme.switchToDarkBtn')}
                      </button>
                    )}
                  </div>

                  {/* System Language */}
                  <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-card border border-border/60">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <div className="w-8 h-8 rounded-lg bg-muted border border-border flex items-center justify-center text-secondary shrink-0">
                        <Globe className="w-4 h-4 text-secondary" aria-hidden="true" />
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-foreground text-xs truncate">{t('userProfileTheme.languageTitle')}</div>
                        <div className="text-[10px] text-muted-foreground truncate">{t('userProfileTheme.languageDesc')}</div>
                      </div>
                    </div>
                    <LanguageSelector variant="pill" className="max-w-full min-w-0" />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex flex-col sm:flex-row items-center justify-between gap-3 border-t border-border/60">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (typeof onLogout === 'function') {
                      onLogout();
                    } else {
                      authService.logout();
                      window.location.reload();
                    }
                  }}
                  className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 font-bold border border-rose-500/30 flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 text-xs sm:text-sm"
                >
                  <LogOut className="w-4 h-4" />
                  <span>{t('userProfile.logout')}</span>
                </button>

                <div className="flex items-center gap-2 w-full sm:w-auto">
                  <button
                    type="button"
                    onClick={onClose}
                    className="flex-1 sm:flex-none px-4 py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold border border-border transition-all cursor-pointer text-xs sm:text-sm"
                  >
                    {t('userProfile.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving}
                    className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold shadow-glow-primary flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 text-xs sm:text-sm disabled:opacity-50"
                  >
                    {isSaving ? (
                      <>
                        <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        <span>{t('userProfile.saving')}</span>
                      </>
                    ) : (
                      <>
                        <Save className="w-4 h-4" />
                        <span>{t('userProfile.saveChanges')}</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            </form>

          ) : activeTab === 'missions' ? (
            /* TAB 2: REWARD MISSIONS */
            <div className="space-y-4 animate-fade-in">
              {/* Missions Header */}
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-amber-500/15 via-rose-500/10 to-muted/40 border border-amber-500/25 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <Award className="w-5 h-5 text-amber-600 dark:text-amber-400" />
                    <h4 className="font-heading font-black text-sm sm:text-base text-foreground">
                      {t('userProfile.missionsTitle')}
                    </h4>
                  </div>
                  <p className="text-[11px] sm:text-xs text-muted-foreground leading-relaxed">
                    {t('userProfile.missionsDesc')}
                  </p>
                </div>
                {onOpenReceivedCodes && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenReceivedCodes('missions');
                    }}
                    className="px-3 py-1.5 rounded-xl bg-card hover:bg-muted border border-border text-foreground text-xs font-bold transition-all cursor-pointer shadow-sm flex items-center gap-1.5 shrink-0"
                  >
                    <Package className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>{t('userProfile.receivedCodes')}</span>
                  </button>
                )}
              </div>

              {/* Toolbar: Search & Filters */}
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    value={missionSearch}
                    onChange={(e) => setMissionSearch(e.target.value)}
                    placeholder={t('userProfile.missionSearchPlaceholder')}
                    className="w-full pl-9 pr-3 py-2 rounded-xl bg-muted/50 border border-border text-foreground text-xs placeholder:text-muted-foreground focus:outline-none focus:ring-1 focus:ring-primary"
                  />
                  {missionSearch && (
                    <button
                      type="button"
                      onClick={() => setMissionSearch('')}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground text-xs p-1"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                  <button
                    type="button"
                    onClick={() => setMissionFilter('all')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      missionFilter === 'all'
                        ? 'bg-primary text-white shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t('userProfile.filterAll')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setMissionFilter('active')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      missionFilter === 'active'
                        ? 'bg-emerald-500 text-white shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t('userProfile.filterActive')}
                  </button>
                  {platformWalletEnabled && (
                  <button
                    type="button"
                    onClick={() => setMissionFilter('reward_wallet')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      missionFilter === 'reward_wallet'
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t('userProfile.filterWallet')}
                  </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setMissionFilter('reward_code')}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer whitespace-nowrap ${
                      missionFilter === 'reward_code'
                        ? 'bg-amber-500 text-white shadow-sm'
                        : 'bg-muted/60 text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {t('userProfile.filterCode')}
                  </button>
                </div>
              </div>

              {/* Missions List */}
              {isLoadingMissions ? (
                <div className="p-8 text-center text-muted-foreground space-y-2">
                  <RefreshCw className="w-6 h-6 mx-auto animate-spin text-primary" />
                  <p className="text-xs">{t('userProfile.missionsLoading')}</p>
                </div>
              ) : filteredMissions.length === 0 ? (
                <div className="p-8 rounded-2xl bg-muted/20 border border-border/60 text-center space-y-2">
                  <Award className="w-8 h-8 mx-auto text-muted-foreground/60" />
                  <p className="font-bold text-foreground text-xs sm:text-sm">{t('userProfile.missionsEmptyTitle')}</p>
                  <p className="text-[11px] text-muted-foreground">
                    {t('userProfile.missionsEmptyDesc')}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredMissions.map((m) => {
                    const isWallet = m.reward_type === 'WALLET' || m.reward_type === 'WALLET_CORE';
                    return (
                      <div
                        key={m.id}
                        className="p-3.5 sm:p-4 rounded-2xl bg-card border border-border hover:border-primary/50 transition-all shadow-sm space-y-3 group"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5 mb-1">
                              {isWallet ? (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                  <Wallet className="w-3 h-3" />
                                  +{(Number(m.reward_amount || m.reward_value) || 0).toLocaleString(intlLocale)} Core
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                                  <Gift className="w-3 h-3" />
                                  {t('userProfile.rewardGiftcodeVip')}
                                </span>
                              )}
                              <span className="text-[10px] text-muted-foreground font-mono">
                                {m.category || t('userProfile.missionCategoryDefault')}
                              </span>
                            </div>
                            <h5 className="font-bold text-foreground text-xs sm:text-sm line-clamp-1 group-hover:text-primary-light transition-colors">
                              {m.title}
                            </h5>
                            {m.description && (
                              <p className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5">
                                {m.description}
                              </p>
                            )}
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-2 border-t border-border/50 text-[11px]">
                          <div className="flex items-center gap-2 text-muted-foreground">
                            <span className="flex items-center gap-1">
                              <Target className="w-3 h-3 text-primary-light" />
                              <span>{t('userProfile.missionSlots', { count: m.participants_count || 0, max: m.max_participants || '∞' })}</span>
                            </span>
                            {m.end_time && (
                              <span className="flex items-center gap-1 text-slate-400 hidden xs:inline-flex">
                                <Clock className="w-3 h-3" />
                                <span>{t('userProfile.missionExpires', { date: new Date(m.end_time).toLocaleDateString(intlLocale) })}</span>
                              </span>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() => setSelectedMission(m)}
                            className="px-3 py-1.5 rounded-xl bg-primary hover:bg-primary-hover text-white text-xs font-bold transition-all cursor-pointer shadow-sm flex items-center gap-1 active:scale-95"
                          >
                            <span>{t('userProfile.doMission')}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'telegram' ? (
            /* TAB 3: TELEGRAM NOTIFICATIONS */
            <div className="space-y-4 animate-fade-in">
              {/* 1. Official Pine Universal Mall Telegram Notification Channel */}
              <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-[#229ED9]/20 via-[#229ED9]/10 to-card border border-[#229ED9]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 shadow-sm">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-2xl bg-[#229ED9] text-white flex items-center justify-center shrink-0 shadow-md">
                    <Send className="w-5 h-5 -rotate-12" />
                  </div>
                  <div>
                    <h4 className="font-heading font-black text-sm sm:text-base text-foreground flex items-center gap-1.5">
                      <span>{t('userProfile.telegramChannelTitle')}</span>
                      <span className="px-1.5 py-0.2 rounded-full text-[9px] font-black bg-[#229ED9] text-white">
                        OFFICIAL
                      </span>
                    </h4>
                    <p className="text-[11px] sm:text-xs text-muted-foreground mt-0.5 leading-relaxed">
                      {t('userProfile.telegramChannelDesc')}
                    </p>
                  </div>
                </div>
                {getActiveBrandIdentity().telegramUrl && !/webcodegame_vn/i.test(getActiveBrandIdentity().telegramUrl) && (
                  <a
                    href={getActiveBrandIdentity().telegramUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="w-full sm:w-auto px-4 py-2 rounded-xl bg-[#229ED9] hover:bg-[#1f8ec4] text-white text-xs font-bold transition-all flex items-center justify-center gap-1.5 shadow-md active:scale-95 shrink-0"
                  >
                    <span>{t('userProfile.joinChannel')}</span>
                    <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>

              {/* 2. Personal Notification Bot & Followed Games Manager */}
              <div className="space-y-5">
              {isLoadingTelegram ? (
                <div className="p-8 text-center space-y-3">
                  <div className="w-8 h-8 mx-auto border-3 border-[#229ED9]/30 border-t-[#229ED9] rounded-full animate-spin" />
                  <p className="text-xs text-muted-foreground">{t('userProfile.telegramLoading')}</p>
                </div>
              ) : (
                <>
                  {/* Block 1: Telegram Link Status */}
                  {telegramStatus?.is_linked ? (
                    <>
                      {/* Linked Banner */}
                      <div className="p-4 sm:p-5 rounded-2xl bg-[#229ED9]/10 border border-[#229ED9]/30 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 rounded-2xl bg-[#229ED9]/20 text-[#229ED9] flex items-center justify-center border border-[#229ED9]/40 shadow-sm shrink-0">
                            <Send className="w-6 h-6" />
                          </div>
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="font-extrabold text-foreground text-sm">
                                {telegramStatus.telegram_username ? `@${telegramStatus.telegram_username.replace(/^@/, '')}` : t('userProfile.telegramLinkedFallback')}
                              </span>
                              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                                {t('userProfile.statusActive')}
                              </span>
                            </div>
                            <p className="text-[11px] text-muted-foreground mt-0.5">
                              {t('userProfile.linkedSince', { date: telegramStatus.telegram_linked_at ? formatFullDateTime(telegramStatus.telegram_linked_at) : t('userProfile.recently') })}
                            </p>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleUnlinkTelegram}
                          disabled={isUnlinkingTelegram}
                          className="px-3.5 py-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-bold transition-all cursor-pointer flex items-center gap-1.5 active:scale-95 disabled:opacity-50"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          <span>{isUnlinkingTelegram ? t('userProfile.unlinking') : t('userProfile.unlink')}</span>
                        </button>
                      </div>

                      {/* Personal Notification Preferences */}
                      <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border space-y-4">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <Bell className="w-4 h-4 text-[#229ED9]" />
                            <h4 className="font-bold text-foreground text-xs sm:text-sm">{t('userProfile.dmPrefsTitle')}</h4>
                          </div>
                          <span className="text-[10px] text-muted-foreground">{t('userProfile.dmPrefsHours')}</span>
                        </div>

                        <div className="space-y-2.5">
                          <label className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/40 hover:bg-muted cursor-pointer transition-colors">
                            <input
                              type="checkbox"
                              checked={prefNewCode}
                              onChange={(e) => setPrefNewCode(e.target.checked)}
                              className="w-4 h-4 rounded text-[#229ED9] focus:ring-[#229ED9]"
                            />
                            <div className="flex-1 text-xs">
                              <p className="font-bold text-foreground">{t('userProfile.prefNewCodeTitle')}</p>
                              <p className="text-[11px] text-muted-foreground">{t('userProfile.prefNewCodeDesc')}</p>
                            </div>
                          </label>

                          <label className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/40 hover:bg-muted cursor-pointer transition-colors">
                            <input
                              type="checkbox"
                              checked={prefExpiring}
                              onChange={(e) => setPrefExpiring(e.target.checked)}
                              className="w-4 h-4 rounded text-[#229ED9] focus:ring-[#229ED9]"
                            />
                            <div className="flex-1 text-xs">
                              <p className="font-bold text-foreground">{t('userProfile.prefExpiringTitle')}</p>
                              <p className="text-[11px] text-muted-foreground">{t('userProfile.prefExpiringDesc')}</p>
                            </div>
                          </label>

                          <label className="flex items-center gap-3 p-2.5 rounded-xl bg-muted/40 hover:bg-muted cursor-pointer transition-colors">
                            <input
                              type="checkbox"
                              checked={prefEvent}
                              onChange={(e) => setPrefEvent(e.target.checked)}
                              className="w-4 h-4 rounded text-[#229ED9] focus:ring-[#229ED9]"
                            />
                            <div className="flex-1 text-xs">
                              <p className="font-bold text-foreground">{t('userProfile.prefEventTitle')}</p>
                              <p className="text-[11px] text-muted-foreground">{t('userProfile.prefEventDesc')}</p>
                            </div>
                          </label>
                        </div>

                        <div className="flex justify-end pt-2 border-t border-border/60">
                          <button
                            type="button"
                            onClick={handleSaveTelegramPrefs}
                            disabled={isSavingPrefs}
                            className="px-4 py-2 rounded-xl bg-[#229ED9] hover:bg-[#1f8ec4] text-white text-xs font-bold transition-all cursor-pointer shadow-sm disabled:opacity-50"
                          >
                            {isSavingPrefs ? t('userProfile.saving') : t('userProfile.savePrefs')}
                          </button>
                        </div>
                      </div>
                    </>
                  ) : (
                    /* Unlinked Banner */
                    <div className="space-y-4">
                      <div className="p-5 rounded-2xl bg-gradient-to-br from-[#229ED9]/15 via-accent/5 to-muted/40 border border-[#229ED9]/30 text-center space-y-3">
                        <div className="w-12 h-12 mx-auto rounded-2xl bg-[#229ED9]/20 text-[#229ED9] flex items-center justify-center border border-[#229ED9]/30 shadow-sm">
                          <Send className="w-6 h-6" />
                        </div>
                        <div>
                          <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 mb-1.5">
                            {t('userProfile.linkStatusUnlinked')}
                          </div>
                          <h4 className="font-extrabold text-foreground text-sm sm:text-base">
                            {t('userProfile.linkTelegramTitle')}
                          </h4>
                          <p className="text-xs text-muted-foreground mt-1 max-w-md mx-auto leading-relaxed">
                            {t('userProfile.linkTelegramDesc')}
                          </p>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-left pt-2">
                          <div className="p-2.5 rounded-xl bg-card border border-border text-[11px] space-y-1">
                            <p className="font-bold text-foreground">⚡ {t('userProfile.featureInstantTitle')}</p>
                            <p className="text-muted-foreground">{t('userProfile.featureInstantDesc')}</p>
                          </div>
                          <div className="p-2.5 rounded-xl bg-card border border-border text-[11px] space-y-1">
                            <p className="font-bold text-foreground">⏰ {t('userProfile.featureExpiryTitle')}</p>
                            <p className="text-muted-foreground">{t('userProfile.featureExpiryDesc')}</p>
                          </div>
                          <div className="p-2.5 rounded-xl bg-card border border-border text-[11px] space-y-1">
                            <p className="font-bold text-foreground">🎯 {t('userProfile.featureFlexibleTitle')}</p>
                            <p className="text-muted-foreground">{t('userProfile.featureFlexibleDesc')}</p>
                          </div>
                        </div>

                        <div className="pt-2">
                          <button
                            type="button"
                            onClick={handleGenerateTelegramLink}
                            disabled={isLinkingTelegram}
                            className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-[#229ED9] hover:bg-[#1f8ec4] text-white font-extrabold text-xs sm:text-sm shadow-md transition-all cursor-pointer active:scale-95 flex items-center justify-center gap-2 mx-auto disabled:opacity-50"
                          >
                            <Send className="w-4 h-4" />
                            <span>{isLinkingTelegram ? t('userProfile.creatingLink') : t('userProfile.linkTelegramNow')}</span>
                          </button>
                        </div>
                      </div>

                      {linkTokenData && (
                        <div className="p-4 rounded-2xl bg-card border border-[#229ED9]/50 space-y-3 animate-fade-in">
                          <div className="flex items-center justify-between">
                            <span className="font-bold text-foreground text-xs">{t('userProfile.oneTimeLinkCode')}</span>
                            <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">{t('userProfile.expiresIn15')}</span>
                          </div>

                          <div className="flex flex-col sm:flex-row items-center gap-2">
                            <a
                              href={linkTokenData.deep_link || linkTokenData.link_url}
                              target="_blank"
                              rel="noreferrer"
                              className="w-full sm:flex-1 py-2.5 px-4 rounded-xl bg-[#229ED9] hover:bg-[#1f8ec4] text-white font-extrabold text-xs text-center flex items-center justify-center gap-2 shadow-sm transition-all"
                            >
                              <ExternalLink className="w-4 h-4" />
                              <span>{t('userProfile.openBotStart')}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() => loadTelegramStatus()}
                              className="w-full sm:w-auto py-2.5 px-4 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold text-xs border border-border cursor-pointer transition-all"
                            >
                              {t('userProfile.startDone')}
                            </button>
                          </div>

                          <p className="text-[11px] text-muted-foreground text-center">
                            {t('userProfile.orSendToBot')} <strong className="text-foreground">@{linkTokenData.bot_username || 'CodeGameAdminbot'}</strong>:
                            <code className="block mt-1 font-mono text-xs bg-muted p-1.5 rounded-lg text-[#229ED9] select-all">
                              /start link_{linkTokenData.token}
                            </code>
                          </p>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Block 2: Followed Games (Shown for both linked and unlinked users) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Bell className="w-4 h-4 text-amber-600 dark:text-amber-400" />
                        <h4 className="font-bold text-foreground text-xs sm:text-sm">{t('userProfile.followedGamesTitle')}</h4>
                      </div>
                      <span className="text-[11px] font-mono font-bold text-muted-foreground px-2 py-0.5 rounded-md bg-muted">
                        {t('userProfile.followedGamesCount', { count: telegramStatus?.subscriptions?.length || 0 })}
                      </span>
                    </div>

                    {telegramStatus?.subscriptions && telegramStatus.subscriptions.length > 0 ? (
                      <div className="divide-y divide-border/50 max-h-64 overflow-y-auto pr-1">
                        {telegramStatus.subscriptions.map((sub) => {
                          const gameInfo = dataService.getGames().find(
                            (g) => (g.slug || g.id || '').toLowerCase() === sub.game_slug.toLowerCase()
                          );
                          const types = sub.notify_types ? sub.notify_types.split(',') : ['new_code', 'expiring', 'event'];
                          const hasNewCode = types.includes('new_code');
                          const hasExpiring = types.includes('expiring');
                          const hasEvent = types.includes('event');

                          return (
                            <div
                              key={sub.game_slug}
                              className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 group"
                            >
                              <div className="flex items-center gap-3 min-w-0 flex-1">
                                <div className="w-10 h-10 rounded-xl overflow-hidden bg-slate-800 border border-border/80 shrink-0">
                                  <img
                                    src={(gameInfo?.icon_url && !gameInfo.icon_url.startsWith('/game_icons/')) ? gameInfo.icon_url : '/package-placeholder.svg'}
                                    alt={gameInfo?.name || sub.game_slug}
                                    className="w-full h-full object-cover"
                                    onError={(e) => {
                                      const el = e.currentTarget as HTMLImageElement;
                                      el.onerror = null;
                                      el.src = '/package-placeholder.svg';
                                    }}
                                  />
                                </div>
                                <div className="min-w-0 flex-1">
                                  <a
                                    href={`/store?game=${encodeURIComponent(sub.game_slug)}`}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-bold text-xs sm:text-sm text-foreground hover:text-indigo-400 transition-colors flex items-center gap-1.5 truncate"
                                    title={gameInfo?.name || sub.game_slug}
                                  >
                                    <span className="truncate">{gameInfo?.name || sub.game_slug}</span>
                                    <ExternalLink className="w-3 h-3 shrink-0 opacity-60" />
                                  </a>
                                  <p className="text-[10px] text-muted-foreground font-mono truncate">
                                    {sub.game_slug}
                                  </p>
                                </div>
                              </div>

                              {/* 3 per-game notification toggles */}
                              <div className="flex items-center gap-1.5 shrink-0 self-end sm:self-auto">
                                <button
                                  type="button"
                                  onClick={() => handleToggleGamePref(sub.game_slug, 'new_code')}
                                  title={`${t('userProfile.toggleNewCode')}: ${hasNewCode ? t('userProfile.stateOn') : t('userProfile.stateOff')}`}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                    hasNewCode
                                      ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                                      : 'bg-muted/40 border-border text-muted-foreground'
                                  }`}
                                >
                                  {t('userProfile.toggleNewCode')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleGamePref(sub.game_slug, 'expiring')}
                                  title={`${t('userProfile.toggleExpiring')}: ${hasExpiring ? t('userProfile.stateOn') : t('userProfile.stateOff')}`}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                    hasExpiring
                                      ? 'bg-amber-500/15 border-amber-500/40 text-amber-600 dark:text-amber-400'
                                      : 'bg-muted/40 border-border text-muted-foreground'
                                  }`}
                                >
                                  {t('userProfile.toggleExpiring')}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleToggleGamePref(sub.game_slug, 'event')}
                                  title={`${t('userProfile.toggleEvent')}: ${hasEvent ? t('userProfile.stateOn') : t('userProfile.stateOff')}`}
                                  className={`px-2 py-1 rounded-lg text-[10px] font-bold border transition-all cursor-pointer ${
                                    hasEvent
                                      ? 'bg-indigo-500/15 border-indigo-500/40 text-indigo-600 dark:text-indigo-400'
                                      : 'bg-muted/40 border-border text-muted-foreground'
                                  }`}
                                >
                                  {t('userProfile.toggleEvent')}
                                </button>

                                <button
                                  type="button"
                                  onClick={() => handleUnfollowTelegramGame(sub.game_slug)}
                                  className="p-1.5 rounded-lg hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 hover:text-rose-300 transition-colors cursor-pointer border border-transparent hover:border-rose-500/30 ml-1"
                                  title={t('userProfile.unfollowGame')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="py-4 text-center space-y-1">
                        <p className="text-xs text-muted-foreground">
                          {t('userProfile.noFollowedGames')}
                        </p>
                        <p className="text-[11px] text-muted-foreground/80">
                          {t('userProfile.followHintPrefix')} <strong>&quot;{t('userProfile.followHintButton')}&quot;</strong> {t('userProfile.followHintMiddle')} <code>/theodoi &lt;slug&gt;</code> {t('userProfile.followHintSuffix')}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Block 3: New Codes From Your Followed Games (Last 7 Days) */}
                  <div className="p-4 sm:p-5 rounded-2xl bg-card border border-border space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Gift className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                        <h4 className="font-bold text-foreground text-xs sm:text-sm">
                          {t('userProfile.recentCodesTitle')}
                        </h4>
                      </div>
                      <span className="text-[10px] text-muted-foreground">{t('userProfile.recentCodesBadge')}</span>
                    </div>

                    {(() => {
                      if (!telegramStatus?.subscriptions || telegramStatus.subscriptions.length === 0) {
                        return (
                          <p className="text-xs text-muted-foreground py-2 text-center">
                            {t('userProfile.recentCodesNeedFollow')}
                          </p>
                        );
                      }

                      const followedSlugs = new Set(telegramStatus.subscriptions.map((s) => s.game_slug.toLowerCase()));
                      const allGames = dataService.getGames();
                      const sevenDaysAgo = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString().split('T')[0];

                      const recentCodes: Array<{
                        game_name: string;
                        game_slug: string;
                        icon_url?: string;
                        code: string;
                        rewards?: string;
                        expiry?: string;
                        date?: string;
                      }> = [];

                      for (const g of allGames) {
                        const gSlug = (g.slug || g.id || '').toLowerCase();
                        if (!followedSlugs.has(gSlug)) continue;

                        const codes = Array.isArray(g.codes) ? g.codes : [];
                        for (const c of codes) {
                          if (!c.code || c.is_expired) continue;
                          const codeDate = c.date || (c as any).created_at || '';
                          if (!codeDate || codeDate >= sevenDaysAgo) {
                            recentCodes.push({
                              game_name: g.name,
                              game_slug: g.slug || g.id,
                              icon_url: g.icon_url,
                              code: c.code,
                              rewards: c.rewards,
                              expiry: c.expiry,
                              date: codeDate,
                            });
                          }
                        }
                      }

                      if (recentCodes.length === 0) {
                        return (
                          <p className="text-xs text-muted-foreground py-2 text-center">
                            {t('userProfile.recentCodesEmpty')}
                          </p>
                        );
                      }

                      return (
                        <div className="divide-y divide-border/50 max-h-60 overflow-y-auto pr-1">
                          {recentCodes.slice(0, 20).map((item, idx) => (
                            <div key={idx} className="py-2.5 flex items-center justify-between gap-2 text-xs">
                              <div className="min-w-0 flex-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-bold text-foreground truncate max-w-[140px] sm:max-w-[200px]">
                                    {item.game_name}
                                  </span>
                                  {item.date && (
                                    <span className="text-[10px] text-muted-foreground font-mono">
                                      {item.date}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[11px] text-muted-foreground truncate">
                                  {item.rewards ? item.rewards : (item.expiry ? t('userProfile.codeExpiry', { date: item.expiry }) : t('userProfile.newbieGift'))}
                                </p>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <code className="font-mono font-black text-xs px-2 py-1 rounded bg-muted text-[#229ED9] select-all border border-border">
                                  {item.code}
                                </code>
                                <button
                                  type="button"
                                  onClick={() => {
                                    navigator.clipboard.writeText(item.code);
                                    onShowToast(t('userProfile.copiedTitle'), t('userProfile.codeCopiedDesc', { code: item.code }), 'success');
                                  }}
                                  className="p-1.5 rounded-lg bg-muted hover:bg-muted/80 text-foreground transition-all cursor-pointer"
                                  title={t('userProfile.copyCode')}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <a
                                  href={`/store?game=${encodeURIComponent(item.game_slug)}`}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="p-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 transition-all"
                                  title={t('userProfile.viewGamePage')}
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                </a>
                              </div>
                            </div>
                          ))}
                        </div>
                      );
                    })()}
                  </div>
                </>
              )}
              </div>
            </div>
          ) : activeTab === 'ai_keys' ? (
            /* TAB 5: PERSONAL AI API KEYS + HITL APPROVAL PORTAL */
            <div className="space-y-4">
              <React.Suspense fallback={null}>
                <LazyUserAiApprovalsCard onShowToast={onShowToast} />
              </React.Suspense>
              <UserAiKeysManager
                currentUser={currentUser}
                onShowToast={onShowToast}
                isDarkMode={isDarkMode}
              />
            </div>
          ) : (
            /* TAB 4: SECURITY & PASSWORD */
            <div className="space-y-4">
              <WebPushToggleCard />
              <PasskeySecurityCard onShowToast={onShowToast} />
            <form onSubmit={handleSaveProfile} className="space-y-5">
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-amber-700 dark:text-amber-300 text-xs flex items-start gap-3">
                <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <p className="font-bold">{t('userProfile.securityNoticeTitle')}</p>
                  <p className="text-amber-200/80 mt-0.5 leading-relaxed">
                    {t('userProfile.securityNoticeDesc')}
                  </p>
                </div>
              </div>

              {/* Current password */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                  <Lock className="w-4 h-4 text-muted-foreground" />
                  <span>{t('userProfile.currentPasswordLabel')}</span>
                </label>
                <div className="relative">
                  <input
                    type={showOldPass ? 'text' : 'password'}
                    value={oldPassword}
                    onChange={(e) => setOldPassword(e.target.value)}
                    placeholder={t('userProfile.currentPasswordPlaceholder')}
                    autoComplete="current-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-card border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowOldPass(!showOldPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer p-1"
                  >
                    {showOldPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* New password */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                  <KeyRound className="w-4 h-4 text-primary-light" />
                  <span>{t('userProfile.newPasswordLabel')}</span>
                </label>
                <div className="relative">
                  <input
                    type={showNewPass ? 'text' : 'password'}
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder={t('userProfile.newPasswordPlaceholder')}
                    autoComplete="new-password"
                    className="w-full px-3.5 py-2.5 pr-10 rounded-xl bg-card border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-medium"
                  />
                  <button
                    type="button"
                    onClick={() => setShowNewPass(!showNewPass)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground cursor-pointer p-1"
                  >
                    {showNewPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {/* Confirm new password */}
              <div className="space-y-1.5">
                <label className="font-bold text-foreground text-xs sm:text-sm flex items-center gap-1.5">
                  <Shield className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>{t('userProfile.confirmPasswordLabel')}</span>
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder={t('userProfile.confirmPasswordPlaceholder')}
                  autoComplete="new-password"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-card border border-border text-foreground placeholder-muted-foreground focus:outline-none focus:border-primary font-medium"
                />
              </div>

              {/* Action Buttons */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-border/60">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-foreground font-bold border border-border transition-all cursor-pointer text-xs sm:text-sm"
                >
                  {t('userProfile.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={isSaving || !newPassword}
                  className="px-5 py-2.5 rounded-xl bg-primary hover:bg-primary-hover text-white font-extrabold shadow-glow-primary flex items-center justify-center gap-2 transition-all cursor-pointer active:scale-95 text-xs sm:text-sm disabled:opacity-50"
                >
                  {isSaving ? (
                    <>
                      <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                      <span>{t('userProfile.changingPassword')}</span>
                    </>
                  ) : (
                    <>
                      <KeyRound className="w-4 h-4" />
                      <span>{t('userProfile.updatePassword')}</span>
                    </>
                  )}
                </button>
              </div>
            </form>
            </div>
          )}
        </div>
      </AccessibleModalShell>

      {/* Mission Detail Modal opened when the user starts a mission */}
      {selectedMission && (
        <MissionDetailModal
          mission={selectedMission}
          currentUser={currentUser}
          onClose={() => setSelectedMission(null)}
          onOpenAuth={onOpenAuth || onClose}
          onOpenWallet={onOpenWallet}
          onSuccessSubmit={() => {
            loadMissions();
          }}
        />
      )}
    </>
  );
};
