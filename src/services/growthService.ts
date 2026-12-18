import type {
  GrowthConfig,
  UserGrowthData,
  WheelSlice,
  LeaderboardEntry,
} from '../types/growth';
import { dataService } from './dataService';
import { getActiveBrandIdentity } from '../utils/brandRuntime';

const GROWTH_CONFIG_KEY = 'pine_growth_config_v1';
const USER_GROWTH_DATA_PREFIX = 'pine_user_growth_v1_';

export const DEFAULT_WHEEL_SLICES: WheelSlice[] = [
  {
    id: 'slice_1',
    label: '+5,000 Core',
    sublabel: 'Cash reward',
    type: 'CORE',
    value: 5000,
    color: '#3B82F6',
    textColor: '#FFFFFF',
    probability: 28,
  },
  {
    id: 'slice_2',
    label: '+10,000 Core',
    sublabel: 'Wallet balance bonus',
    type: 'CORE',
    value: 10000,
    color: '#8B5CF6',
    textColor: '#FFFFFF',
    probability: 20,
  },
  {
    id: 'slice_3',
    label: '+1 Free Spin',
    sublabel: 'Keep spinning for luck',
    type: 'SPIN',
    value: 1,
    color: '#EC4899',
    textColor: '#FFFFFF',
    probability: 15,
  },
  {
    id: 'slice_4',
    label: 'Voucher -20%',
    sublabel: 'Shop discount voucher',
    type: 'VOUCHER',
    value: 'WCG-VOUCHER-20PCT',
    color: '#F59E0B',
    textColor: '#FFFFFF',
    probability: 10,
  },
  {
    id: 'slice_5',
    label: '+20,000 Core',
    sublabel: 'High-value reward',
    type: 'CORE',
    value: 20000,
    color: '#10B981',
    textColor: '#FFFFFF',
    probability: 10,
  },
  {
    id: 'slice_6',
    label: 'Exclusive VIP Code',
    sublabel: 'Unlock reward chest',
    type: 'GIFTCODE',
    value: 'VIP-LUCKY-WHEEL-2026',
    codeContent: 'WCG-VIP-LUCKY-998877',
    color: '#06B6D4',
    textColor: '#FFFFFF',
    probability: 5,
  },
  {
    id: 'slice_7',
    label: 'Good Luck',
    sublabel: 'Better luck next time',
    type: 'EMPTY',
    value: 0,
    color: '#64748B',
    textColor: '#FFFFFF',
    probability: 9,
  },
  {
    id: 'slice_8',
    label: '+50,000 Core',
    sublabel: 'Grand Jackpot',
    type: 'CORE',
    value: 50000,
    color: '#EF4444',
    textColor: '#FFFFFF',
    probability: 3,
  },
];

export const DEFAULT_GROWTH_CONFIG: GrowthConfig = {
  isEnabled: true,

  // 1. Welcome Bonus Pack
  welcomeBonusEnabled: false,
  welcomeBonusCore: 10000,
  welcomeBonusSpins: 2,

  // 2. First Deposit Bonus
  firstDepositBonusEnabled: false,
  firstDepositBonusPercent: 20, // +20%
  firstDepositVipCode: 'WCG-TANTHU-VIP20',

  // 3. Referral & Commission Program
  referralEnabled: false,
  referralCommissionPercent: 10, // 10% lifetime commission on friend deposits
  refereeBonusCore: 5000, // Bonus for invited user
  referrerBonusCore: 5000, // Bonus for referrer
  referrerBonusSpins: 1, // Bonus spins for referrer

  // 4. Lucky Wheel
  wheelEnabled: true,
  dailyFreeSpins: 1,
  costPerSpinCore: 10000,
  slices: DEFAULT_WHEEL_SLICES,

  // 5. 7-Day Daily Check-In
  checkInEnabled: true,
  dailyRewards: [
    { day: 1, core: 1000, spins: 0 },
    { day: 2, core: 2000, spins: 0 },
    { day: 3, core: 3000, spins: 1, badge: '+1 Free Spin' },
    { day: 4, core: 5000, spins: 0 },
    { day: 5, core: 7000, spins: 0 },
    { day: 6, core: 10000, spins: 1, badge: 'Big Reward' },
    { day: 7, core: 20000, spins: 2, badge: 'Grand Milestone', highlight: true },
  ],

  // 6. Referral Milestones
  milestones: [
    {
      id: 'ms_1',
      requiredInvites: 1,
      title: 'Rookie Starter',
      rewardType: 'CORE',
      rewardValue: 5000,
      description: 'Successfully invite 1 friend to join the platform',
    },
    {
      id: 'ms_3',
      requiredInvites: 3,
      title: 'Unlock Exclusive VIP Code',
      rewardType: 'VIP_CODE',
      rewardValue: 'VIP-TRI-AN-3-FRIENDS-99',
      description: 'Successfully invite 3 friends',
    },
    {
      id: 'ms_5',
      requiredInvites: 5,
      title: 'Ambassador Pack +30,000 Core',
      rewardType: 'CORE',
      rewardValue: 30000,
      description: 'Successfully invite 5 friends',
    },
    {
      id: 'ms_10',
      requiredInvites: 10,
      title: 'Legendary Chest +100,000 Core',
      rewardType: 'CHEST',
      rewardValue: 100000,
      description: 'Successfully invite 10 friends to become an Honorary Ambassador',
    },
  ],

  // 7. Referral Leaderboard
  leaderboardEnabled: false,
  leaderboardTitle: 'Top Referral Leaderboard',
  leaderboardSubtitle: 'Win hundreds of thousands of Core and VIP accounts as a Top Viral Ambassador',
  leaderboardPeriod: 'monthly',
  leaderboardPrizes: [
    { rank: 1, title: '1st Place Champion', prize: '500,000 Core + Lifetime VIP Account', coreReward: 500000 },
    { rank: 2, title: '2nd Place Runner-Up', prize: '300,000 Core + 10 Lucky Spins', coreReward: 300000 },
    { rank: 3, title: '3rd Place', prize: '150,000 Core + Exclusive VIP Code', coreReward: 150000 },
  ],
};

class GrowthService {
  private config: GrowthConfig | null = null;

  constructor() {
    this.loadConfig();
    if (typeof window !== 'undefined') {
      window.addEventListener('pine_growth_config_updated', (e: any) => {
        if (e?.detail && typeof e.detail === 'object') {
          this.config = {
            ...DEFAULT_GROWTH_CONFIG,
            ...e.detail,
            slices: e.detail.slices && e.detail.slices.length === 8 ? e.detail.slices : DEFAULT_WHEEL_SLICES,
          };
        } else {
          this.loadConfig();
        }
      });
      window.addEventListener('storage', (e: StorageEvent) => {
        if (e.key === GROWTH_CONFIG_KEY) {
          this.loadConfig();
        }
      });
    }
  }

  // --- CONFIG MANAGEMENT ---
  public getConfig(): GrowthConfig {
    if (!this.config) {
      this.loadConfig();
    }
    return this.config || DEFAULT_GROWTH_CONFIG;
  }

  public loadConfig(): GrowthConfig {
    if (typeof window === 'undefined') {
      this.config = DEFAULT_GROWTH_CONFIG;
      return this.config;
    }

    try {
      const raw = localStorage.getItem(GROWTH_CONFIG_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const merged: GrowthConfig = {
          ...DEFAULT_GROWTH_CONFIG,
          ...parsed,
          slices: parsed.slices && parsed.slices.length === 8 ? parsed.slices : DEFAULT_WHEEL_SLICES,
        };
        this.config = merged;
        return merged;
      }
    } catch {}

    this.config = DEFAULT_GROWTH_CONFIG;
    return this.config;
  }

  public applyServerConfig(serverConfig: Partial<GrowthConfig>): void {
    if (!serverConfig || typeof serverConfig !== 'object') return;
    this.config = {
      ...DEFAULT_GROWTH_CONFIG,
      ...serverConfig,
      slices: serverConfig.slices && serverConfig.slices.length === 8 ? serverConfig.slices : DEFAULT_WHEEL_SLICES,
    };
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GROWTH_CONFIG_KEY, JSON.stringify(this.config));
        window.dispatchEvent(new CustomEvent('pine_growth_config_updated', { detail: this.config }));
      } catch {}
    }
  }

  public async fetchFreshConfigFromServer(): Promise<GrowthConfig> {
    if (typeof window === 'undefined') return this.getConfig();
    try {
      const res = await fetch('/api/sync?key=wcg_growth_config_v1');
      if (res.ok) {
        const json = await res.json();
        const cfg = json?.data || json?.growthConfig;
        if (cfg && typeof cfg === 'object') {
          this.applyServerConfig(cfg);
        }
      }
    } catch {}
    return this.getConfig();
  }

  public saveConfig(newConfig: Partial<GrowthConfig>): GrowthConfig {
    const merged: GrowthConfig = {
      ...this.getConfig(),
      ...newConfig,
      lastUpdated: new Date().toISOString(),
    };
    this.config = merged;

    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(GROWTH_CONFIG_KEY, JSON.stringify(merged));
        window.dispatchEvent(new CustomEvent('pine_growth_config_updated', { detail: merged }));
        if ('BroadcastChannel' in window) {
          const channel = new BroadcastChannel('pine_data_sync');
          channel.postMessage({ type: 'GROWTH_CONFIG_UPDATED', payload: merged });
        }
      } catch {}
    }

    // Sync to Cloudflare D1 / KV
    try {
      dataService.pushToCloudflareKV(GROWTH_CONFIG_KEY, merged);
    } catch {}

    return merged;
  }

  // --- USER DATA MANAGEMENT ---
  private getTodayString(): string {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  }

  public getUserGrowthData(userId: string): UserGrowthData {
    const defaultData: UserGrowthData = {
      userId,
      claimedWelcomeBonus: false,
      freeSpinsAvailable: this.getConfig().dailyFreeSpins,
      lastFreeSpinDate: '',
      totalSpinsCount: 0,
      checkInStreak: 0,
      lastCheckInDate: '',
      referralCode: (userId || 'USR').replace(/[^a-zA-Z0-9]/g, '').slice(-6).toUpperCase() || 'WCG99',
      totalInvitedCount: 0,
      totalCommissionEarned: 0,
      claimedMilestoneIds: [],
      spinHistory: [],
      claimedGifts: [],
    };

    if (typeof window === 'undefined' || !userId) return defaultData;

    try {
      const raw = localStorage.getItem(`${USER_GROWTH_DATA_PREFIX}${userId}`);
      if (raw) {
        const parsed = JSON.parse(raw);
        const data: UserGrowthData = { ...defaultData, ...parsed };

        // Grant daily free spins each new day
        const today = this.getTodayString();
        if (data.lastFreeSpinDate !== today && this.getConfig().wheelEnabled) {
          data.freeSpinsAvailable = Math.max(data.freeSpinsAvailable, this.getConfig().dailyFreeSpins);
        }

        return data;
      }
    } catch {}

    return defaultData;
  }

  public saveUserGrowthData(userId: string, data: UserGrowthData): void {
    if (typeof window === 'undefined' || !userId) return;
    try {
      localStorage.setItem(`${USER_GROWTH_DATA_PREFIX}${userId}`, JSON.stringify(data));
      window.dispatchEvent(new CustomEvent('pine_user_growth_updated', { detail: data }));
    } catch {}
  }

  // --- FEATURE 1: CLAIM WELCOME BONUS PACK ---
  public claimWelcomeBonus(userId: string): { success: boolean; core: number; spins: number; message: string } {
    const cfg = this.getConfig();
    if (!cfg.isEnabled || !cfg.welcomeBonusEnabled) {
      return { success: false, core: 0, spins: 0, message: 'The Welcome Bonus program is currently paused.' };
    }

    const data = this.getUserGrowthData(userId);
    if (data.claimedWelcomeBonus) {
      return { success: false, core: 0, spins: 0, message: 'You have already claimed the Welcome Bonus pack.' };
    }

    data.claimedWelcomeBonus = true;
    data.freeSpinsAvailable += cfg.welcomeBonusSpins;
    data.claimedGifts.unshift({
      id: `gift_${Date.now()}`,
      timestamp: new Date().toISOString(),
      title: 'Welcome Bonus Pack',
      reward: `+${cfg.welcomeBonusCore.toLocaleString('en-US')} Core & +${cfg.welcomeBonusSpins} Spins`,
    });

    this.saveUserGrowthData(userId, data);

    // Credit Core directly into the user's wallet
    if (cfg.welcomeBonusCore > 0) {
      dataService.topupWallet(cfg.welcomeBonusCore);
    }

    return {
      success: true,
      core: cfg.welcomeBonusCore,
      spins: cfg.welcomeBonusSpins,
      message: `Congratulations! You claimed the Welcome Bonus: +${cfg.welcomeBonusCore.toLocaleString('en-US')} Core and +${cfg.welcomeBonusSpins} Lucky Spins!`,
    };
  }

  // --- FEATURE 2: 7-DAY CHECK-IN STREAK ---
  public dailyCheckIn(userId: string): { success: boolean; day: number; core: number; spins: number; message: string } {
    const cfg = this.getConfig();
    if (!cfg.isEnabled || !cfg.checkInEnabled) {
      return { success: false, day: 0, core: 0, spins: 0, message: 'Daily Check-In is currently paused.' };
    }

    const data = this.getUserGrowthData(userId);
    const today = this.getTodayString();

    if (data.lastCheckInDate === today) {
      return { success: false, day: data.checkInStreak, core: 0, spins: 0, message: 'You have already checked in today. Come back tomorrow!' };
    }

    // Check if streak broke (more than 1 day missed resets back to day 1)
    let newStreak = data.checkInStreak + 1;
    if (data.lastCheckInDate) {
      const lastDate = new Date(data.lastCheckInDate);
      const currDate = new Date(today);
      const diffDays = Math.round((currDate.getTime() - lastDate.getTime()) / (1000 * 3600 * 24));
      if (diffDays > 1) {
        newStreak = 1; // Streak broken
      }
    }

    if (newStreak > 7) {
      newStreak = 1; // Completed 7-day cycle, start a new cycle
    }

    const reward = cfg.dailyRewards.find((r) => r.day === newStreak) || cfg.dailyRewards[0];
    const coreWon = reward.core || 0;
    const spinsWon = reward.spins || 0;

    data.checkInStreak = newStreak;
    data.lastCheckInDate = today;
    data.freeSpinsAvailable += spinsWon;
    data.claimedGifts.unshift({
      id: `checkin_${Date.now()}`,
      timestamp: new Date().toISOString(),
      title: `Day ${newStreak} Check-In`,
      reward: `+${coreWon.toLocaleString('en-US')} Core${spinsWon > 0 ? ` & +${spinsWon} Spins` : ''}`,
    });

    this.saveUserGrowthData(userId, data);

    if (coreWon > 0) {
      dataService.topupWallet(coreWon);
    }

    return {
      success: true,
      day: newStreak,
      core: coreWon,
      spins: spinsWon,
      message: `Day ${newStreak} check-in complete! You earned +${coreWon.toLocaleString('en-US')} Core${spinsWon > 0 ? ` and +${spinsWon} Spins` : ''}.`,
    };
  }

  // --- FEATURE 3: LUCKY WHEEL SPIN ---
  public spinWheel(
    userId: string,
    useCore: boolean = false
  ): { success: boolean; sliceIndex: number; slice: WheelSlice | null; awardedCode?: string; message: string } {
    const cfg = this.getConfig();
    if (!cfg.wheelEnabled) {
      return { success: false, sliceIndex: -1, slice: null, message: 'Lucky Wheel is currently paused or under maintenance.' };
    }

    const data = this.getUserGrowthData(userId);
    const today = this.getTodayString();

    if (!useCore) {
      if (data.freeSpinsAvailable <= 0) {
        return { success: false, sliceIndex: -1, slice: null, message: 'You are out of free spins today. Use Core to keep spinning!' };
      }
      data.freeSpinsAvailable -= 1;
      data.lastFreeSpinDate = today;
    } else {
      // Spend Core to spin
      const currentUser = dataService.getCurrentUser();
      const cost = cfg.costPerSpinCore || 10000;
      if (!currentUser || (currentUser.wallet_balance || 0) < cost) {
        return { success: false, sliceIndex: -1, slice: null, message: `Insufficient wallet balance (${cost.toLocaleString('en-US')} Core required for an extra spin).` };
      }
      // Deduct Core
      currentUser.wallet_balance -= cost;
      dataService.saveCurrentUser(currentUser);
    }

    // Select winning slice based on configured probability weights
    const slices = cfg.slices || DEFAULT_WHEEL_SLICES;
    const totalWeight = slices.reduce((sum, s) => sum + (Number(s.probability) || 1), 0);
    let randomNum = Math.random() * totalWeight;

    let selectedIndex = 0;
    for (let i = 0; i < slices.length; i++) {
      randomNum -= (Number(slices[i].probability) || 1);
      if (randomNum <= 0) {
        selectedIndex = i;
        break;
      }
    }

    const wonSlice = slices[selectedIndex];
    data.totalSpinsCount += 1;

    let awardedCode: string | undefined = undefined;

    // Grant prize according to slice reward type
    if (wonSlice.type === 'GIFTCODE') {
      if (Array.isArray(wonSlice.codesList) && wonSlice.codesList.length > 0) {
        awardedCode = wonSlice.codesList.shift();
        wonSlice.remainingCodesCount = wonSlice.codesList.length;
        this.saveConfig({ slices });
      } else if (wonSlice.codeContent) {
        awardedCode = wonSlice.codeContent;
      } else if (typeof wonSlice.value === 'string' && wonSlice.value.trim()) {
        awardedCode = wonSlice.value.trim();
      } else {
        if (typeof crypto === 'undefined' || !crypto.getRandomValues) {
          throw new Error('WebCrypto API is unavailable to generate a secure reward code.');
        }
        const randBytes = new Uint8Array(4);
        crypto.getRandomValues(randBytes);
        const suffix = Array.from(randBytes).map((b) => b.toString(16).padStart(2, '0')).join('').slice(0, 6).toUpperCase();
        awardedCode = `WCG-VIP-LUCKY-${suffix}`;
      }

      // Automatically save to the user's "Claimed Codes" inventory
      if (awardedCode) {
        try {
          dataService.saveClaimedCode({
            campaignId: `wheel_${wonSlice.id}`,
            campaignTitle: `Lucky Wheel - ${wonSlice.label}`,
            gameName: 'Lucky Wheel',
            gameSlug: 'vong-quay-may-man',
            code: awardedCode,
            rewards: wonSlice.sublabel || wonSlice.label,
            claimedAt: new Date().toISOString(),
            isUsed: false,
          });
        } catch {}
      }
    } else if (wonSlice.type === 'CORE' && typeof wonSlice.value === 'number' && wonSlice.value > 0) {
      dataService.topupWallet(wonSlice.value);
    } else if (wonSlice.type === 'SPIN' && typeof wonSlice.value === 'number') {
      data.freeSpinsAvailable += wonSlice.value;
    } else if (wonSlice.type === 'VOUCHER') {
      awardedCode = typeof wonSlice.value === 'string' ? wonSlice.value : (wonSlice.codeContent || 'WCG-VOUCHER-LUCKY');
      try {
        dataService.saveClaimedCode({
          campaignId: `wheel_voucher_${wonSlice.id}`,
          campaignTitle: `Discount Voucher - ${wonSlice.label}`,
          gameName: getActiveBrandIdentity().brandName,
          gameSlug: 'universal-mall',
          code: awardedCode,
          rewards: wonSlice.sublabel || wonSlice.label,
          claimedAt: new Date().toISOString(),
          isUsed: false,
        });
      } catch {}
    }

    data.spinHistory.unshift({
      id: `spin_${Date.now()}`,
      timestamp: new Date().toISOString(),
      sliceLabel: wonSlice.label,
      reward: awardedCode ? `${wonSlice.label}: ${awardedCode}` : wonSlice.label,
    });
    if (data.spinHistory.length > 20) data.spinHistory = data.spinHistory.slice(0, 20);

    this.saveUserGrowthData(userId, data);

    return {
      success: true,
      sliceIndex: selectedIndex,
      slice: wonSlice,
      awardedCode,
      message: `Congratulations! You won: ${wonSlice.label}!`,
    };
  }

  // --- FEATURE 4: RECORD REFERRAL ---
  public recordReferral(
    referralCode: string,
    newUserId: string
  ): { success: boolean; referrerId?: string; message: string } {
    const cfg = this.getConfig();
    if (!cfg.isEnabled || !cfg.referralEnabled || !referralCode) {
      return { success: false, message: 'Invalid referral code or referral program is disabled.' };
    }

    // Look up referrer by referral code in the members directory
    const membersRaw = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_admin_members_v4') : null;
    let members: any[] = [];
    try {
      if (membersRaw) members = JSON.parse(membersRaw);
    } catch {}

    const cleanCode = referralCode.trim().toUpperCase();
    const referrer = members.find(
      (m) =>
        m &&
        (m.id?.toUpperCase().includes(cleanCode) ||
          m.displayName?.toUpperCase().replace(/\s/g, '').includes(cleanCode) ||
          m.email?.toUpperCase().includes(cleanCode) ||
          m.id === referralCode)
    );

    if (!referrer || referrer.id === newUserId) {
      return { success: false, message: 'Referral code not found or self-referral is not allowed.' };
    }

    // Update referrer stats
    const refData = this.getUserGrowthData(referrer.id);
    refData.totalInvitedCount += 1;
    refData.freeSpinsAvailable += cfg.referrerBonusSpins;
    refData.claimedGifts.unshift({
      id: `ref_${Date.now()}`,
      timestamp: new Date().toISOString(),
      title: 'Friend Invited Successfully',
      reward: `+${cfg.referrerBonusCore.toLocaleString('en-US')} Core & +${cfg.referrerBonusSpins} Spins`,
    });
    this.saveUserGrowthData(referrer.id, refData);

    // Credit referrer bonus
    if (cfg.referrerBonusCore > 0) {
      referrer.balance = (Number(referrer.balance) || 0) + cfg.referrerBonusCore;
      try {
        localStorage.setItem('pine_admin_members_v4', JSON.stringify(members));
      } catch {}
    }

    // Record referrer on the newly invited user
    const newUserData = this.getUserGrowthData(newUserId);
    newUserData.referredBy = referrer.id;
    this.saveUserGrowthData(newUserId, newUserData);

    // Credit referee welcome bonus
    if (cfg.refereeBonusCore > 0) {
      dataService.topupWallet(cfg.refereeBonusCore);
    }

    return {
      success: true,
      referrerId: referrer.id,
      message: `Referral code applied! You received a +${cfg.refereeBonusCore.toLocaleString('en-US')} Core welcome bonus.`,
    };
  }

  // --- FEATURE 5: DEPOSIT COMMISSION ---
  public handleDepositCommission(userId: string, depositAmount: number): { commissionCore: number; referrerId?: string } {
    const cfg = this.getConfig();
    if (!cfg.isEnabled || !cfg.referralEnabled || cfg.referralCommissionPercent <= 0) {
      return { commissionCore: 0 };
    }

    const userData = this.getUserGrowthData(userId);
    if (!userData.referredBy) return { commissionCore: 0 };

    const referrerId = userData.referredBy;
    const commissionCore = Math.floor((depositAmount * cfg.referralCommissionPercent) / 100);
    if (commissionCore <= 0) return { commissionCore: 0 };

    // Credit deposit commission to referrer
    const refData = this.getUserGrowthData(referrerId);
    refData.totalCommissionEarned += commissionCore;
    refData.claimedGifts.unshift({
      id: `comm_${Date.now()}`,
      timestamp: new Date().toISOString(),
      title: 'Friend Deposit Commission',
      reward: `+${commissionCore.toLocaleString('en-US')} Core (${cfg.referralCommissionPercent}% of deposit)`,
    });
    this.saveUserGrowthData(referrerId, refData);

    // Sync referrer balance in admin members list
    try {
      const membersRaw = localStorage.getItem('pine_admin_members_v4');
      if (membersRaw) {
        const members: any[] = JSON.parse(membersRaw);
        const refMember = members.find((m) => m.id === referrerId);
        if (refMember) {
          refMember.balance = (Number(refMember.balance) || 0) + commissionCore;
          localStorage.setItem('pine_admin_members_v4', JSON.stringify(members));
        }
      }
    } catch {}

    return { commissionCore, referrerId };
  }

  // --- FEATURE 6: CLAIM REFERRAL MILESTONES ---
  public claimMilestone(
    userId: string,
    milestoneId: string
  ): { success: boolean; reward: string; message: string } {
    const cfg = this.getConfig();
    const milestone = cfg.milestones.find((m) => m.id === milestoneId);
    if (!milestone) return { success: false, reward: '', message: 'Milestone reward not found.' };

    const data = this.getUserGrowthData(userId);
    if (data.claimedMilestoneIds.includes(milestoneId)) {
      return { success: false, reward: '', message: 'You have already claimed this milestone reward.' };
    }

    if (data.totalInvitedCount < milestone.requiredInvites) {
      return {
        success: false,
        reward: '',
        message: `Invite ${milestone.requiredInvites - data.totalInvitedCount} more friend(s) to unlock this milestone.`,
      };
    }

    data.claimedMilestoneIds.push(milestoneId);

    if (milestone.rewardType === 'CORE' && typeof milestone.rewardValue === 'number') {
      dataService.topupWallet(milestone.rewardValue);
    } else if (milestone.rewardType === 'SPINS' && typeof milestone.rewardValue === 'number') {
      data.freeSpinsAvailable += milestone.rewardValue;
    }

    data.claimedGifts.unshift({
      id: `ms_${Date.now()}`,
      timestamp: new Date().toISOString(),
      title: milestone.title,
      reward: String(milestone.rewardValue),
    });

    this.saveUserGrowthData(userId, data);

    return {
      success: true,
      reward: String(milestone.rewardValue),
      message: `Congratulations! You unlocked: ${milestone.title}!`,
    };
  }

  // --- FEATURE 7: REFERRAL LEADERBOARD ---
  public getLeaderboard(currentUserId?: string): LeaderboardEntry[] {
    const mockTop: LeaderboardEntry[] = [
      {
        rank: 1,
        userId: 'usr_top1',
        displayName: 'Hoang Long Gaming 👑',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=HoangLong&backgroundColor=0b0d19,16192e',
        invitedCount: 84,
        commissionEarned: 1680000,
      },
      {
        rank: 2,
        userId: 'usr_top2',
        displayName: 'Roblox World ⚡',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=RobloxVN&backgroundColor=0b0d19,16192e',
        invitedCount: 62,
        commissionEarned: 1240000,
      },
      {
        rank: 3,
        userId: 'usr_top3',
        displayName: 'Minh Anh Code Master 🌟',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=MinhAnh&backgroundColor=0b0d19,16192e',
        invitedCount: 45,
        commissionEarned: 900000,
      },
      {
        rank: 4,
        userId: 'usr_top4',
        displayName: 'Tran Dang Pro',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=TranDang&backgroundColor=0b0d19,16192e',
        invitedCount: 31,
        commissionEarned: 620000,
      },
      {
        rank: 5,
        userId: 'usr_top5',
        displayName: 'Gia Bao FreeFire',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=GiaBao&backgroundColor=0b0d19,16192e',
        invitedCount: 26,
        commissionEarned: 520000,
      },
      {
        rank: 6,
        userId: 'usr_top6',
        displayName: 'Vu Nam Genshin',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=VuNam&backgroundColor=0b0d19,16192e',
        invitedCount: 19,
        commissionEarned: 380000,
      },
      {
        rank: 7,
        userId: 'usr_top7',
        displayName: 'Pham Huy Arena',
        avatarUrl: 'https://api.dicebear.com/7.x/bottts/svg?seed=PhamHuy&backgroundColor=0b0d19,16192e',
        invitedCount: 14,
        commissionEarned: 280000,
      },
    ];

    if (!currentUserId) return mockTop;

    const myData = this.getUserGrowthData(currentUserId);
    const currentUser = dataService.getCurrentUser();
    const myEntry: LeaderboardEntry = {
      rank: 8,
      userId: currentUserId,
      displayName: (currentUser?.displayName || currentUser?.username || 'You') + ' (Me)',
      avatarUrl: currentUser?.avatar_url,
      invitedCount: myData.totalInvitedCount,
      commissionEarned: myData.totalCommissionEarned,
      isCurrentUser: true,
    };

    return [...mockTop, myEntry];
  }
}

export const growthService = new GrowthService();
