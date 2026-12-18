export type NotificationType = 'COPY_CODE' | 'BUY_PRODUCT' | 'CLAIM_GIVEAWAY' | 'STATS_COPY' | 'DEPOSIT_WALLET' | 'RESTOCK_PRODUCT';

export type ProductPriority = 'high' | 'normal' | 'low' | 'off';

export interface ProductMarketingConfig {
  priority: ProductPriority;
  virtualStockBonus: number;
  autoRestockThreshold: number;
  autoRestockAmount: number;
  /** FOMO (notifications + virtual stock) only activates when real stock >= this value. Default: 1. */
  minRealStock?: number;
  /** Target virtual sold/claimed display count explicitly set by Admin. */
  targetDisplaySoldOrClaimed?: number;
  virtualSold?: number;
  virtualClaimed?: number;
  lastUpdated?: string;
}

export interface PeakHoursConfig {
  enabled: boolean;
  startTime: string; // HH:mm format, e.g. "19:00"
  endTime: string;   // HH:mm format, e.g. "23:00"
  multiplier: number; // e.g. 2.0 (frequency 2x faster)
}

export interface VoteSimulationConfig {
  enabled: boolean;      // true: enable simulated votes, false: only real votes
  activeRate: number;    // e.g. 96 (%)
  expiredRate: number;   // e.g. 4 (%)
  variance: number;      // e.g. 2 (+-2%)
  baseVotesMin: number;  // e.g. 30
  baseVotesMax: number;  // e.g. 150
}

export interface TimeAgoConfig {
  enabled: boolean;        // true: enable dynamic random delay label
  maxDelaySeconds: number; // 5s to 600s, default 30
}

export interface OfflineCatchUpConfig {
  enabled: boolean;          // Enable/disable offline catch-up accumulation when site is inactive
  scope: 'all' | 'server_only'; // 'all': storefront & server, 'server_only': server counters only
  mode: 'auto' | 'custom';   // 'auto': scale by priority/peak hours, 'custom': fixed custom step
  intervalMinutes: number;   // Minutes per increment step (e.g. 15 minutes)
  incrementStep: number;     // Units incremented per step (e.g. 1 order)
  maxCatchUpUnits: number;   // Maximum catch-up cap after long absence (e.g. 30 units)
  outOfStockEnabled?: boolean;      // Enable/disable offline catch-up separately for out-of-stock items (default: false)
  outOfStockMaxUnits?: number;     // Max catch-up units for out-of-stock items (default: 10)
  outOfStockIncrementStep?: number; // Increment step per cycle for out-of-stock items (default: 1)
}

export interface NotificationTypeToggles {
  /** Toggle giftcode copy notifications */
  copyCode: boolean;
  /** Toggle Store product purchase notifications */
  buyStore: boolean;
  /** Toggle Utility product/tool purchase notifications */
  buyUtility: boolean;
  /** General fallback flag for product purchases */
  buyProduct?: boolean;
  /** Toggle Giveaway reward claim notifications */
  claimGiveaway: boolean;
  /** Toggle Core wallet deposit notifications */
  depositWallet: boolean;
  /** Toggle daily total copy statistics notifications */
  statsCopy: boolean;
  /** Toggle product restock notifications */
  restockProduct?: boolean;
}

export interface NotificationTypeWeights {
  /** Weight for giftcode copy notifications. Default: 30 */
  copyCode: number;
  /** Weight for Store purchase notifications. Default: 25 */
  buyStore: number;
  /** Weight for Utility & Tool purchase notifications. Default: 10 */
  buyUtility: number;
  /** Combined purchase weight (when not split by store/utility) */
  buyProduct?: number;
  /** Weight for Giveaway claim notifications. Default: 25 */
  claimGiveaway: number;
  /** Weight for Core wallet deposit notifications. Default: 7 */
  depositWallet: number;
  /** Weight for daily copy statistics notifications. Default: 3 */
  statsCopy: number;
  /** Weight for restock notifications. Default: 12 */
  restockProduct?: number;
}

export type ToastPosition = 'bottom-left' | 'bottom-right' | 'top-left' | 'top-right';

export interface MarketingConfig {
  isEnabled: boolean;
  typeToggles?: NotificationTypeToggles;
  typeWeights?: NotificationTypeWeights;
  toastPosition?: ToastPosition;
  depositNotificationPresets?: number[];
  displayDuration: number; // seconds, e.g. 5
  intervalMin: number;     // seconds, e.g. 15
  intervalMax: number;     // seconds, e.g. 30
  initialDelay: number;    // seconds, e.g. 4
  isNameMasked: boolean;   // true: "Minh***" / "098****123"
  realUserCooldownSec?: number; // seconds, e.g. 20 (CD between real user notifications to prevent spam)
  peakHours: PeakHoursConfig;
  virtualAccounts: string[];
  productWeights: Record<string, ProductMarketingConfig>;
  voteConfig: VoteSimulationConfig;
  timeAgoConfig?: TimeAgoConfig;
  offlineCatchUp?: OfflineCatchUpConfig;
  syncIntervalSeconds?: number; // seconds, e.g. 60
  enableGlobalSnapToGrid?: boolean; // true: force sync all clients to server canonical snapshot
  lastUpdated?: string;
}

export interface MarketingNotification {
  id: string;
  type: NotificationType;
  title: string;
  message: string;
  timeAgo: string;
  userName?: string;
  gameSlug?: string;
  gameName?: string;
  productId?: string;
  targetId?: string | null;
  productName?: string;
  productPrice?: number;
  giveawayId?: string;
  giveawayTitle?: string;
  itemType?: 'store' | 'utility' | 'giveaway';
  depositAmount?: number;
  totalCopiesCount?: number;
  restockAmount?: number;
  timestamp: number;
  scheduledFireTime?: number;
  serverTimestamp?: number;
  isRealUser?: boolean;
  is_simulated?: boolean;
  localOrigin?: boolean;
  isSelfClick?: boolean;
}
