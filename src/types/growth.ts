export interface WheelSlice {
  id: string;
  label: string;
  sublabel?: string;
  type: 'CORE' | 'SPIN' | 'GIFTCODE' | 'VOUCHER' | 'EMPTY' | 'ITEM';
  value: number | string;
  color: string;
  textColor: string;
  probability: number; // Selection probability weight
  codeContent?: string;
  codesList?: string[]; // Reserve code pool for sequential dispensing
  totalCodesCount?: number; // Total codes loaded
  remainingCodesCount?: number; // Remaining codes in stock
}

export interface DailyReward {
  day: number;
  core: number;
  spins: number;
  badge?: string;
  highlight?: boolean;
}

export interface MilestoneTier {
  id: string;
  requiredInvites: number;
  title: string;
  rewardType: 'CORE' | 'SPINS' | 'VIP_CODE' | 'CHEST';
  rewardValue: number | string;
  description: string;
}

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  displayName: string;
  avatarUrl?: string;
  invitedCount: number;
  commissionEarned: number;
  isCurrentUser?: boolean;
}

export interface GrowthConfig {
  isEnabled: boolean;
  lastUpdated?: string;

  // 1. Welcome Bonus Package
  welcomeBonusEnabled: boolean;
  welcomeBonusCore: number;
  welcomeBonusSpins: number;

  // 2. First Deposit Bonus
  firstDepositBonusEnabled: boolean;
  firstDepositBonusPercent: number; // e.g. 20 (%)
  firstDepositVipCode?: string;

  // 3. Referral & Commissions
  referralEnabled: boolean;
  referralCommissionPercent: number; // e.g. 10 (%) deposit commission
  refereeBonusCore: number; // Bonus for new user entering invite code (e.g. 5,000 Core)
  referrerBonusCore: number; // Bonus for referrer per successful signup (e.g. 5,000 Core)
  referrerBonusSpins: number; // Bonus spins awarded (e.g. 1 spin)

  // 4. Gamified Lucky Wheel
  wheelEnabled: boolean;
  dailyFreeSpins: number; // Free daily spins (e.g. 1)
  costPerSpinCore: number; // Cost per extra spin in Core (e.g. 10,000 Core; 0 = disabled)
  slices: WheelSlice[];

  // 5. Daily Check-in Streak
  checkInEnabled: boolean;
  dailyRewards: DailyReward[];

  // 6. Referral Milestones
  milestones: MilestoneTier[];

  // 7. Leaderboard Contests
  leaderboardEnabled: boolean;
  leaderboardTitle: string;
  leaderboardSubtitle: string;
  leaderboardPeriod: 'weekly' | 'monthly';
  leaderboardPrizes: { rank: number; title: string; prize: string; coreReward: number }[];
}

export interface UserGrowthData {
  userId: string;
  claimedWelcomeBonus: boolean;
  freeSpinsAvailable: number;
  lastFreeSpinDate?: string; // YYYY-MM-DD
  totalSpinsCount: number;

  // Check-in streak
  checkInStreak: number;
  lastCheckInDate?: string; // YYYY-MM-DD

  // Referral stats
  referralCode: string;
  referredBy?: string;
  totalInvitedCount: number;
  totalCommissionEarned: number;
  claimedMilestoneIds: string[];

  // Reward history
  spinHistory: { id: string; timestamp: string; sliceLabel: string; reward: string }[];
  claimedGifts: { id: string; timestamp: string; title: string; reward: string }[];
}
