import type {
  GameItem,
  GiftCode,
  FilterState,
  StatsOverview,
  GiveawayCampaign,
  StoreProduct,
  UtilityProduct,
  OrderRecord,
  UserProfile,
  UtilityCategory,
  StoreCategory,
  UpcomingGame,
  ProductCategoriesConfig,
  ProductCategoryItem,
  TenantLeadRecord,
} from '../types/game';
import { setActiveBrandIdentity, getActiveBrandIdentity } from '../utils/brandRuntime';
import { isSellerPortalPathname } from '../components/seller/sellerPortalTheme';
import { DEFAULT_UPCOMING_GAMES } from '../types/game';
import { getDefaultCategoriesConfig, INDUSTRY_PRESETS } from '../data/industryPresets';
import { getIndustryPresetProducts, INDUSTRY_PRESET_PRODUCTS } from '../data/industryPresetProducts';
import { getUpcomingGameIconUrl } from '../utils/upcomingGameIconUtils';
import { calculateEffectiveOrder } from '../utils/upcomingGameGrowthUtils';
import { smartVietnameseMatch, calculateGameSearchScore, matchGameSearch } from '../utils/textUtils';
import { isCodeExpired, parseExpirationDate } from '../utils/codeUtils';
import { resolveProductCoverImage, safeGameIconUrl, sanitizeImageUrl } from '../utils/safeImageUrl';

import { DEFAULT_STORE_PRODUCTS, DEFAULT_UTILITY_PRODUCTS, DEFAULT_GIVEAWAYS } from '../data/seedData';
import { marketingService } from './marketingService';
import { newsService } from './newsService';
import { gameEventService } from './gameEventService';
import {
  FloatingNotificationConfig,
  DEFAULT_FLOATING_NOTIFICATION,
} from '../types/floatingNotification';

interface RawGame {
  id?: string;
  name: string;
  slug: string;
  publisher?: string | null;
  category?: string | null;
  rating?: number | null;
  icon_url?: string | null;
  iconUrl?: string | null;
  banner_url?: string | null;
  bannerUrl?: string | null;
  cover_image_url?: string | null;
  description?: string | null;
  instructions?: string | null;
  platform?: string | null;
  so_giay_phep?: string | null;
  ngay_cap_phep?: string | null;
  release_date?: string | null;
  gp_release_date?: string | null;
  gp_updated_date?: string | null;
  download_android?: string | null;
  download_ios?: string | null;
  download_pc?: string | null;
  downloadLinks?: { android?: string; ios?: string; pc?: string };
  redeem_url?: string | null;
  redeemUrl?: string | null;
  is_featured?: number | boolean;
  isFeatured?: number | boolean;
  is_hot?: number | boolean;
  isHot?: number | boolean;
  is_new?: number | boolean;
  isNew?: number | boolean;
  is_active?: number | boolean;
}

interface RawCodeItem {
  id?: string;
  gameId?: string;
  gameSlug?: string;
  game_slug?: string;
  slug?: string;
  code?: string;
  codeValue?: string;
  code_value?: string;
  gift_code?: string;
  rewards?: string;
  description?: string;
  status?: string;
  expiresAt?: string;
  expires_at?: string;
  expiry?: string;
  createdAt?: string;
  created_at?: string;
}

export function normalizeCategory(rawCategory?: string | null): string {
  if (!rawCategory) return '';
  const trimmed = String(rawCategory).trim();
  if (trimmed.includes('\uFFFD') || /th[p|ậ|a-z]*\s*c[ẩ|a-z]*m/i.test(trimmed)) {
    return 'Thể Thao & Tốc Độ';
  }
  if (trimmed === 'Nhập Vai (MMORPG)' || trimmed === 'Nhập Vai') return 'Nhập Vai';
  if (trimmed === 'Chiến Thuật Tam Quốc' || trimmed === 'Tam Quốc / Chiến Thuật') return 'Tam Quốc / Chiến Thuật';
  if (trimmed === 'Roblox / Thủ Thành Chiến Lược' || trimmed === 'Roblox / Thủ Thành Chiến Thuật') return 'Roblox / Thủ Thành Chiến Thuật';
  if (trimmed === 'Thể Thao Điện Tử' || trimmed === 'Thể Thao & Tốc Độ') return 'Thể Thao & Tốc Độ';
  if (trimmed === 'Kiếm Hiệp 3D' || trimmed === 'Kiếm Hiệp Nhập Vai' || trimmed === 'Kiếm Hiệp / Tiên Hiệp') return 'Kiếm Hiệp / Tiên Hiệp';
  return trimmed;
}

export function normalizeAndDeduplicateCategories(categories: (string | null | undefined)[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const c of categories) {
    if (!c) continue;
    const norm = normalizeCategory(c);
    if (!norm || norm === 'Tất cả' || norm === 'all') continue;
    if (!seen.has(norm)) {
      seen.add(norm);
      result.push(norm);
    }
  }
  result.sort((a, b) => a.localeCompare(b, 'vi'));
  return ['Tất cả', ...result];
}

class DataService {
  private games: GameItem[] = [];
  private codesMap: Map<string, GiftCode[]> = new Map();
  private isLoaded: boolean = false;
  private categories: string[] = [];
  private cachedServerGames: Map<string, GameItem> = new Map();
  private cachedGameFetchTime: Map<string, number> = new Map();
  private listeners: Set<() => void> = new Set();
  private codesFallbackLoadingPromise: Promise<void> | null = null;
  private codesFallbackLoaded: boolean = false;
  private logoutEpoch: number = 0;
  private sessionGeneration: number = 0;

  // Local storage keys
  private readonly BOOKMARKS_KEY = 'pine_bookmarks';
  private readonly VOTES_KEY = 'pine_votes';
  private readonly CUSTOM_CODES_KEY = 'pine_custom_codes';
  private readonly USER_KEY = 'pine_user';
  private readonly CLAIMED_CODES_KEY = 'pine_claimed_giveaways';
  private readonly ORDERS_KEY = 'pine_orders';
  private readonly MISSION_REWARDS_KEY = 'pine_my_mission_rewards_v1';
  private readonly STORE_PRODUCTS_KEY = 'pine_admin_store_products_v4';
  private readonly UTILITIES_KEY = 'pine_admin_utilities_v4';
  private readonly GIVEAWAYS_KEY = 'pine_admin_giveaways_v4';

  // Seed sample Store Products, Utilities & Giveaways from shared seedData
  private defaultStoreProducts: StoreProduct[] = DEFAULT_STORE_PRODUCTS;
  private defaultUtilities: UtilityProduct[] = DEFAULT_UTILITY_PRODUCTS;

  constructor() {
    this.cleanupLegacyV3Data();
    this.setupSyncListeners();
    this.processData().catch(() => {});
  }

  private readonly DATASET_VERSION = 'pine_dataset_2026_10_30_v41';

  private cleanupLegacyV3Data(): void {
    if (typeof window === 'undefined') return;
    try {
      const currentVer = localStorage.getItem('pine_dataset_version');
      if (currentVer !== this.DATASET_VERSION) {
        // Clear cached game, code, giveaways and utilities lists to load newest datasets with 100% fresh data
        localStorage.removeItem('pine_admin_games_v5');
        localStorage.removeItem('pine_admin_free_codes_v5');
        localStorage.removeItem('pine_admin_games_v4');
        localStorage.removeItem('pine_admin_free_codes_v4');
        localStorage.removeItem('pine_admin_utilities_v4');
        localStorage.removeItem('pine_utilities');
        localStorage.removeItem('pine_admin_giveaways_v4');
        localStorage.removeItem(this.GIVEAWAYS_KEY);
        localStorage.setItem('pine_dataset_version', this.DATASET_VERSION);
      }

      const obsoleteKeys = [
        'pine_store_products',
        'pine_utilities',
        'pine_giveaways',
        'pine_admin_games_v4',
        'pine_admin_free_codes_v4',
        'pine_admin_games_v3',
        'pine_admin_free_codes_v3',
        'pine_admin_games_v2',
        'pine_admin_free_codes_v2',
        'pine_admin_submissions_v3',
        'pine_admin_giveaways_v3',
        'pine_admin_store_products_v3',
        'pine_admin_utilities_v3',
      ];
      obsoleteKeys.forEach((k) => localStorage.removeItem(k));

      // Clean up phantom giveaway and Delta Force from localStorage if present
      try {
        const rawGw = localStorage.getItem('pine_admin_giveaways_v4') || localStorage.getItem(this.GIVEAWAYS_KEY);
        if (rawGw) {
          const parsed = JSON.parse(rawGw);
          if (Array.isArray(parsed)) {
            const cleaned = parsed.filter(
              (g) =>
                !(g?.title === '15' || (g?.game_name && g.game_name.includes('Thiếu Hiệp')) || (g?.game_slug && g.game_slug.includes('thieu-hiep'))) &&
                g?.id !== 'gw_alienware_vaultbreakers' &&
                g?.id !== 'gw_garena_delta_force' &&
                !(g?.game_name && g.game_name.toLowerCase().includes('delta force'))
            );
            localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(cleaned));
            localStorage.setItem(this.GIVEAWAYS_KEY, JSON.stringify(cleaned));
          }
        }
      } catch {}

      // Clean up test products from localStorage if present
      const testMockIds = new Set([
        'ut_test_01',
        'sp_1', 'sp_2', 'sp_3', 'sp_4', 'sp_5', 'sp_6',
        'sp_hsr_pass',
        'sp_genshin_welkin',
        'sp_roblox_robux_1000',
        'sp_lq_qh_500',
        'sp_ff_kc_520',
        'sp_pubg_uc_600',
      ]);
      try {
        const rawSp = localStorage.getItem('pine_admin_store_products_v4');
        if (rawSp) {
          const parsed = JSON.parse(rawSp);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((p) => p && !testMockIds.has(p.id));
            localStorage.setItem('pine_admin_store_products_v4', JSON.stringify(filtered));
            localStorage.setItem(this.STORE_PRODUCTS_KEY, JSON.stringify(filtered));
          }
        }
      } catch {}
      try {
        const rawUt = localStorage.getItem('pine_admin_utilities_v4');
        if (rawUt) {
          const parsed = JSON.parse(rawUt);
          if (Array.isArray(parsed)) {
            const filtered = parsed.filter((u) => u && !testMockIds.has(u.id));
            localStorage.setItem('pine_admin_utilities_v4', JSON.stringify(filtered));
            localStorage.setItem(this.UTILITIES_KEY, JSON.stringify(filtered));
          }
        }
      } catch {}

      // Reset wallets and revenue to 0 VNĐ
      const resetFlag = 'pine_client_wallet_and_revenue_reset_v5';
      if (!localStorage.getItem(resetFlag)) {
        try {
          const uRaw = localStorage.getItem('pine_user');
          if (uRaw) {
            const u = JSON.parse(uRaw);
            u.wallet_balance = 0;
            localStorage.setItem('pine_user', JSON.stringify(u));
          }
        } catch {}
        localStorage.setItem('pine_orders', JSON.stringify([]));
        localStorage.setItem('pine_admin_orders_v4', JSON.stringify([]));
        localStorage.setItem('pine_admin_transactions_v4', JSON.stringify([]));
        localStorage.setItem(resetFlag, 'true');
      }
    } catch {}
  }

  private reloadTimeout: any = null;

  public reload(): void {
    if (this.reloadTimeout) clearTimeout(this.reloadTimeout);
    this.reloadTimeout = setTimeout(async () => {
      this.isLoaded = false;
      await this.processData();
      this.notifyListeners();
    }, 250);
  }

  private isSellerPortalRoute(): boolean {
    return (
      typeof window !== 'undefined' &&
      /^\/(?:en|vi)?\/?(?:seller|ban-hang|seller-center)(?:\/|$)/i.test(window.location.pathname)
    );
  }

  private setupSyncListeners(): void {
    if (typeof window === 'undefined') return;

    // Purge stale inventory cache from client localStorage to ensure 100% server-authoritative stock
    try {
      if (!window.location.hash.includes('/admin')) {
        localStorage.removeItem('pine_admin_inventory_v4');
      }
    } catch {}

    const isSellerPortalRoute = () => this.isSellerPortalRoute();

    if (!isSellerPortalRoute()) {
      // Gentle deferred background sync so initial paint and /api/games load in <100ms
      setTimeout(() => {
        if (!isSellerPortalRoute()) this.syncWithCloudflareKV();
      }, 1200);
      this.refreshCurrentUserBalance();
    }

    // Sync when returning to tab
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && !isSellerPortalRoute()) {
        this.syncWithCloudflareKV();
      }
    });

    // Periodic gentle background sync for live catalog & stats when tab is visible (120s to avoid D1 polling storms)
    setInterval(() => {
      if (document.visibilityState === 'visible' && !isSellerPortalRoute()) {
        this.syncWithCloudflareKV();
      }
    }, 120000);

    // Storage event listener (Filtered to data collections only)
    window.addEventListener('storage', (e) => {
      if (
        e.key &&
        (e.key.startsWith('pine_admin_store_products') ||
          e.key.startsWith('pine_admin_utilities') ||
          e.key.startsWith('pine_deleted_store_products') ||
          e.key.startsWith('pine_deleted_utilities') ||
          e.key.startsWith('pine_admin_games') ||
          e.key.startsWith('pine_admin_free_codes') ||
          e.key.startsWith('pine_admin_custom_free_codes') ||
          e.key.startsWith('pine_deleted_free_codes') ||
          e.key.startsWith('pine_admin_giveaways') ||
          e.key.startsWith('pine_admin_content') ||
          e.key.startsWith('pine_admin_sepay'))
      ) {
        this.reload();
      }
    });

    // Custom Window Events
    window.addEventListener('pine_admin_data_updated', () => {
      this.reload();
    });

    window.addEventListener('SEPAY_UPDATED', () => {
      this.notifyListeners();
    });

    // Cross-tab & Cross-origin BroadcastChannel for instant sync without reload
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        const bc = new BroadcastChannel('pine_data_sync');
        bc.onmessage = (event) => {
          const type = String(event.data?.type || event.data?.key || '');
          if (!type) return;

          // Ignore ephemeral operational events (analytics, stats, copy, marketing, pings)
          if (
            type.startsWith('COPY_') ||
            type.startsWith('STATS_') ||
            type.startsWith('REAL_EVENT') ||
            type.startsWith('MEMBER_') ||
            type.startsWith('SEPAY_') ||
            type === 'PING' ||
            type === 'PONG'
          ) {
            return;
          }

          if (type.includes('content') || type.includes('branding')) {
            if (isSellerPortalRoute()) return;
            this.syncWithCloudflareKV().then(() => {
              this.reload();
              window.dispatchEvent(new CustomEvent('pine_admin_content_updated'));
            });
          } else if (
            type.includes('games') ||
            type.includes('codes') ||
            type.includes('products') ||
            type.includes('utilities') ||
            type.includes('giveaways') ||
            type === 'ADMIN_DATA_UPDATED' ||
            type === 'pine_admin_data_updated'
          ) {
            this.reload();
          }
        };
      } catch {}
    }
  }

  public async pushToCloudflareKV(key: string, data: any): Promise<void> {
    try {
      const token =
        typeof window !== 'undefined'
          ? localStorage.getItem('pine_auth_token') ||
            sessionStorage.getItem('pine_auth_token') ||
            this.getCurrentUser()?.session_token ||
            ''
          : '';
      let adminSecret =
        typeof window !== 'undefined'
          ? sessionStorage.getItem('pine_admin_sync_key') || localStorage.getItem('pine_admin_sync_key') || ''
          : '';

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
      };
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      if (adminSecret) {
        headers['X-Sync-Key'] = adminSecret;
        if (!token) headers['Authorization'] = `Bearer ${adminSecret}`;
      }

      const endpoints: string[] = ['/api/sync'];
      if (typeof window !== 'undefined') {
        const host = window.location.hostname;
        if (!host.includes('universal-mall-shop.pages.dev') && !host.includes('codegame.shop') && !host.includes('localhost')) {
          endpoints.push('/api/sync');
        }
        if (!host.includes('web-code-game.pages.dev') && !host.includes('localhost')) {
          endpoints.push('https://universal-mall-shop.pages.dev/api/sync');
        }
        if (!host.includes('admin-code-game-shop.pages.dev') && !host.includes('localhost')) {
          endpoints.push('https://admin-universal-mall.pages.dev/api/sync');
        }
      }

      await Promise.allSettled(
        endpoints.map((url) =>
          fetch(url, {
            method: 'POST',
            headers,
            body: JSON.stringify({ key, data }),
          }).catch(() => {})
        )
      );
    } catch {}
  }

  private activeSyncPromise: Promise<void> | null = null;

  /**
   * Lightweight sync specifically for CMS Branding & Content (only 4 KB, takes 15ms)
   * Avoids downloading massive game catalogs when only site branding/content is needed.
   */
  public async syncBrandingAndContentOnly(): Promise<void> {
    try {
      const res = await fetch(`/api/sync?key=wcg_admin_content_v4&fresh=1&_t=${Date.now()}`, {
        headers: { 'Cache-Control': 'no-cache, no-store' },
      });
      if (res.ok) {
        const json = await res.json();
        const incoming = json.data || json.content;
        if (incoming && Array.isArray(incoming) && incoming.length > 0) {
          const currentContent = localStorage.getItem('pine_admin_content_v4');
          const newContent = JSON.stringify(incoming);
          if (currentContent !== newContent) {
            try {
              localStorage.setItem('pine_admin_content_v4', newContent);
            } catch {}
          }
          // Always notify components of up-to-date CMS items
          window.dispatchEvent(new CustomEvent('pine_admin_content_updated', { detail: incoming }));

          // Specifically propagate floating notification setting
          const floatingItem = incoming.find((i: any) => i && i.key === 'floating_notification');
          if (floatingItem) {
            const extra = floatingItem.extraData && typeof floatingItem.extraData === 'object' ? floatingItem.extraData : {};
            const cfg: FloatingNotificationConfig = {
              ...DEFAULT_FLOATING_NOTIFICATION,
              ...extra,
              enabled: floatingItem.isActive !== false,
              title: floatingItem.title || DEFAULT_FLOATING_NOTIFICATION.title,
              message: floatingItem.content || DEFAULT_FLOATING_NOTIFICATION.message,
              updatedAt: extra.updatedAt || floatingItem.updatedAt || new Date().toISOString(),
            };
            try {
              localStorage.setItem('pine_admin_floating_notification_v1', JSON.stringify(cfg));
            } catch {}
            window.dispatchEvent(new CustomEvent('pine_floating_notification_updated', { detail: cfg }));
          }
        }
      }
    } catch {}
  }

    public async syncGiveaways(): Promise<GiveawayCampaign[]> {
    try {
      const res = await fetch(`/api/sync?key=wcg_admin_giveaways_v4&fresh=1&_t=${Date.now()}`, {
        headers: { 'Cache-Control': 'no-cache, no-store' },
      });
      if (res.ok) {
        const json = await res.json();
        const incoming = json.data || json.giveaways;
        if (incoming && Array.isArray(incoming) && incoming.length > 0) {
          const currentGw = localStorage.getItem('pine_admin_giveaways_v4');
          const newGw = JSON.stringify(incoming);
          if (currentGw !== newGw) {
            localStorage.setItem('pine_admin_giveaways_v4', newGw);
            localStorage.setItem(this.GIVEAWAYS_KEY, newGw);
            window.dispatchEvent(new CustomEvent('pine_giveaways_updated', { detail: incoming }));
            this.reload();
          }
          return incoming;
        }
      }
    } catch {}
    return this.getGiveaways();
  }

public async syncWithCloudflareKV(forceFresh: boolean = false): Promise<void> {
    if (this.activeSyncPromise) {
      return this.activeSyncPromise;
    }

    this.activeSyncPromise = (async () => {
      try {
        const isSellerPortal = typeof window !== 'undefined' &&
          isSellerPortalPathname(window.location.pathname.toLowerCase());
        if (isSellerPortal && !forceFresh) {
          return;
        }
        const isAdmin = typeof window !== 'undefined' && (
          window.location.hash.includes('/admin') ||
          window.location.pathname.startsWith('/admin') ||
          window.location.hostname.includes('admin-code-game-shop') ||
          Boolean(sessionStorage.getItem('pine_admin_session')) ||
          Boolean(localStorage.getItem('pine_admin_authenticated') === 'true')
        );
        if (!isAdmin) {
          // Public visitor fast path: Call /api/sync-lite to get essential data in 1 compressed request (~49KB, TTFB < 100ms)
          try {
            const resLite = await fetch('/api/sync-lite');
            if (resLite.ok) {
              const json = await resLite.json();
              if (json && json.success) {
                // Calibrate deterministic marketing clock
                const dateHeader = resLite.headers.get('date');
                const xServerTime = resLite.headers.get('X-Server-Time');
                const serverTimeStr = xServerTime || dateHeader || json.serverTime || json.timestamp;
                if (serverTimeStr) {
                  const serverTimeMs = Date.parse(serverTimeStr);
                  if (!isNaN(serverTimeMs)) {
                    marketingService.calibrateServerTime(serverTimeMs);
                  }
                }

                // Marketing click counters
                if (typeof json.masterCopyClicks === 'number') {
                  marketingService.syncFromHub(undefined, json.masterCopyClicks);
                }

                // Apply Growth config
                if (json.growthConfig && typeof json.growthConfig === 'object') {
                  try {
                    const { growthService } = await import('./growthService');
                    growthService.applyServerConfig(json.growthConfig);
                  } catch {}
                }

                // Apply Marketing config
                if (json.marketingConfig && typeof json.marketingConfig === 'object') {
                  try {
                    localStorage.setItem('pine_marketing_config_v1', JSON.stringify(json.marketingConfig));
                    window.dispatchEvent(new CustomEvent('pine_marketing_config_updated', { detail: json.marketingConfig }));
                  } catch {}
                }

                // Apply Unified Brand Identity SSOT from /api/sync-lite (0 extra requests)
                if (json.brandIdentity && typeof json.brandIdentity === 'object') {
                  setActiveBrandIdentity(json.brandIdentity, { persist: true, emitEvent: true });
                }

                // Apply CMS Branding & Content
                if (json.content && Array.isArray(json.content) && json.content.length > 0) {
                  const currentContent = localStorage.getItem('pine_admin_content_v4');
                  const newContent = JSON.stringify(json.content);
                  if (currentContent !== newContent) {
                    try {
                      localStorage.setItem('pine_admin_content_v4', newContent);
                    } catch {}
                    window.dispatchEvent(new CustomEvent('pine_admin_content_updated', { detail: json.content }));
                  }
                  const floatingItem = json.content.find((i: any) => i && i.key === 'floating_notification');
                  if (floatingItem) {
                    const extra = floatingItem.extraData && typeof floatingItem.extraData === 'object' ? floatingItem.extraData : {};
                    const cfg: FloatingNotificationConfig = {
                      ...DEFAULT_FLOATING_NOTIFICATION,
                      ...extra,
                      enabled: floatingItem.isActive !== false,
                      title: floatingItem.title || DEFAULT_FLOATING_NOTIFICATION.title,
                      message: floatingItem.content || DEFAULT_FLOATING_NOTIFICATION.message,
                      updatedAt: extra.updatedAt || floatingItem.updatedAt || new Date().toISOString(),
                    };
                    try {
                      localStorage.setItem('pine_admin_floating_notification_v1', JSON.stringify(cfg));
                    } catch {}
                    window.dispatchEvent(new CustomEvent('pine_floating_notification_updated', { detail: cfg }));
                  }
                }

                // Apply Active Giveaways
                if (json.giveaways && Array.isArray(json.giveaways) && json.giveaways.length > 0) {
                  const currentGw = localStorage.getItem('pine_admin_giveaways_v4');
                  const newGw = JSON.stringify(json.giveaways);
                  if (currentGw !== newGw) {
                    try {
                      localStorage.setItem('pine_admin_giveaways_v4', newGw);
                      localStorage.setItem(this.GIVEAWAYS_KEY, newGw);
                    } catch {}
                    window.dispatchEvent(new CustomEvent('pine_giveaways_updated', { detail: json.giveaways }));
                  }
                }

                // Apply Upcoming Games
                if (json.upcomingGames && Array.isArray(json.upcomingGames) && json.upcomingGames.length > 0) {
                  try {
                    localStorage.setItem('pine_cached_upcoming_games_v1', JSON.stringify(json.upcomingGames));
                    localStorage.setItem('pine_admin_upcoming_games_v1', JSON.stringify(json.upcomingGames));
                  } catch {}
                  window.dispatchEvent(new CustomEvent('pine_upcoming_games_updated', { detail: json.upcomingGames }));
                }

                // Apply Game Events
                if (json.gameEvents && Array.isArray(json.gameEvents) && json.gameEvents.length > 0) {
                  try {
                    gameEventService.syncFromCloudflare(json.gameEvents);
                  } catch {}
                }

                // Apply News Articles
                if (json.newsArticles && Array.isArray(json.newsArticles) && json.newsArticles.length > 0) {
                  try {
                    newsService.applyServerSnapshot(json.newsArticles);
                  } catch {}
                }

                // Apply Store Products & Categories
                if (json.storeProducts && Array.isArray(json.storeProducts)) {
                  try {
                    let delList: string[] = [];
                    if (json.deletedStoreProducts && Array.isArray(json.deletedStoreProducts)) {
                      delList = json.deletedStoreProducts;
                      localStorage.setItem('pine_deleted_store_products', JSON.stringify(delList));
                    } else {
                      try {
                        const delRaw = localStorage.getItem('pine_deleted_store_products');
                        if (delRaw) delList = JSON.parse(delRaw);
                      } catch {}
                    }
                    const delSet = new Set(delList);
                    delSet.add('sp_idle-cat-gunner_mw5yrnka');
                    localStorage.setItem('pine_deleted_store_products', JSON.stringify(Array.from(delSet)));
                    const filtered = json.storeProducts.filter((p: any) => p && p.id && !delSet.has(p.id));
                    const serverEpoch = String(json.catalogEpoch || '');
                    const prevEpoch = localStorage.getItem('pine_catalog_epoch_v1') || '';
                    const currentSp = localStorage.getItem('pine_admin_store_products_v4');
                    const newSp = JSON.stringify(filtered);
                    if (currentSp !== newSp || (serverEpoch && serverEpoch !== prevEpoch)) {
                      localStorage.setItem('pine_admin_store_products_v4', newSp);
                      localStorage.setItem(this.STORE_PRODUCTS_KEY, newSp);
                    }
                    if (serverEpoch) {
                      localStorage.setItem('pine_catalog_epoch_v1', serverEpoch);
                    }
                    if (json.storeCategories && Array.isArray(json.storeCategories)) {
                      localStorage.setItem('pine_admin_store_categories_v1', JSON.stringify(json.storeCategories));
                    }
                    window.dispatchEvent(new CustomEvent('pine_store_products_updated', { detail: filtered }));
                    window.dispatchEvent(new CustomEvent('pine_store_settings_updated', { detail: { products: filtered, categories: json.storeCategories } }));
                    window.dispatchEvent(new CustomEvent('pine_admin_data_updated'));
                    this.notifyListeners();
                  } catch (err) {
                    console.warn('[dataService] Failed to cache store products from sync-lite:', err);
                  }
                }

                return;
              }
            }
          } catch (e) {
            console.warn('[dataService] sync-lite fetch failed, falling back:', e);
          }

          // Fallback if /api/sync-lite fails
          await Promise.allSettled([
            this.syncBrandingAndContentOnly(),
            this.syncGiveaways(),
            newsService.syncFromServer(),
          ]);
          return;
        }
        const shouldBypass = forceFresh && isAdmin;
        const fetchOpts: RequestInit = shouldBypass ? { headers: { 'Cache-Control': 'no-cache, no-store' } } : {};
        const url = shouldBypass ? '/api/sync?fresh=1' : '/api/sync';
        const res = await fetch(url, fetchOpts);
        if (res.ok) {
          const dateHeader = res.headers.get('date');
          const xServerTime = res.headers.get('X-Server-Time');
          const json = await res.json();

          // Calibrate deterministic marketing clock to Cloudflare edge atomic time
          const serverTimeStr = xServerTime || dateHeader || (json && (json.serverTime || json.timestamp));
          if (serverTimeStr) {
            const serverTimeMs = Date.parse(serverTimeStr);
            if (!isNaN(serverTimeMs)) {
              marketingService.calibrateServerTime(serverTimeMs);
            }
          }

          // Sync real marketing events & master copy counter from Cloudflare KV hub
          if (json && (json.recentRealEvents || typeof json.masterCopyClicks === 'number' || json.realProductSoldCounts || json.realGiveawayClaimedCounts)) {
            marketingService.syncFromHub(
              json.recentRealEvents,
              json.masterCopyClicks,
              json.realProductSoldCounts,
              json.realGiveawayClaimedCounts,
              json.masterCopyClicksDate
            );
          }

          if (json && json.success) {
            let hasChanges = false;
            if (json.games && Array.isArray(json.games) && json.games.length > 0) {
              try {
                const currentGames = localStorage.getItem('pine_admin_games_v5');
                const newGames = JSON.stringify(json.games);
                if (currentGames !== newGames) {
                  localStorage.setItem('pine_admin_games_v5', newGames);
                  hasChanges = true;
                }
              } catch {}
            }
            if (json.freeCodes && Array.isArray(json.freeCodes) && json.freeCodes.length > 0) {
              try {
                const newCodes = JSON.stringify(json.freeCodes);
                if (newCodes.length <= 1.5 * 1024 * 1024) {
                  const currentCodes = localStorage.getItem('pine_admin_free_codes_v5');
                  if (currentCodes !== newCodes) {
                    localStorage.setItem('pine_admin_free_codes_v5', newCodes);
                    hasChanges = true;
                  }
                }
              } catch {}
            }
            if (json.deletedFreeCodes && Array.isArray(json.deletedFreeCodes)) {
              try {
                const currentDel = localStorage.getItem('pine_deleted_free_codes');
                const newDel = JSON.stringify(json.deletedFreeCodes);
                if (currentDel !== newDel) {
                  localStorage.setItem('pine_deleted_free_codes', newDel);
                  hasChanges = true;
                }
              } catch {}
            }
            if (json.customFreeCodes && Array.isArray(json.customFreeCodes)) {
              try {
                const currentCustom = localStorage.getItem('pine_admin_custom_free_codes_v1');
                const newCustom = JSON.stringify(json.customFreeCodes);
                if (currentCustom !== newCustom) {
                  localStorage.setItem('pine_admin_custom_free_codes_v1', newCustom);
                  hasChanges = true;
                  window.dispatchEvent(new CustomEvent('pine_admin_custom_codes_updated', { detail: json.customFreeCodes }));
                }
              } catch {}
            }
            if (json.content && Array.isArray(json.content) && json.content.length > 0) {
              try {
                const currentContent = localStorage.getItem('pine_admin_content_v4');
                const newContent = JSON.stringify(json.content);
                if (currentContent !== newContent) {
                  localStorage.setItem('pine_admin_content_v4', newContent);
                  hasChanges = true;
                  window.dispatchEvent(new CustomEvent('pine_admin_content_updated', { detail: json.content }));
                }
              } catch {}
            }
            if (json.submissions && Array.isArray(json.submissions)) {
              try {
                const currentSubs = localStorage.getItem('pine_admin_submissions_v4');
                const newSubs = JSON.stringify(json.submissions);
                if (currentSubs !== newSubs) {
                  localStorage.setItem('pine_admin_submissions_v4', newSubs);
                  hasChanges = true;
                }
              } catch {}
            }
            if (json.privateCodes && Array.isArray(json.privateCodes)) {
              const currentPriv = localStorage.getItem('pine_admin_private_codes_v4');
              const newPriv = JSON.stringify(json.privateCodes);
              if (currentPriv !== newPriv) {
                localStorage.setItem('pine_admin_private_codes_v4', newPriv);
                hasChanges = true;
              }
            }
            if (json.inventory && Array.isArray(json.inventory)) {
              const currentInvRaw = localStorage.getItem('pine_admin_inventory_v4');
              let localInv: any[] = [];
              try {
                localInv = currentInvRaw ? JSON.parse(currentInvRaw) : [];
              } catch {}

              const mergedMap = new Map<string, any>();
              json.inventory.forEach((item: any) => {
                if (item && item.codeValue) {
                  const uniqueKey = item.id || `${item.sku}_${item.codeValue.trim()}`;
                  mergedMap.set(uniqueKey, item);
                }
              });

              localInv.forEach((localItem) => {
                if (localItem && localItem.codeValue) {
                  const uniqueKey = localItem.id || `${localItem.sku}_${localItem.codeValue.trim()}`;
                  if (!mergedMap.has(uniqueKey)) {
                    mergedMap.set(uniqueKey, localItem);
                  } else if (localItem.status === 'SOLD') {
                    mergedMap.set(uniqueKey, localItem);
                  }
                }
              });

              const mergedList = Array.from(mergedMap.values());
              const newInv = JSON.stringify(mergedList);
              if (currentInvRaw !== newInv) {
                localStorage.setItem('pine_admin_inventory_v4', newInv);
                hasChanges = true;
              }
            }
            if (json.orders && Array.isArray(json.orders)) {
              const currentOrdersRaw = localStorage.getItem('pine_admin_orders_v4');
              let localOrders: any[] = [];
              try {
                localOrders = currentOrdersRaw ? JSON.parse(currentOrdersRaw) : [];
              } catch {}

              const mergedMap = new Map<string, any>();
              json.orders.forEach((o: any) => {
                if (o && (o.id || o.orderCode)) {
                  const key = o.id || o.orderCode;
                  mergedMap.set(key, o);
                }
              });

              localOrders.forEach((localOrder) => {
                if (localOrder && (localOrder.id || localOrder.orderCode)) {
                  const key = localOrder.id || localOrder.orderCode;
                  if (!mergedMap.has(key)) {
                    mergedMap.set(key, localOrder);
                  }
                }
              });

              const mergedOrders = Array.from(mergedMap.values());
              const newOrders = JSON.stringify(mergedOrders);
              if (currentOrdersRaw !== newOrders) {
                localStorage.setItem('pine_admin_orders_v4', newOrders);
                hasChanges = true;
              }
            }
            if (json.transactions && Array.isArray(json.transactions)) {
              const currentTxRaw = localStorage.getItem('pine_admin_transactions_v4');
              let localTxs: any[] = [];
              try {
                localTxs = currentTxRaw ? JSON.parse(currentTxRaw) : [];
              } catch {}

              const mergedMap = new Map<string, any>();
              json.transactions.forEach((tx: any) => {
                if (tx && (tx.id || tx.referenceId)) {
                  const key = tx.id || tx.referenceId;
                  mergedMap.set(key, tx);
                }
              });

              localTxs.forEach((localTx) => {
                if (localTx && (localTx.id || localTx.referenceId)) {
                  const key = localTx.id || localTx.referenceId;
                  if (!mergedMap.has(key)) {
                    mergedMap.set(key, localTx);
                  }
                }
              });

              const mergedTxs = Array.from(mergedMap.values());
              const newTx = JSON.stringify(mergedTxs);
              if (currentTxRaw !== newTx) {
                localStorage.setItem('pine_admin_transactions_v4', newTx);
                hasChanges = true;
              }
            }
            if (json.deletedGiveaways && Array.isArray(json.deletedGiveaways)) {
              const currentDelGw = localStorage.getItem('pine_deleted_giveaways');
              const newDelGw = JSON.stringify(json.deletedGiveaways);
              if (currentDelGw !== newDelGw) {
                localStorage.setItem('pine_deleted_giveaways', newDelGw);
                hasChanges = true;
              }
            }
            if (json.giveaways && Array.isArray(json.giveaways)) {
              let deletedGwSet = new Set<string>();
              try {
                const delRaw = localStorage.getItem('pine_deleted_giveaways');
                if (delRaw) deletedGwSet = new Set(JSON.parse(delRaw));
              } catch {}
              if (json.deletedGiveaways && Array.isArray(json.deletedGiveaways)) {
                json.deletedGiveaways.forEach((id: string) => deletedGwSet.add(id));
              }

              const incomingGw: any[] = json.giveaways.filter(
                (g: any) =>
                  g &&
                  g.id &&
                  !deletedGwSet.has(g.id) &&
                  !(g.title === '15' && g.game_name && g.game_name.includes('Thiếu Hiệp')) &&
                  g.id !== 'gw_alienware_vaultbreakers' &&
                  g.id !== 'gw_garena_delta_force' &&
                  !(g.game_name && g.game_name.toLowerCase().includes('delta force'))
              );
              if (incomingGw.length > 0) {
                const currentGw = localStorage.getItem('pine_admin_giveaways_v4');
                const newGw = JSON.stringify(incomingGw);
                if (currentGw !== newGw) {
                  localStorage.setItem('pine_admin_giveaways_v4', newGw);
                  localStorage.setItem(this.GIVEAWAYS_KEY, newGw);
                  hasChanges = true;
                }
                window.dispatchEvent(new CustomEvent('pine_giveaways_updated', { detail: incomingGw }));
              }
            }
            if (json.deletedStoreProducts && Array.isArray(json.deletedStoreProducts)) {
              const currentDel = localStorage.getItem('pine_deleted_store_products');
              const newDel = JSON.stringify(json.deletedStoreProducts);
              if (currentDel !== newDel) {
                localStorage.setItem('pine_deleted_store_products', newDel);
                hasChanges = true;
              }
            }
            if (json.deletedUtilities && Array.isArray(json.deletedUtilities)) {
              const currentDel = localStorage.getItem('pine_deleted_utilities');
              const newDel = JSON.stringify(json.deletedUtilities);
              if (currentDel !== newDel) {
                localStorage.setItem('pine_deleted_utilities', newDel);
                hasChanges = true;
              }
            }
            if (json.storeProducts && Array.isArray(json.storeProducts)) {
              let delList: string[] = [];
              try {
                const delRaw = localStorage.getItem('pine_deleted_store_products');
                if (delRaw) delList = JSON.parse(delRaw);
              } catch {}
              const delSet = new Set(delList);
              const filtered = json.storeProducts.filter((p: any) => p && p.id && !delSet.has(p.id));
              const currentSp = localStorage.getItem('pine_admin_store_products_v4');
              const newSp = JSON.stringify(filtered);
              if (currentSp !== newSp) {
                localStorage.setItem('pine_admin_store_products_v4', newSp);
                localStorage.setItem(this.STORE_PRODUCTS_KEY, newSp);
                hasChanges = true;
              }
              window.dispatchEvent(new CustomEvent('pine_store_products_updated', { detail: filtered }));
            }
            if (json.utilities && Array.isArray(json.utilities)) {
              let delList: string[] = [];
              try {
                const delRaw = localStorage.getItem('pine_deleted_utilities');
                if (delRaw) delList = JSON.parse(delRaw);
              } catch {}
              const delSet = new Set(delList);
              const filtered = json.utilities.filter((u: any) => u && u.id && !delSet.has(u.id));
              const currentUt = localStorage.getItem('pine_admin_utilities_v4');
              const newUt = JSON.stringify(filtered);
              if (currentUt !== newUt) {
                localStorage.setItem('pine_admin_utilities_v4', newUt);
                localStorage.setItem(this.UTILITIES_KEY, newUt);
                hasChanges = true;
              }
              window.dispatchEvent(new CustomEvent('pine_utilities_updated', { detail: filtered }));
            }
            if (json.utilitiesGlobalShowSold !== undefined) {
              const currentVal = localStorage.getItem('pine_utilities_global_show_sold');
              const newVal = String(json.utilitiesGlobalShowSold);
              if (currentVal !== newVal) {
                localStorage.setItem('pine_utilities_global_show_sold', newVal);
                localStorage.setItem('pine_admin_show_sold_util', newVal);
                hasChanges = true;
                window.dispatchEvent(new CustomEvent('pine_utilities_settings_updated', { detail: { showSold: json.utilitiesGlobalShowSold } }));
                window.dispatchEvent(new Event('pine_sold_count_updated'));
              }
            }
            if (json.storeGlobalShowSold !== undefined) {
              const currentVal = localStorage.getItem('pine_store_global_show_sold');
              const newVal = String(json.storeGlobalShowSold);
              if (currentVal !== newVal) {
                localStorage.setItem('pine_store_global_show_sold', newVal);
                localStorage.setItem('pine_admin_show_sold_store', newVal);
                hasChanges = true;
                window.dispatchEvent(new CustomEvent('pine_store_settings_updated', { detail: { showSold: json.storeGlobalShowSold } }));
                window.dispatchEvent(new Event('pine_sold_count_updated'));
              }
            }
            if (json.utilityCategories && Array.isArray(json.utilityCategories)) {
              const currentCats = localStorage.getItem('pine_admin_utility_categories_v1');
              const newCats = JSON.stringify(json.utilityCategories);
              if (currentCats !== newCats) {
                localStorage.setItem('pine_admin_utility_categories_v1', newCats);
                hasChanges = true;
              }
            }
            if (json.storeCategories && Array.isArray(json.storeCategories)) {
              const currentCats = localStorage.getItem('pine_admin_store_categories_v1');
              const newCats = JSON.stringify(json.storeCategories);
              if (currentCats !== newCats) {
                localStorage.setItem('pine_admin_store_categories_v1', newCats);
                hasChanges = true;
              }
            }
            if (json.publicPayment && typeof json.publicPayment === 'object') {
              const currentSepay = localStorage.getItem('pine_admin_sepay_v4');
              let currentObj = currentSepay ? JSON.parse(currentSepay) : {};
              const updated = { ...currentObj, ...json.publicPayment };
              const newSepay = JSON.stringify(updated);
              if (currentSepay !== newSepay) {
                localStorage.setItem('pine_admin_sepay_v4', newSepay);
                hasChanges = true;
              }
            } else if (json.sepay && typeof json.sepay === 'object') {
              const currentSepay = localStorage.getItem('pine_admin_sepay_v4');
              const newSepay = JSON.stringify(json.sepay);
              if (currentSepay !== newSepay) {
                localStorage.setItem('pine_admin_sepay_v4', newSepay);
                hasChanges = true;
              }
            }
            if (json.marketingConfig && typeof json.marketingConfig === 'object') {
              const currentMarketingRaw = localStorage.getItem('pine_marketing_config_v1');
              let localCfg: any = null;
              try {
                if (currentMarketingRaw) localCfg = JSON.parse(currentMarketingRaw);
              } catch {}

              const serverLastUpdated = json.marketingConfig.lastUpdated ? Date.parse(json.marketingConfig.lastUpdated) : 0;
              const localLastUpdated = localCfg?.lastUpdated ? Date.parse(localCfg.lastUpdated) : 0;
              const hasAdminAuth = typeof window !== 'undefined' && Boolean(
                localStorage.getItem('pine_auth_token') ||
                sessionStorage.getItem('pine_auth_token') ||
                localStorage.getItem('pine_admin_sync_key') ||
                sessionStorage.getItem('pine_admin_sync_key')
              );

              // Server Cloudflare D1 is authoritative SSOT: customers always accept server config whenever it arrives or changes
              if (!localCfg || isNaN(localLastUpdated) || serverLastUpdated >= localLastUpdated || !hasAdminAuth) {
                const newMarketing = JSON.stringify(json.marketingConfig);
                if (currentMarketingRaw !== newMarketing) {
                  localStorage.setItem('pine_marketing_config_v1', newMarketing);
                  window.dispatchEvent(new CustomEvent('pine_marketing_config_updated', { detail: json.marketingConfig }));
                }
              } else if (hasAdminAuth && localLastUpdated > serverLastUpdated) {
                // Admin has newer local changes than server KV: auto-heal server asynchronously without reverting local state!
                this.pushToCloudflareKV('pine_marketing_config_v1', localCfg);
              }
            }
            if (json.growthConfig && typeof json.growthConfig === 'object') {
              const currentGrowthRaw = localStorage.getItem('pine_growth_config_v1');
              let localGrowth: any = null;
              try {
                if (currentGrowthRaw) localGrowth = JSON.parse(currentGrowthRaw);
              } catch {}

              const serverLastUpdated = json.growthConfig.lastUpdated ? Date.parse(json.growthConfig.lastUpdated) : 0;
              const localLastUpdated = localGrowth?.lastUpdated ? Date.parse(localGrowth.lastUpdated) : 0;
              const hasAdminAuth = typeof window !== 'undefined' && Boolean(
                localStorage.getItem('pine_auth_token') ||
                sessionStorage.getItem('pine_auth_token') ||
                localStorage.getItem('pine_admin_sync_key') ||
                sessionStorage.getItem('pine_admin_sync_key')
              );

              if (!localGrowth || isNaN(localLastUpdated) || serverLastUpdated >= localLastUpdated || !hasAdminAuth) {
                const newGrowth = JSON.stringify(json.growthConfig);
                localStorage.setItem('pine_growth_config_v1', newGrowth);
                window.dispatchEvent(new CustomEvent('pine_growth_config_updated', { detail: json.growthConfig }));
              } else if (hasAdminAuth && localLastUpdated > serverLastUpdated) {
                this.pushToCloudflareKV('pine_growth_config_v1', localGrowth);
              }
            }
            if (json.deletedNewsArticles && Array.isArray(json.deletedNewsArticles)) {
              const currentDel = localStorage.getItem('pine_deleted_news_articles_v1');
              const newDel = JSON.stringify(json.deletedNewsArticles);
              if (currentDel !== newDel) {
                localStorage.setItem('pine_deleted_news_articles_v1', newDel);
              }
            }
            if (json.newsArticles && Array.isArray(json.newsArticles)) {
              let deletedSet = new Set<string>(['sp_idle-cat-gunner_mw5yrnka']);
              try {
                const delRaw = localStorage.getItem('pine_deleted_news_articles_v1');
                if (delRaw) {
                  const p = JSON.parse(delRaw);
                  if (Array.isArray(p)) deletedSet = new Set(p.map(String));
                }
              } catch {}

              const cleanArticles = json.newsArticles.filter(
                (a: any) => !deletedSet.has(a.id) && !deletedSet.has(a.slug)
              );
              const currentNews = localStorage.getItem('pine_news_articles_v1');
              let existingLocalArticles: any[] = [];
              try {
                if (currentNews) existingLocalArticles = JSON.parse(currentNews);
              } catch {}

              // Chống tụt giảm bài viết: Nếu kho máy chủ tạm thời có ít bài hơn kho cục bộ, bảo toàn bài viết chưa có trên máy chủ
              const serverIdSet = new Set(cleanArticles.map((a: any) => a.id));
              const serverSlugSet = new Set(cleanArticles.map((a: any) => a.slug));
              const localUnsynced = Array.isArray(existingLocalArticles)
                ? existingLocalArticles.filter(
                    (la: any) => la && la.id && !serverIdSet.has(la.id) && !serverSlugSet.has(la.slug) && !deletedSet.has(la.id) && !deletedSet.has(la.slug)
                  )
                : [];
              const finalArticles = [...localUnsynced, ...cleanArticles];

              if (finalArticles.length > 0 || !Array.isArray(existingLocalArticles) || existingLocalArticles.length === 0) {
                const newNews = JSON.stringify(finalArticles);
                if (currentNews !== newNews || json.newsAutoSources || json.newsScheduleConfig) {
                  localStorage.setItem('pine_news_articles_v1', newNews);
                  newsService.applyServerSnapshot(finalArticles, json.newsAutoSources, json.newsScheduleConfig);
                  window.dispatchEvent(new CustomEvent('pine_news_updated', { detail: finalArticles }));
                }
              }
            }
            if (json.eventSchedules && Array.isArray(json.eventSchedules)) {
              const currentSchedulesRaw = localStorage.getItem('pine_event_schedules_v1');
              const newSchedules = JSON.stringify(json.eventSchedules);
              if (currentSchedulesRaw !== newSchedules) {
                localStorage.setItem('pine_event_schedules_v1', newSchedules);
                window.dispatchEvent(new CustomEvent('pine_event_schedules_updated', { detail: json.eventSchedules }));
                hasChanges = true;
              }
            }
            if (hasChanges) {
              console.log('[DataSync] Applied new updates from Cloudflare KV');
              this.reload();
            }
          }
        }
      } catch (err) {}
      finally {
        this.activeSyncPromise = null;
      }
    })();
    return this.activeSyncPromise;
  }

  private notifyListeners(): void {
    this.listeners.forEach((cb) => {
      try {
        cb();
      } catch (err) {
        console.error('Error in DataService listener:', err);
      }
    });
  }

  public subscribe(callback: () => void): () => void {
    this.listeners.add(callback);
    return () => this.listeners.delete(callback);
  }



  private async processData(): Promise<void> {
    if (this.isLoaded) return;

    try {
      this.codesMap.clear();
      this.cachedServerGames.clear();
      this.cachedGameFetchTime.clear();

      // 1. Load Free Codes (Combine Admin Storage with Bundled Master Codes)
      let freeCodesList: Array<{ id?: string; gameSlug?: string; codeValue?: string; rewards?: string; status?: string; expiresAt?: string; createdAt?: string }> = [];
      const savedCodes = localStorage.getItem('pine_admin_free_codes_v5');
      const savedCustom = localStorage.getItem('pine_admin_custom_free_codes_v1');
      const savedDel = localStorage.getItem('pine_deleted_free_codes');

      const deletedIds = new Set<string>();
      if (savedDel) {
        try {
          const parsedDel = JSON.parse(savedDel);
          if (Array.isArray(parsedDel)) parsedDel.forEach((id: string) => deletedIds.add(id));
        } catch {}
      }

      let customList: any[] = [];
      if (savedCustom) {
        try {
          const parsedCustom = JSON.parse(savedCustom);
          if (Array.isArray(parsedCustom)) customList = parsedCustom;
        } catch {}
      }

      if (savedCodes !== null) {
        try {
          const parsed = JSON.parse(savedCodes);
          if (Array.isArray(parsed)) freeCodesList = parsed;
        } catch {}
      }

      // Dynamically load fallback raw games only if offline/fallback is needed and not cached in localStorage
      let rawGamesData: any[] = [];
      const savedGamesCheck = localStorage.getItem('pine_admin_games_v5');
      if (savedGamesCheck === null) {
        try {
          const gamesMod = await import('../data/games188.json');
          rawGamesData = gamesMod.default || [];
        } catch {}
      }

      // Merge custom codes at the top (highest priority) and filter out deleted codes
      const customKeyMap = new Map<string, any>();
      customList.forEach((c) => {
        if (!c) return;
        const cId = c.id || `${c.gameSlug || c.gameId || c.slug}_${c.codeValue || c.code || c.gift_code}`;
        if (!deletedIds.has(cId)) {
          const itemSlug = c.gameSlug || c.gameId || c.game_slug || c.slug;
          const itemCodeVal = c.codeValue || c.code || c.code_value || c.gift_code;
          if (itemSlug && itemCodeVal) {
            customKeyMap.set(cId, {
              ...c,
              id: cId,
              gameSlug: itemSlug,
              codeValue: itemCodeVal,
              rewards: c.rewards || c.description,
              status: c.status,
              expiresAt: c.expiresAt || c.expires_at || c.expiry,
              createdAt: c.createdAt || c.created_at || c.updatedAt,
            });
          }
        }
      });
      freeCodesList = [
        ...Array.from(customKeyMap.values()),
        ...freeCodesList.filter((c) => (!c.id || !deletedIds.has(c.id)) && (!c.id || !customKeyMap.has(c.id))),
      ];

      for (const item of freeCodesList) {
        const slug = item.gameSlug || (item as any).game_slug || (item as any).gameId || (item as any).slug;
        const codeValue = item.codeValue || (item as any).code_value || (item as any).code || (item as any).gift_code;
        if (!slug || !codeValue) continue;

        const normalizedCode = codeValue.trim().toUpperCase();
        const isExp =
          isCodeExpired(item) ||
          item.status === 'EXPIRED' ||
          item.status === 'expired' ||
          normalizedCode === 'ATNGAY1' ||
          normalizedCode === 'ATNGAY2';

        const codeItem = {
          code: codeValue.trim(),
          rewards: item.rewards || 'Quà tân thủ & vật phẩm ingame',
          status: (isExp ? 'expired' : 'active') as 'expired' | 'active',
          expiry: item.expiresAt || (item as any).expires_at || (item as any).expiry || '',
          expiresAt: item.expiresAt || (item as any).expires_at || (item as any).expiry || '',
          expires_at: item.expiresAt || (item as any).expires_at || (item as any).expiry || '',
          added_at: item.createdAt || new Date().toISOString(),
        };

        const list = this.codesMap.get(slug) || [];
        list.push(codeItem);
        this.codesMap.set(slug, list);

        // Alias support: huyen-thoai-hai-tac <-> pirate-legends
        if (slug === 'pirate-legends' || slug === 'huyen-thoai-hai-tac') {
          const altSlug = slug === 'pirate-legends' ? 'huyen-thoai-hai-tac' : 'pirate-legends';
          const altList = this.codesMap.get(altSlug) || [];
          if (!altList.some((x) => x.code.toUpperCase() === codeItem.code.toUpperCase())) {
            altList.push(codeItem);
            this.codesMap.set(altSlug, altList);
          }
        }
      }

      // 2. Process local custom user-submitted codes
      const customCodes = this.getLocalCustomCodes();
      for (const [slug, customList] of Object.entries(customCodes)) {
        const list = this.codesMap.get(slug) || [];
        this.codesMap.set(slug, [...customList, ...list]);
      }

      // 3. Load Games (Prefer Admin Database, fallback to JSON)
      let gamesList: any[] = [];
      const savedGames = localStorage.getItem('pine_admin_games_v5');
      if (savedGames !== null) {
        try {
          const parsed = JSON.parse(savedGames);
          if (Array.isArray(parsed) && parsed.length >= 593) {
            gamesList = parsed;
          } else {
            localStorage.removeItem('pine_admin_games_v5');
          }
        } catch {}
      }
      if (gamesList.length === 0) {
        gamesList = Array.isArray(rawGamesData) ? (rawGamesData as RawGame[]) : [];
      }

      const categorySet = new Set<string>();

      this.games = gamesList
        .filter((g) => g.status !== 'INACTIVE' && g.is_active !== false)
        .map((g, index) => {
          const slug = g.slug || g.id || `game-${index + 1}`;
          const rawId = g.id || slug;

          // Multi-key code lookup to catch any slug variation (with or without -mobile, underscores, or clean names)
          const possibleKeys = [
            slug,
            rawId,
            slug.replace(/-mobile$/i, ''),
            `${slug}-mobile`,
            slug.replace(/_/g, '-'),
            g.name?.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
            g.name?.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
            (slug === 'huyen-thoai-hai-tac' || slug === 'pirate-legends' || rawId === 'huyen-thoai-hai-tac' || rawId === 'pirate-legends') ? 'huyen-thoai-hai-tac' : '',
            (slug === 'huyen-thoai-hai-tac' || slug === 'pirate-legends' || rawId === 'huyen-thoai-hai-tac' || rawId === 'pirate-legends') ? 'pirate-legends' : '',
            (slug === 'yen-van-thap-luc-thanh' || slug === 'where-winds-meet-mobile' || rawId === 'yen-van-thap-luc-thanh' || rawId === 'where-winds-meet-mobile') ? 'yen-van-thap-luc-thanh' : '',
            (slug === 'yen-van-thap-luc-thanh' || slug === 'where-winds-meet-mobile' || rawId === 'yen-van-thap-luc-thanh' || rawId === 'where-winds-meet-mobile') ? 'where-winds-meet-mobile' : '',
            (slug === 'where-winds-meet' || rawId === 'where-winds-meet') ? 'where-winds-meet' : '',
          ].filter(Boolean) as string[];

          const mergedMap = new Map<string, GiftCode>();
          for (const k of possibleKeys) {
            const list = this.codesMap.get(k);
            if (list) {
              list.forEach((c) => {
                if (!mergedMap.has(c.code)) {
                  mergedMap.set(c.code, c);
                }
              });
            }
          }
          const existingCodes = Array.from(mergedMap.values());

          const cat = g.category ? g.category.trim() : 'Game Hot';
          if (cat) categorySet.add(cat);

          let iconUrl = sanitizeImageUrl(g.icon_url || g.iconUrl || g.cover_image_url);
          if (!iconUrl || iconUrl.includes('codemoi.net') || iconUrl.startsWith('/game-icons') || iconUrl.startsWith('game-icons')) {
            iconUrl = safeGameIconUrl(slug, '/package-placeholder.svg');
          }

          const relDate = g.release_date || g.gp_release_date || '2026-09-01';

          return {
            id: rawId,
            name: g.name || 'Tựa Game',
            slug: slug,
            publisher: g.publisher || 'Nhà phát hành chính thức',
            category: cat,
            rating: typeof g.rating === 'number' ? g.rating : 4.8,
            icon_url: iconUrl,
            banner_url: g.banner_url || g.bannerUrl || undefined,
            description:
              g.description ||
              `Tổng hợp trọn bộ giftcode và mã quà tặng độc quyền của game ${g.name}. Cập nhật mới nhất 2026 trên Pine Universal Mall.`,
            instructions:
              g.instructions ||
              'Bước 1: Mở game > Nhấn Avatar nhân vật\nBước 2: Chọn Cài đặt > Nhập Giftcode\nBước 3: Dán mã và nhấn Xác nhận.',
            platform: g.platform || 'Android, iOS, PC',
            so_giay_phep: g.so_giay_phep || (g as any).license_number || undefined,
            ngay_cap_phep: g.ngay_cap_phep || (g as any).license_date || undefined,
            license_number: (g as any).license_number || g.so_giay_phep || undefined,
            license_date: (g as any).license_date || g.ngay_cap_phep || undefined,
            trang_thai_gp: (g as any).trang_thai_gp || (g.so_giay_phep ? 'Đã cấp phép (ABEI)' : undefined),
            release_date: relDate,
            download_android: g.download_android || (g as any).google_play_url || undefined,
            download_ios: g.download_ios || (g as any).app_store_url || undefined,
            download_pc: g.download_pc || undefined,
            google_play_url: (g as any).google_play_url || g.download_android || undefined,
            app_store_url: (g as any).app_store_url || g.download_ios || undefined,
            android_package_name: (g as any).android_package_name || (
              (g.download_android || (g as any).google_play_url || '').match(/[?&]id=([a-zA-Z0-9._]+)/)?.[1] || undefined
            ),
            redeem_url: g.redeem_url || undefined,
            is_featured: Boolean(g.is_featured || g.isFeatured || g.status === 'HOT'),
            is_hot: Boolean(g.is_hot || g.isHot || g.status === 'HOT' || existingCodes.length > 5),
            is_new: Boolean(g.is_new || g.isNew || relDate.startsWith('2026-09')),
            is_active: true,
            codes_count: typeof g.codes_count === 'number' ? g.codes_count : existingCodes.filter((c: any) => !isCodeExpired(c)).length,
            active_codes_count: typeof g.active_codes_count === 'number' ? g.active_codes_count : (typeof g.codes_count === 'number' ? g.codes_count : existingCodes.filter((c: any) => !isCodeExpired(c)).length),
            free_codes_count: typeof g.free_codes_count === 'number' ? g.free_codes_count : (typeof g.codes_count === 'number' ? g.codes_count : existingCodes.filter((c: any) => !isCodeExpired(c)).length),
            total_codes_count: existingCodes.length || (typeof g.total_codes_count === 'number' ? g.total_codes_count : 0),
            expired_codes_count: existingCodes.filter((c: any) => isCodeExpired(c)).length,
            codes: existingCodes.length > 0 ? existingCodes : (Array.isArray(g.codes) ? g.codes : []),
          };
        });

      this.categories = normalizeAndDeduplicateCategories(Array.from(categorySet));


      this.isLoaded = true;
    } catch (err) {
      console.error('DataService processing error:', err);
      this.isLoaded = true;
    }
  }

  public async ensureFallbackCodesLoaded(): Promise<void> {
    if (this.codesFallbackLoaded) return;
    if (this.codesFallbackLoadingPromise) return this.codesFallbackLoadingPromise;

    this.codesFallbackLoadingPromise = (async () => {
      try {
        let rawCodes: RawCodeItem[] = [];
        if (typeof window !== 'undefined') {
          try {
            const res = await fetch('/data/crawled_codes_188.json');
            if (res.ok) {
              const data = await res.json();
              if (Array.isArray(data)) rawCodes = data as RawCodeItem[];
            }
          } catch {}
        }
        for (const c of rawCodes) {
          const slug = c.gameSlug || (c as any).gameId || (c as any).game_slug || (c as any).slug;
          const codeValue = c.codeValue || (c as any).code_value || (c as any).code || (c as any).gift_code;
          if (!slug || !codeValue) continue;

          const normalizedCode = codeValue.trim().toUpperCase();
          const isExp =
            isCodeExpired(c) ||
            c.status === 'EXPIRED' ||
            c.status === 'expired' ||
            normalizedCode === 'ATNGAY1' ||
            normalizedCode === 'ATNGAY2';

          const codeItem: GiftCode = {
            code: codeValue.trim(),
            rewards: c.rewards || c.description || 'Quà tân thủ & vật phẩm ingame',
            status: (isExp ? 'expired' : 'active') as 'expired' | 'active',
            expiry: c.expiresAt || (c as any).expires_at || (c as any).expiry || '',
            expiresAt: c.expiresAt || (c as any).expires_at || (c as any).expiry || '',
            expires_at: c.expiresAt || (c as any).expires_at || (c as any).expiry || '',
            added_at: c.createdAt || (c as any).created_at || new Date().toISOString(),
          };

          const normSlug = slug.toLowerCase();
          const list = this.codesMap.get(normSlug) || [];
          if (!list.some((existing) => existing.code.toUpperCase() === codeItem.code.toUpperCase())) {
            list.push(codeItem);
            this.codesMap.set(normSlug, list);
            if (slug !== normSlug) {
              this.codesMap.set(slug, list);
            }
          }

          if (slug === 'pirate-legends' || slug === 'huyen-thoai-hai-tac' || normSlug === 'pirate-legends' || normSlug === 'huyen-thoai-hai-tac') {
            const altSlug = normSlug === 'pirate-legends' ? 'huyen-thoai-hai-tac' : 'pirate-legends';
            const altList = this.codesMap.get(altSlug) || [];
            if (!altList.some((x) => x.code.toUpperCase() === codeItem.code.toUpperCase())) {
              altList.push(codeItem);
              this.codesMap.set(altSlug, altList);
            }
          }
        }

        // Đồng bộ hóa tức thì toàn bộ mảng this.games với mã code vừa nạp
        for (const game of this.games) {
          const gameCodes = this.getCodesForGame(game);
          if (gameCodes && gameCodes.length > 0) {
            game.codes = gameCodes;
            game.codes_count = Math.max(gameCodes.length, Number(game.codes_count) || 0);
          }
        }

        this.codesFallbackLoaded = true;
      } catch (err) {
        console.warn('[dataService] Fallback codes load error:', err);
      } finally {
        this.codesFallbackLoadingPromise = null;
      }
    })();

    return this.codesFallbackLoadingPromise;
  }

  async init(): Promise<void> {
    if (!this.isLoaded) {
      await this.processData();
    }
    try {
      if (typeof window !== 'undefined' && !sessionStorage.getItem('pine_ip_checked')) {
        sessionStorage.setItem('pine_ip_checked', '1');
        fetch('/api/stats')
          .then((res) => res.json())
          .then((data) => {
            if (data?.client_ip) {
              localStorage.setItem('pine_client_ip', data.client_ip);
            }
          })
          .catch(() => {});
      }
    } catch {}
  }

  getGames(): GameItem[] {
    if (!this.isLoaded) {
      this.processData();
    }
    return this.games || [];
  }

  async getCategories(): Promise<string[]> {
    await this.init();
    return normalizeAndDeduplicateCategories(this.categories);
  }

  async getStats(): Promise<StatsOverview> {
    await this.init();
    let totalCodes = 0;
    const publisherSet = new Set<string>();

    for (const g of this.games) {
      totalCodes += g.codes_count || 0;
      if (g.publisher) publisherSet.add(g.publisher);
    }

    return {
      totalGames: this.games.length,
      totalCodes,
      totalCategories: this.categories.length,
      totalPublishers: publisherSet.size,
    };
  }

  async queryGames(
    filter: FilterState,
    page: number = 1,
    pageSize: number = 24,
    bookmarks: string[] = []
  ): Promise<{ items: GameItem[]; total: number; totalPages: number; hasMore: boolean; categories?: string[] }> {
    // 1. Server-Side Pagination Endpoint (Cloudflare D1 & Edge Cache)
    try {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('limit', String(pageSize));
      if (filter.search && filter.search.trim()) params.set('search', filter.search.trim());
      if (filter.category && filter.category !== 'all' && filter.category !== 'Tất cả') params.set('category', filter.category);
      if (filter.tag && filter.tag !== 'all') params.set('tag', filter.tag);
      if (filter.sortBy) params.set('sortBy', filter.sortBy);
      if (filter.sortOrder) params.set('sortOrder', filter.sortOrder);
      if (filter.tag === 'bookmarked' && bookmarks.length > 0) {
        params.set('slugs', bookmarks.join(','));
      }

      const res = await fetch(`/api/games?${params.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && Array.isArray(json.games)) {
          if (Array.isArray(json.categories) && json.categories.length > 0) {
            this.categories = normalizeAndDeduplicateCategories(json.categories);
          }
          // Enrich and cache retrieved games into memory (P0/P1: High-speed, avoids slow getCodesForGame scan)
          const enrichedGames = json.games.map((g: any) => {
            if (!g || !g.slug) return g;
            const authoritativeCount = typeof g.codes_count === 'number'
              ? g.codes_count
              : (typeof g.active_codes_count === 'number' ? g.active_codes_count : (Array.isArray(g.codes) ? g.codes.length : 0));

            const enriched: GameItem = {
              ...g,
              codes: Array.isArray(g.codes) ? g.codes : [],
              codes_count: authoritativeCount,
              icon_url: sanitizeImageUrl(g.icon_url) || safeGameIconUrl(g.slug, '/package-placeholder.svg'),
              is_partial_preview: true,
            };
            const existingCache = this.cachedServerGames.get(g.slug.toLowerCase());
            if (!existingCache || !(existingCache as any).is_full_detail) {
              this.cachedServerGames.set(g.slug.toLowerCase(), enriched);
              if (g.id) this.cachedServerGames.set(String(g.id).toLowerCase(), enriched);
            }
            return enriched;
          });
          return {
            items: enrichedGames,
            total: typeof json.total === 'number' ? json.total : json.games.length,
            totalPages: typeof json.totalPages === 'number' ? json.totalPages : 1,
            hasMore: Boolean(json.hasMore),
            categories: json.categories,
          };
        }
      }
    } catch {
      // Graceful fallback to client-side in-memory dataset if offline or local dev
    }

    // 2. Client-side fallback logic
    await this.init();
    await this.ensureFallbackCodesLoaded();

    let list = this.games;

    // 1. Smart Vietnamese Non-accent / Diacritic Search + Relevance Engine
    const searchScores = new Map<string, number>();
    if (filter.search.trim()) {
      const q = filter.search.trim();
      const scored = list
        .map((g) => {
          const scoreRes = calculateGameSearchScore(g, q);
          const isMatch = scoreRes.score > 0 || matchGameSearch(g, q);
          const score = isMatch ? (scoreRes.score > 0 ? scoreRes.score : 5000) : 0;
          if (score > 0) {
            searchScores.set(g.slug, score);
          }
          return { game: g, score };
        })
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score);

      if (scored.length > 0) {
        list = scored.map((item) => item.game);
      } else {
        list = [];
      }
    }

    // 2. Category Filter
    if (filter.category && filter.category !== 'all') {
      list = list.filter((g) => g.category?.toLowerCase() === filter.category.toLowerCase());
    }

    // 3. Tag Filter
    if (filter.tag === 'hot') {
      list = list.filter((g) => g.is_hot);
    } else if (filter.tag === 'new') {
      list = list.filter((g) => g.is_new);
    } else if (filter.tag === 'has_codes') {
      list = list.filter((g) => (g.codes_count || 0) > 0);
    } else if (filter.tag === 'bookmarked') {
      const bookmarkedSet = new Set(bookmarks);
      list = list.filter((g) => bookmarkedSet.has(g.id) || bookmarkedSet.has(g.slug));
    }

    // 4. Sorting (When searching, ALWAYS prioritize high relevance rank first!)
    if (filter.search.trim() && searchScores.size > 0 && filter.sortBy !== 'name' && filter.sortBy !== 'rating') {
      list = [...list].sort((a, b) => {
        const sA = searchScores.get(a.slug) || 0;
        const sB = searchScores.get(b.slug) || 0;
        if (sB !== sA) return sB - sA;
        const codesA = a.codes_count || 0;
        const codesB = b.codes_count || 0;
        if (codesB !== codesA) return codesB - codesA;
        return a.name.localeCompare(b.name);
      });
    } else {
      list = [...list].sort((a, b) => {
        let valA: number | string = 0;
        let valB: number | string = 0;

        if (filter.sortBy === 'updated') {
          const dateA = a.codes?.[0]?.added_at || a.release_date || '1970-01-01';
          const dateB = b.codes?.[0]?.added_at || b.release_date || '1970-01-01';
          valA = dateA;
          valB = dateB;
        } else if (filter.sortBy === 'popular') {
        const scoreA =
          (a.is_hot ? 1000 : 0) +
          (a.is_featured ? 500 : 0) +
          (a.rating || 0) * 50 +
          (a.codes_count || 0) * 10;
        const scoreB =
          (b.is_hot ? 1000 : 0) +
          (b.is_featured ? 500 : 0) +
          (b.rating || 0) * 50 +
          (b.codes_count || 0) * 10;
        valA = scoreA;
        valB = scoreB;
      } else if (filter.sortBy === 'release_date') {
        valA = a.release_date || '1970-01-01';
        valB = b.release_date || '1970-01-01';
      } else if (filter.sortBy === 'license_date') {
        valA = a.ngay_cap_phep || '1970-01-01';
        valB = b.ngay_cap_phep || '1970-01-01';
      } else if (filter.sortBy === 'name') {
        valA = a.name.toLowerCase();
        valB = b.name.toLowerCase();
        return filter.sortOrder === 'asc'
          ? (valA as string).localeCompare(valB as string)
          : (valB as string).localeCompare(valA as string);
      } else if (filter.sortBy === 'codes_count') {
        valA = a.codes_count || 0;
        valB = b.codes_count || 0;
      } else if (filter.sortBy === 'rating') {
        valA = a.rating || 0;
        valB = b.rating || 0;
      }

      if (filter.sortOrder === 'desc') {
        return valA < valB ? 1 : valA > valB ? -1 : 0;
      }
      return valA > valB ? 1 : valA < valB ? -1 : 0;
    });
    }

    const total = list.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const startIdx = (safePage - 1) * pageSize;
    const paginatedItems = list.slice(startIdx, startIdx + pageSize).map((g) => {
      const localCodes = this.getCodesForGame(g);
      const fullCodes = (localCodes && localCodes.length > (g.codes?.length || 0))
        ? localCodes
        : (g.codes && g.codes.length > 0 ? g.codes : localCodes);
      const activeFullCodes = fullCodes.filter((c: any) => !isCodeExpired(c));
      return {
        ...g,
        codes: fullCodes,
        codes_count: typeof g.codes_count === 'number' ? g.codes_count : activeFullCodes.length,
        active_codes_count: typeof g.active_codes_count === 'number' ? g.active_codes_count : activeFullCodes.length,
        expired_codes_count: fullCodes.length - activeFullCodes.length,
        total_codes_count: fullCodes.length,
        icon_url: sanitizeImageUrl(g.icon_url) || safeGameIconUrl(g.slug, '/package-placeholder.svg'),
      };
    });

    return {
      items: paginatedItems,
      total,
      totalPages,
      hasMore: safePage < totalPages,
    };
  }

  /**
   * Fast autocomplete search that matches games and individual giftcodes
   */
  public searchAllGamesAndCodes(
    query: string,
    limit: number = 8
  ): {
    games: GameItem[];
    codes: Array<{ game: GameItem; code: GiftCode }>;
    totalMatches: number;
  } {
    const q = query.trim();
    if (!q) {
      return { games: [], codes: [], totalMatches: 0 };
    }

    const scoredGames: Array<{ game: GameItem; score: number }> = [];
    const matchedCodes: Array<{ game: GameItem; code: GiftCode; score: number }> = [];
    const seenCodeKeys = new Set<string>();

    // 1. Score all games by relevance (including candidates from upcoming pool)
    const candidateGames = [...this.games];
    const existingSlugs = new Set(this.games.map((g) => (g.slug || '').toLowerCase()));
    try {
      const upcoming = this.getUpcomingGamesSync();
      if (Array.isArray(upcoming)) {
        for (const ug of upcoming) {
          const uSlug = (ug.slug || '').toLowerCase();
          if (uSlug && !existingSlugs.has(uSlug)) {
            existingSlugs.add(uSlug);
            candidateGames.push({
              id: ug.slug,
              slug: ug.slug,
              name: ug.name,
              publisher: ug.publisher || 'Nhà Phát Hành',
              category: ug.category || 'Game Mới',
              rating: 5,
              icon_url: sanitizeImageUrl(ug.iconUrl || ug.icon_url) || safeGameIconUrl(ug.slug, '/package-placeholder.svg'),
              codes_count: (ug.expectedCodes || []).length,
              is_hot: Boolean((ug as any).is_hot),
              is_new: true,
              is_featured: false,
            } as GameItem);
          }
        }
      }
    } catch {}

    for (const game of candidateGames) {
      const scoreRes = calculateGameSearchScore(game, q);
      const score = scoreRes.score;
      if (score > 0) {
        scoredGames.push({ game, score });
      }

      // 2. Search giftcodes within game
      const codes = game.codes || this.getCodesForGame(game) || [];
      for (const code of codes) {
        const codeKey = `${game.id}_${code.code}`;
        if (!seenCodeKeys.has(codeKey)) {
          const codeVal = (code.code || '').trim().toLowerCase();
          const cleanQ = q.toLowerCase();
          let codeScore = 0;
          if (codeVal === cleanQ) {
            codeScore = 10000;
          } else if (codeVal.startsWith(cleanQ)) {
            codeScore = 8000;
          } else if (codeVal.includes(cleanQ)) {
            codeScore = 6000;
          } else if (smartVietnameseMatch([code.code, code.rewards], q)) {
            codeScore = 4000;
          } else if (scoreRes.score >= 6000) {
            codeScore = scoreRes.score - 2000;
          }

          if (codeScore > 0) {
            seenCodeKeys.add(codeKey);
            matchedCodes.push({ game, code, score: codeScore });
          }
        }
      }
    }

    // Sort games strictly by relevance score DESC, then codes_count DESC
    scoredGames.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const cntA = a.game.codes_count || 0;
      const cntB = b.game.codes_count || 0;
      if (cntB !== cntA) return cntB - cntA;
      return a.game.name.localeCompare(b.game.name);
    });

    const topGames = scoredGames.slice(0, limit).map((item) => item.game);

    // Sort codes by relevance score DESC
    matchedCodes.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aActive = a.code.status === 'active' || a.code.status === 'verified' ? 1 : 0;
      const bActive = b.code.status === 'active' || b.code.status === 'verified' ? 1 : 0;
      return bActive - aActive;
    });

    const topCodes = matchedCodes.slice(0, limit).map((item) => ({ game: item.game, code: item.code }));

    return {
      games: topGames,
      codes: topCodes,
      totalMatches: scoredGames.length + matchedCodes.length,
    };
  }

  /**
   * Record real-time giftcode copy event from user interactions
   */
  public recordCopyEvent(code: string, gameSlug: string = ''): void {
    if (typeof window === 'undefined' || !code) return;
    try {
      const today = new Date().toISOString().slice(0, 10);
      // 1. Update daily counter
      const currentStatsStr = localStorage.getItem('pine_daily_copy_stats');
      const stats = currentStatsStr ? JSON.parse(currentStatsStr) : {};
      stats[today] = (stats[today] || 0) + 1;
      localStorage.setItem('pine_daily_copy_stats', JSON.stringify(stats));

      // 2. Record detailed event log
      const currentEventsStr = localStorage.getItem('pine_client_copy_events');
      const events = currentEventsStr ? JSON.parse(currentEventsStr) : [];
      events.unshift({
        id: `copy_${Date.now()}`,
        code: code.trim(),
        gameSlug: gameSlug.trim(),
        timestamp: new Date().toISOString(),
      });
      if (events.length > 500) events.length = 500;
      localStorage.setItem('pine_client_copy_events', JSON.stringify(events));

      // 3. Broadcast sync across tabs
      if ('BroadcastChannel' in window) {
        try {
          const channel = new BroadcastChannel('pine_data_sync');
          channel.postMessage({ type: 'COPY_RECORDED', code, gameSlug, today });
        } catch {}
      }
    } catch {}
  }

  public getCodesForGame(game: GameItem | { slug?: string; id?: string; name?: string }): GiftCode[] {
    const slug = game.slug || game.id || '';
    const rawId = game.id || slug;
    const name = (game as any).name || '';
    const cleanSlug = (slug || '').toLowerCase();
    const cleanId = (rawId || '').toLowerCase();
    const cleanName = (name || '').toLowerCase();

    const possibleKeys = [
      slug,
      cleanSlug,
      rawId,
      cleanId,
      cleanSlug === 'where-winds-meet-mobile' ? '' : cleanSlug.replace(/-mobile$/i, ''),
      `${cleanSlug}-mobile`,
      cleanSlug.replace(/_/g, '-'),
      cleanName ? cleanName.replace(/[^a-z0-9]+/g, '-') : '',
      cleanName ? cleanName.replace(/[^a-z0-9]+/g, '_') : '',
      (cleanSlug === 'huyen-thoai-hai-tac' || cleanSlug === 'pirate-legends' || cleanId === 'huyen-thoai-hai-tac' || cleanId === 'pirate-legends') ? 'huyen-thoai-hai-tac' : '',
      (cleanSlug === 'huyen-thoai-hai-tac' || cleanSlug === 'pirate-legends' || cleanId === 'huyen-thoai-hai-tac' || cleanId === 'pirate-legends') ? 'pirate-legends' : '',
      (cleanSlug === 'yen-van-thap-luc-thanh' || cleanSlug === 'where-winds-meet-mobile' || cleanId === 'yen-van-thap-luc-thanh' || cleanId === 'where-winds-meet-mobile') ? 'yen-van-thap-luc-thanh' : '',
      (cleanSlug === 'yen-van-thap-luc-thanh' || cleanSlug === 'where-winds-meet-mobile' || cleanId === 'yen-van-thap-luc-thanh' || cleanId === 'where-winds-meet-mobile') ? 'where-winds-meet-mobile' : '',
      (cleanSlug === 'where-winds-meet' || cleanId === 'where-winds-meet') ? 'where-winds-meet' : '',
    ].filter(Boolean) as string[];

    const mergedMap = new Map<string, GiftCode>();
    for (const k of possibleKeys) {
      const list = this.codesMap.get(k);
      if (list) {
        list.forEach((c) => {
          const cd = String(c.code || '').trim();
          if (!cd || /^(?:IN-.*-\d+X\d+|REDEMPTION(?:-SCREEN)?-\d+X\d+)$/i.test(cd)) return;
          const upper = cd.toUpperCase();
          if (!mergedMap.has(upper)) {
            let rew = c.rewards || (c as any).description || '';
            if (!rew || /^(?:quà (?:tặng )?tân thủ(?: & vật phẩm ingame)?|phần thưởng từ nhà phát hành|thưởng của nph|🎁 phần thưởng từ nhà phát hành|quà mừng game ra mắt)$/i.test(rew.trim())) {
              rew = 'Chưa rõ phần thưởng';
            }
            mergedMap.set(upper, { ...c, code: cd, rewards: rew, description: rew });
          }
        });
      }
    }
    const result = Array.from(mergedMap.values());
    result.sort((a, b) => {
      const aActive = !isCodeExpired(a) ? 1 : 0;
      const bActive = !isCodeExpired(b) ? 1 : 0;
      if (aActive !== bActive) return bActive - aActive;

      const timeA = a.added_at ? new Date(a.added_at).getTime() : 0;
      const timeB = b.added_at ? new Date(b.added_at).getTime() : 0;
      return timeB - timeA;
    });
    return result;
  }

  public getCachedServerGame(slug: string): GameItem | null {
    if (!slug) return null;
    const norm = slug.toLowerCase().trim();
    return this.cachedServerGames.get(norm) || this.cachedServerGames.get(norm.replace(/-mobile$/i, '')) || null;
  }

  async getGameBySlug(slug: string, forceFresh: boolean = false): Promise<GameItem | null> {
    if (!slug) return null;
    let normSlug = slug.toLowerCase().trim();
    if (normSlug === 'doors') normSlug = 'doors-roblox';
    if (normSlug === 'where-winds-meet-mobile' || normSlug === 'yen-van-thap-luc-thanh') {
      normSlug = 'where-winds-meet';
    }
    const cleanWithoutMobile = normSlug.replace(/-mobile$/i, '');

    // 1. Check if cached game has full details and was recently fetched from server
    const memCached = this.cachedServerGames.get(normSlug) || this.cachedServerGames.get(cleanWithoutMobile);
    const lastFetch = this.cachedGameFetchTime.get(normSlug) || this.cachedGameFetchTime.get(cleanWithoutMobile) || 0;
    const isRecentlyFetched = Date.now() - lastFetch < 30000; // 30 seconds fresh cache

    if (!forceFresh && memCached && (memCached as any).is_full_detail && !memCached.is_partial_preview && isRecentlyFetched) {
      return memCached;
    }

    // 2. Fetch full game details with complete giftcode pool from Serverless D1 API
    try {
      const fetchUrl = `/api/games?slug=${encodeURIComponent(slug)}&_t=${Date.now()}${forceFresh ? '&fresh=1' : ''}`;
      const res = await fetch(fetchUrl, { cache: 'no-store' });
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && json.game) {
          const game = json.game;
          const serverCodes = Array.isArray(game.codes) ? game.codes : [];
          const localCodes = this.getCodesForGame(game);

          // Merge server authoritative codes with local backup codes
          const mergedCodesMap = new Map<string, GiftCode>();
          serverCodes.forEach((c: any) => {
            const codeVal = String(c.code || c.codeValue || '').trim().toUpperCase();
            if (codeVal && !mergedCodesMap.has(codeVal)) {
              mergedCodesMap.set(codeVal, c);
            }
          });
          localCodes.forEach((c: any) => {
            const codeVal = String(c.code || c.codeValue || '').trim().toUpperCase();
            if (codeVal && !mergedCodesMap.has(codeVal)) {
              mergedCodesMap.set(codeVal, c);
            }
          });

          const fullCodes = Array.from(mergedCodesMap.values());
          fullCodes.sort((a, b) => {
            const aExp = isCodeExpired(a) ? 1 : 0;
            const bExp = isCodeExpired(b) ? 1 : 0;
            if (aExp !== bExp) return aExp - bExp;
            const timeA = a.added_at ? new Date(a.added_at).getTime() : 0;
            const timeB = b.added_at ? new Date(b.added_at).getTime() : 0;
            return timeB - timeA;
          });

          const activeFullCodes = fullCodes.filter((c: any) => !isCodeExpired(c));
          const finalActiveCount = typeof game.active_codes_count === 'number' ? game.active_codes_count : activeFullCodes.length;
          const finalGame: GameItem = {
            ...game,
            codes: fullCodes,
            codes_count: typeof game.codes_count === 'number' ? game.codes_count : activeFullCodes.length,
            active_codes_count: finalActiveCount,
            free_codes_count: typeof game.free_codes_count === 'number' ? game.free_codes_count : finalActiveCount,
            expired_codes_count: fullCodes.length - activeFullCodes.length,
            total_codes_count: fullCodes.length,
            icon_url: sanitizeImageUrl(game.icon_url) || safeGameIconUrl(game.slug, '/package-placeholder.svg'),
            is_full_detail: true,
            is_partial_preview: false,
          };
          this.cachedServerGames.set(game.slug.toLowerCase(), finalGame);
          if (game.id) this.cachedServerGames.set(String(game.id).toLowerCase(), finalGame);
          this.cachedGameFetchTime.set(game.slug.toLowerCase(), Date.now());
          if (game.id) this.cachedGameFetchTime.set(String(game.id).toLowerCase(), Date.now());

          // Synchronize back to this.games array
          const inMemory = this.games.find(
            (g) => (g.slug && g.slug.toLowerCase() === normSlug) || (g.id && g.id.toLowerCase() === normSlug)
          );
          if (inMemory) {
            inMemory.codes = fullCodes.slice(0, 3);
            inMemory.codes_count = finalGame.codes_count;
            inMemory.active_codes_count = finalGame.active_codes_count;
            inMemory.total_codes_count = finalGame.total_codes_count;
          }

          return finalGame;
        }
      }
    } catch {
      // Fallback to local
    }

    // 3. Fallback to local memory / bundled dataset with tiered priority lookup
    await this.init();
    await this.ensureFallbackCodesLoaded();

    // Tier 1: Exact Match on slug or id
    let game = this.games.find(
      (g) => (g.slug && g.slug.toLowerCase() === normSlug) || (g.id && g.id.toLowerCase() === normSlug)
    );

    // Tier 2: Exact Match on generated nameSlug
    if (!game) {
      game = this.games.find(
        (g) => g.name && g.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') === normSlug
      );
    }

    // Tier 3: Known Specific Aliases
    if (!game) {
      if (normSlug === 'huyen-thoai-hai-tac' || normSlug === 'pirate-legends') {
        game = this.games.find(
          (g) =>
            g.slug === 'huyen-thoai-hai-tac' ||
            g.slug === 'pirate-legends' ||
            g.id === 'huyen-thoai-hai-tac' ||
            g.id === 'pirate-legends'
        );
      }
    }

    // Tier 4: Match without -mobile suffix (Only if no exact match found above)
    if (!game) {
      game = this.games.find(
        (g) =>
          (g.slug && g.slug.toLowerCase().replace(/-mobile$/i, '').trim() === cleanWithoutMobile) ||
          (g.id && g.id.toLowerCase().replace(/-mobile$/i, '').trim() === cleanWithoutMobile)
      );
    }
    if (!game) return null;

    const codes = this.getCodesForGame(game);
    const finalCodes = codes.length > 0 ? codes : (game.codes || []);
    const usableFinalCodes = finalCodes.filter((c: any) => !isCodeExpired(c));
    const localActiveCount = typeof game.active_codes_count === 'number' ? game.active_codes_count : usableFinalCodes.length;
    const localResult: GameItem = {
      ...game,
      codes: finalCodes,
      codes_count: typeof game.codes_count === 'number' ? game.codes_count : usableFinalCodes.length,
      active_codes_count: localActiveCount,
      free_codes_count: typeof game.free_codes_count === 'number' ? game.free_codes_count : localActiveCount,
      expired_codes_count: finalCodes.length - usableFinalCodes.length,
      total_codes_count: finalCodes.length,
      icon_url: sanitizeImageUrl(game.icon_url) || safeGameIconUrl(game.slug, '/package-placeholder.svg'),
      is_full_detail: true,
      is_partial_preview: false,
    };
    this.cachedServerGames.set(normSlug, localResult);
    this.cachedGameFetchTime.set(normSlug, Date.now());
    return localResult;
  }

  /**
   * Fetches full game records for all bookmarked game slugs from server
   */
  async getBookmarkedGames(bookmarks: string[]): Promise<GameItem[]> {
    if (!bookmarks || bookmarks.length === 0) return [];
    try {
      const res = await fetch(`/api/games?slugs=${encodeURIComponent(bookmarks.join(','))}`);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && Array.isArray(json.games)) {
          return json.games;
        }
      }
    } catch {}

    await this.init();
    const bSet = new Set(bookmarks.map((s) => s.toLowerCase()));
    return this.games.filter((g) => bSet.has(g.id.toLowerCase()) || bSet.has(g.slug.toLowerCase()));
  }

  /**
   * Fast server-side autocomplete search that queries all 450+ games and codes
   */
  async searchAllGamesAndCodesServer(
    query: string,
    limit: number = 8
  ): Promise<{
    games: GameItem[];
    codes: Array<{ game: GameItem; code: GiftCode }>;
    totalMatches: number;
  }> {
    const q = query.trim();
    if (!q) return { games: [], codes: [], totalMatches: 0 };

    try {
      // 1. Thử gọi API Search D1 Unified mới
      const searchRes = await fetch(`/api/search?q=${encodeURIComponent(q)}&type=all&limit=${limit}`);
      if (searchRes.ok) {
        const searchJson = await searchRes.json();
        if (searchJson && searchJson.success && searchJson.results) {
          const rawGames = searchJson.results.games || [];
          if (rawGames.length > 0) {
            const mappedGames: GameItem[] = rawGames.map((g: any) => ({
              id: g.id,
              name: g.title,
              slug: g.slug || g.gameSlug || g.id,
              icon_url: g.coverUrl || '',
              codes_count: 0,
              is_hot: false,
              categories: [],
            }));
            return {
              games: mappedGames,
              codes: [],
              totalMatches: searchJson.pagination?.totalGames || mappedGames.length,
            };
          }
        }
      }

      // 2. Fallback sang autocomplete games truyền thống
      const res = await fetch(`/api/games?autocomplete=1&search=${encodeURIComponent(q)}&limit=${limit}`);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success) {
          return {
            games: json.games || [],
            codes: json.codes || [],
            totalMatches: json.totalMatches || 0,
          };
        }
      }
    } catch {}

    return this.searchAllGamesAndCodes(query, limit);
  }

  /**
   * Tìm kiếm Server D1 đa tầng (Game & Sản phẩm Store Products)
   */
  async searchUnifiedServer(params: {
    q: string;
    type?: 'all' | 'products' | 'games';
    category?: string;
    sort?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    success: boolean;
    results: { products: any[]; games: any[] };
    pagination: any;
  }> {
    const { q, type = 'all', category, sort = 'popular', page = 1, limit = 20 } = params;
    try {
      const qs = new URLSearchParams({
        q,
        type,
        sort,
        page: String(page),
        limit: String(limit),
      });
      if (category) qs.set('category', category);

      const res = await fetch(`/api/search?${qs.toString()}`);
      if (res.ok) {
        const json = await res.json();
        if (json && json.success) {
          return json;
        }
      }
    } catch (e) {
      console.warn('[dataService] searchUnifiedServer error:', e);
    }
    return {
      success: false,
      results: { products: [], games: [] },
      pagination: { page: 1, limit, totalProducts: 0, totalGames: 0, totalPages: 0 },
    };
  }

  // --- UPCOMING GAMES SYSTEM ---
  /**
   * Retrieves upcoming games from Serverless API / LocalStorage / Fallback
   * Only returns approved games (excludes pending moderation queue) and sorts by admin display order.
   * Games released > 24 hours ago are automatically rolled over into the catalog below.
   */
  async getUpcomingGames(): Promise<UpcomingGame[]> {
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();

    const sortAndFilter = (list: any[]): UpcomingGame[] => {
      // 1. Tự động chuyển các game đã mở server > 24h xuống catalog bên dưới
      list.forEach((g) => {
        if (!g || !g.slug || !g.releaseDate) return;
        const target = new Date(g.releaseDate).getTime();
        if (!isNaN(target) && target <= now && (now - target) > ONE_DAY_MS) {
          const slugLower = g.slug.toLowerCase();
          const exists = this.games.some((gm) => (gm.slug || '').toLowerCase() === slugLower || (gm.id || '').toLowerCase() === slugLower);
          if (!exists) {
            const mappedCodes = this.getCodesForGame({ slug: g.slug, name: g.name });
            const expected = (g.expectedCodes || []).map((c: any) => ({
              code: typeof c === 'string' ? c.toUpperCase() : (c?.code || '').toUpperCase(),
              rewards: (typeof c === 'object' && c?.rewards) || 'Thưởng của NPH',
              status: 'active' as const,
              expiry: (typeof c === 'object' && (c?.expiresAt || c?.expires_at || c?.expiry)) || '',
            })).filter((c: any) => Boolean(c.code));
            const finalCodes = mappedCodes.length > 0 ? mappedCodes : expected;
            if (finalCodes.length > 0) {
              this.games.unshift({
                id: g.slug,
                slug: g.slug,
                name: g.name,
                publisher: g.publisher || '',
                category: g.category || '',
                platform: g.platform || '',
                icon_url: getUpcomingGameIconUrl(g),
                banner_url: g.bannerUrl,
                description: g.description,
                is_new: true,
                is_hot: true,
                release_date: g.releaseDate?.split('T')[0] || new Date().toISOString().split('T')[0],
                codes_count: finalCodes.filter((c: any) => !isCodeExpired(c)).length,
                codes: finalCodes,
              });
            }
          }
        }
      });

      // 2. Chỉ giữ lại trên banner các game đang đếm ngược hoặc ra mắt trong ngày (<= 24h)
      return list
        .filter((g) => {
          if (g.status === 'CANCELLED' || g.status === 'PENDING') return false;
          const isApproved = g.status === 'UPCOMING' || g.status === 'APPROVED';
          if (!isApproved) return false;
          if (!g.releaseDate) return true;
          const target = new Date(g.releaseDate).getTime();
          if (isNaN(target)) return true;
          const elapsed = now - target;
          return elapsed <= ONE_DAY_MS;
        })
        .sort((a, b) => {
          const timeA = a.releaseDate ? new Date(a.releaseDate).getTime() : NaN;
          const timeB = b.releaseDate ? new Date(b.releaseDate).getTime() : NaN;
          const hasDateA = !isNaN(timeA);
          const hasDateB = !isNaN(timeB);

          if (hasDateA && !hasDateB) return -1;
          if (!hasDateA && hasDateB) return 1;

          const orderA = calculateEffectiveOrder(a, now);
          const orderB = calculateEffectiveOrder(b, now);

          if (hasDateA && hasDateB) {
            if (timeA !== timeB) return timeA - timeB;
            return orderA - orderB;
          }

          if (orderA !== orderB) return orderA - orderB;
          return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
        });
    };

    // 1. Try fetching from Cloudflare Pages API
    try {
      const res = await fetch('/api/crawler/ingest-upcoming-games?status=UPCOMING');
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && Array.isArray(json.games) && json.games.length > 0) {
          const processed = sortAndFilter(json.games);
          try {
            localStorage.setItem('pine_cached_upcoming_games_v1', JSON.stringify(processed));
          } catch {}
          return processed;
        }
      }
    } catch {}

    // 2. Try reading from cached or admin storage in LocalStorage
    try {
      const cached = localStorage.getItem('pine_cached_upcoming_games_v1') || localStorage.getItem('pine_admin_upcoming_games_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return sortAndFilter(parsed);
        }
      }
    } catch {}

    // 3. Fallback to DEFAULT_UPCOMING_GAMES
    return sortAndFilter(DEFAULT_UPCOMING_GAMES);
  }

  /**
   * Get cached upcoming games synchronously for 0ms initial render
   */
  getUpcomingGamesSync(): UpcomingGame[] {
    const ONE_DAY_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();

    const sortAndFilter = (list: any[]): UpcomingGame[] => {
      return list
        .filter((g) => {
          if (g.status === 'CANCELLED' || g.status === 'PENDING') return false;
          const isApproved = g.status === 'UPCOMING' || g.status === 'APPROVED';
          if (!isApproved) return false;
          if (!g.releaseDate) return true;
          const target = new Date(g.releaseDate).getTime();
          if (isNaN(target)) return true;
          const elapsed = now - target;
          return elapsed <= ONE_DAY_MS;
        })
        .sort((a, b) => {
          const timeA = a.releaseDate ? new Date(a.releaseDate).getTime() : NaN;
          const timeB = b.releaseDate ? new Date(b.releaseDate).getTime() : NaN;
          const hasDateA = !isNaN(timeA);
          const hasDateB = !isNaN(timeB);

          if (hasDateA && !hasDateB) return -1;
          if (!hasDateA && hasDateB) return 1;

          const orderA = calculateEffectiveOrder(a, now);
          const orderB = calculateEffectiveOrder(b, now);

          if (hasDateA && hasDateB) {
            if (timeA !== timeB) return timeA - timeB;
            return orderA - orderB;
          }

          if (orderA !== orderB) return orderA - orderB;
          return String(a.name || '').localeCompare(String(b.name || ''), 'vi');
        });
    };

    try {
      const cached = localStorage.getItem('pine_cached_upcoming_games_v1') || localStorage.getItem('pine_admin_upcoming_games_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return sortAndFilter(parsed);
        }
      }
    } catch {}
    return sortAndFilter(DEFAULT_UPCOMING_GAMES);
  }

  /**
   * Lấy toàn bộ danh sách game sắp ra mắt nguyên bản (kể cả PENDING, APPROVED, RELEASED - 90 bản ghi)
   */
  async getAllUpcomingGamesRaw(): Promise<UpcomingGame[]> {
    try {
      const res = await fetch('/api/crawler/ingest-upcoming-games?status=ALL');
      if (res.ok) {
        const json = await res.json();
        if (json && json.success && Array.isArray(json.games) && json.games.length > 0) {
          try {
            localStorage.setItem('pine_admin_upcoming_games_v1', JSON.stringify(json.games));
          } catch {}
          return json.games;
        }
      }
    } catch {}

    try {
      const cached = localStorage.getItem('pine_admin_upcoming_games_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}

    return DEFAULT_UPCOMING_GAMES;
  }

  getAllUpcomingGamesRawSync(): UpcomingGame[] {
    try {
      const cached = localStorage.getItem('pine_admin_upcoming_games_v1');
      if (cached) {
        const parsed = JSON.parse(cached);
        if (Array.isArray(parsed) && parsed.length > 0) {
          return parsed;
        }
      }
    } catch {}
    return DEFAULT_UPCOMING_GAMES;
  }

  // --- GIVEAWAYS SYSTEM ---
  getGiveaways(): GiveawayCampaign[] {
    let list: GiveawayCampaign[] = [];
    let deletedGwSet = new Set<string>();
    try {
      const delRaw = localStorage.getItem('pine_deleted_giveaways');
      if (delRaw) {
        const parsed = JSON.parse(delRaw);
        if (Array.isArray(parsed)) deletedGwSet = new Set(parsed);
      }
    } catch {}

    try {
      // Priority: Admin-managed giveaways from KV sync
      const adminGw = localStorage.getItem('pine_admin_giveaways_v4');
      if (adminGw !== null) {
        const parsed = JSON.parse(adminGw);
        if (Array.isArray(parsed)) {
          list = parsed.filter(
            (g) =>
              g &&
              g.id &&
              !deletedGwSet.has(g.id) &&
              !(g.title === '15' && g.game_name && g.game_name.includes('Thiếu Hiệp')) &&
              g.id !== 'gw_alienware_vaultbreakers' &&
              g.id !== 'gw_garena_delta_force' &&
              !(g.game_name && g.game_name.toLowerCase().includes('delta force'))
          );
        }
      }
    } catch {}

    if (list.length === 0 && DEFAULT_GIVEAWAYS.length > 0) {
      list = DEFAULT_GIVEAWAYS.filter(
        (g) =>
          g &&
          g.id &&
          !deletedGwSet.has(g.id) &&
          g.id !== 'gw_alienware_vaultbreakers' &&
          g.id !== 'gw_garena_delta_force' &&
          !(g.game_name && g.game_name.toLowerCase().includes('delta force'))
      );
    }

    // Return giveaways with formatted attributes and prioritized in-stock first
    return list.map((gw) => {
      const active = !(
        gw.is_active === false ||
        gw.is_active === 0 ||
        gw.is_active === '0' ||
        (gw as any).isActive === false ||
        (gw as any).isActive === 0 ||
        gw.status === 'PAUSED' ||
        gw.status === 'CLOSED' ||
        gw.status === 'ENDED'
      );
      const poolCount = Array.isArray(gw.codes_pool) && gw.codes_pool.length > 0
        ? gw.codes_pool.length
        : (typeof gw.remaining_codes === 'number' ? Math.max(0, gw.remaining_codes) : 0);
      const claimed = Number(gw.claimed_codes) || 0;
      const accurateTotal = typeof gw.total_codes === 'number' && gw.total_codes >= (poolCount + claimed)
        ? gw.total_codes
        : (poolCount + claimed);

      // Admin configured title is the Single Source of Truth
      const normalizedTitle = gw.title && gw.title.trim() !== '' && gw.title !== '1 code ngẫu nhiên bất kỳ' && gw.title !== '1 code riêng ngẫu nhiên'
        ? gw.title.trim()
        : (gw.game_name ? `Code riêng ${gw.game_name.trim()}` : 'Code riêng');

      const normalizedRewards = (
        gw.rewards === 'code riêng ngẫu nhiên' ||
        gw.rewards === 'Code ngẫu nhiên từ NPH' ||
        gw.rewards === 'Code ngẫu nhiên bất kỳ' ||
        gw.rewards === '1 code ngẫu nhiên' ||
        !gw.rewards
      ) ? 'Code ngẫu nhiên' : gw.rewards;

      return {
        ...gw,
        title: normalizedTitle,
        rewards: normalizedRewards,
        is_active: active,
        status: (gw.status === 'ENDED' || String(gw.status).toUpperCase() === 'ENDED') ? 'ENDED' : (active ? 'ACTIVE' : 'PAUSED'),
        min_account_age_days: Number(gw.min_account_age_days ?? (gw as any).minAccountAgeDays ?? 0),
        max_per_user: Number(gw.max_per_user ?? (gw as any).maxPerUser ?? 1),
        max_per_ip: Number(gw.max_per_ip ?? (gw as any).maxPerIp ?? 1),
        cooldown_hours: Number(gw.cooldown_hours ?? (gw as any).cooldownHours ?? 0),
        cooldown_minutes: Number(gw.cooldown_minutes ?? (gw.cooldown_hours ? gw.cooldown_hours * 60 : ((gw as any).cooldownHours ? (gw as any).cooldownHours * 60 : 0))),
        global_cooldown_seconds: Number(gw.global_cooldown_seconds ?? (gw as any).globalCooldownSeconds ?? 0),
        total_codes: accurateTotal,
        remaining_codes: active ? poolCount : 0,
      };
    }).sort((a, b) => {
      const inStockA = (a.is_active !== false && (a.remaining_codes || 0) > 0) ? 1 : 0;
      const inStockB = (b.is_active !== false && (b.remaining_codes || 0) > 0) ? 1 : 0;
      if (inStockA !== inStockB) return inStockB - inStockA;
      if (inStockA > 0 && a.remaining_codes !== b.remaining_codes) {
        return (b.remaining_codes || 0) - (a.remaining_codes || 0);
      }
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }

  getClientIp(): string {
    try {
      const user = this.getCurrentUser();
      if (user?.registered_ip) return user.registered_ip;
      const cached = localStorage.getItem('pine_client_ip') || sessionStorage.getItem('pine_client_ip');
      if (cached) return cached;
      const membersRaw = localStorage.getItem('pine_admin_members_v4');
      if (membersRaw && user) {
        const members = JSON.parse(membersRaw);
        const m = members.find((x: any) => x.id === user.id || (user.email && x.email === user.email));
        if (m?.registeredIp) return m.registeredIp;
      }
    } catch {}
    return '118.69.182.44';
  }

  async claimGiveaway(campaignId: string): Promise<{ success: boolean; code?: string; message?: string }> {
    const giveaways = this.getGiveaways();
    const campaign = giveaways.find((c) => c.id === campaignId);
    if (!campaign) return { success: false, message: 'Chiến dịch không tồn tại.' };

    if (campaign.is_active === false || campaign.status === 'ENDED' || campaign.status === 'PAUSED' || campaign.status === 'CLOSED') {
      return { success: false, message: 'Đợt phát code này hiện đã tạm hết mã hoặc đang tạm đóng. Vui lòng quay lại vào đợt sau!' };
    }

    const user = this.getCurrentUser();
    if (!user) {
      return { success: false, message: 'Vui lòng đăng nhập tài khoản để giật mã quà tặng.' };
    }

    const nowMs = Date.now();

    // 1. Check Start Time / End Time (Calibrated to Vietnam Time UTC+7)
    if (campaign.start_time) {
      const stStr = String(campaign.start_time).trim();
      const startMs = stStr.length === 10 ? new Date(`${stStr}T00:00:00+07:00`).getTime() : new Date(stStr).getTime();
      if (!isNaN(startMs) && nowMs < startMs) {
        return {
          success: false,
          message: `Sự kiện chưa bắt đầu. Thời gian mở: ${new Date(startMs).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
        };
      }
    }
    if (campaign.end_time) {
      const etStr = String(campaign.end_time).trim();
      const endMs = etStr.length === 10 ? new Date(`${etStr}T23:59:59+07:00`).getTime() : new Date(etStr).getTime();
      if (!isNaN(endMs) && nowMs > endMs) {
        return {
          success: false,
          message: `Sự kiện đã kết thúc vào ${new Date(endMs).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}`,
        };
      }
    }

    // 2. Pre-check Minimum Account Age
    const minAgeDays = Number(campaign.min_account_age_days) || 0;
    if (minAgeDays > 0) {
      const userCreatedAt = user.created_at || (user as any).createdAt;
      if (userCreatedAt) {
        const userCreatedMs = new Date(userCreatedAt).getTime();
        if (!isNaN(userCreatedMs)) {
          const ageDays = Math.floor((nowMs - userCreatedMs) / (1000 * 60 * 60 * 24));
          if (ageDays < minAgeDays) {
            return {
              success: false,
              message: `Tài khoản của bạn mới được tạo ${Math.max(0, ageDays)} ngày. Yêu cầu tham gia sự kiện này tối thiểu là ${minAgeDays} ngày tuổi.`,
            };
          }
        }
      }
    }

    const userRole = String((user as any).role || '').toUpperCase();
    const isAdmin =
      userRole === 'ADMIN' ||
      userRole === 'SUPER_ADMIN' ||
      user.username === 'admin' ||
      user.username === 'admin290200' ||
      user.id === 'usr_admin';

    const rawMaxPerUser = Number(campaign.max_per_user);
    const isUnlimitedUser = rawMaxPerUser === 0 || rawMaxPerUser >= 999999 || isAdmin;
    const effectiveMaxPerUser = isUnlimitedUser ? 999999 : (rawMaxPerUser > 0 ? rawMaxPerUser : 1);

    // 3. Pre-check Max Claims Per User (bypassed for Admin & Unlimited)
    const claimedList = this.getClaimedCodes();
    const myClaims = claimedList.filter((c) => c.campaign_id === campaignId);
    if (!isAdmin && !isUnlimitedUser && myClaims.length >= effectiveMaxPerUser) {
      return {
        success: false,
        code: myClaims[0]?.code_value,
        alreadyClaimed: true,
        message: `Bạn đã nhận đủ giới hạn tối đa (${myClaims.length}/${effectiveMaxPerUser} mã) cho sự kiện này.`,
      };
    }

    // 4. Pre-check Cooldown Minutes (bypassed for Admin)
    const cooldownMinutes = isAdmin ? 0 : (
      campaign.cooldown_minutes !== undefined && campaign.cooldown_minutes !== null
        ? Number(campaign.cooldown_minutes)
        : (Number(campaign.cooldown_hours) || 0) * 60
    );
    if (!isAdmin && cooldownMinutes > 0 && myClaims.length > 0) {
      const latestClaim = myClaims[0];
      if (latestClaim && latestClaim.claimed_at) {
        const lastClaimMs = new Date(latestClaim.claimed_at).getTime();
        const cooldownMs = cooldownMinutes * 60 * 1000;
        const remainingCooldownMs = (lastClaimMs + cooldownMs) - nowMs;
        if (remainingCooldownMs > 0) {
          const remHours = Math.floor(remainingCooldownMs / (1000 * 60 * 60));
          const remMins = Math.ceil((remainingCooldownMs % (1000 * 60 * 60)) / (1000 * 60));
          const waitStr = remHours > 0 ? `${remHours} giờ ${remMins} phút` : `${remMins} phút`;
          const cdDisplayStr = cooldownMinutes >= 60 && cooldownMinutes % 60 === 0
            ? `${cooldownMinutes / 60}h`
            : `${cooldownMinutes} phút`;
          return {
            success: false,
            message: `Bạn đang trong thời gian hồi chiêu (${cdDisplayStr}). Vui lòng quay lại sau ${waitStr} để giật mã tiếp theo.`,
          };
        }
      }
    }

    // 4.1 Pre-check Global Release Interval / Global Queue Cooldown (Toàn web chờ giữa 2 lần giật)
    const globalCooldownSeconds = isAdmin ? 0 : Math.max(0, Number(campaign.global_cooldown_seconds || 0));
    if (globalCooldownSeconds > 0 && campaign.last_global_claim_at) {
      const lastGlobalMs = new Date(campaign.last_global_claim_at).getTime();
      if (!isNaN(lastGlobalMs)) {
        const cooldownMs = globalCooldownSeconds * 1000;
        const remainingGlobalMs = (lastGlobalMs + cooldownMs) - nowMs;
        if (remainingGlobalMs > 0) {
          const remTotalSec = Math.ceil(remainingGlobalMs / 1000);
          const remMin = Math.floor(remTotalSec / 60);
          const remSec = remTotalSec % 60;
          const waitStr = remMin > 0 ? `${remMin} phút ${remSec > 0 ? `${remSec} giây` : ''}`.trim() : `${remSec} giây`;

          const lastClaimer = String(campaign.last_claimer_name || '').trim() || 'đồng đạo trước';
          let cdMsg = String(campaign.custom_cooldown_msg || '').trim();
          if (!cdMsg) {
            cdMsg = 'Đợt phát trước đạo hữu {last_user} đã nhanh tay đi trước, đạo hữu vui lòng đợi {time_left} rồi thử sức lại.';
          }
          cdMsg = cdMsg
            .replace(/\{last_user\}|\{claimer\}|\{last_claimer\}|\{last_claimer_name\}|\{user\}/gi, lastClaimer)
            .replace(/\{time_left\}/gi, waitStr)
            .replace(/\{seconds\}|\{sec\}/gi, `${remTotalSec} giây`);

          return {
            success: false,
            errorCode: 'GLOBAL_COOLDOWN_ACTIVE',
            remainingSeconds: remTotalSec,
            message: cdMsg,
          };
        }
      }
    }

    const token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      user.session_token ||
      '';

    let lastErrorMessage = '';

    try {
      const endpoints = [
        '/api/giveaways/claim',
        '/api/giveaways/claim',
        'https://universal-mall-shop.pages.dev/api/giveaways/claim',
        'https://admin-universal-mall.pages.dev/api/giveaways/claim',
      ];

      let serverData: any = null;

      for (const endpoint of endpoints) {
        try {
          const res = await fetch(endpoint, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
              campaignId,
              memberId: user.id,
              sessionToken: token,
            }),
          });

          const json = await res.json().catch(() => null);
          if (json && typeof json === 'object') {
            serverData = json;
            if (serverData.message && !serverData.success) {
              lastErrorMessage = serverData.message;
            }
            break;
          } else if (res.status === 401) {
            lastErrorMessage = 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn. Vui lòng đăng nhập lại.';
            break;
          }
        } catch (fetchErr: any) {
          lastErrorMessage = fetchErr?.message || '';
        }
      }

      if (serverData) {
        const isRealCode = (cStr?: string) =>
          typeof cStr === 'string' &&
          cStr.trim().length > 0 &&
          !['OUT_OF_STOCK', 'CAMPAIGN_NOT_STARTED', 'CAMPAIGN_ENDED', 'ACCOUNT_TOO_NEW', 'COOLDOWN_ACTIVE', 'MISSING_CLIENT_IP', 'USER_LIMIT_REACHED'].includes(cStr.trim().toUpperCase());

        const returnedCode = isRealCode(serverData.code)
          ? serverData.code
          : (Array.isArray(serverData.claimedCodes) && serverData.claimedCodes.length > 0 && isRealCode(serverData.claimedCodes[0]?.code))
          ? serverData.claimedCodes[0].code
          : null;

        if (returnedCode) {
          const nowClaimIso = serverData.last_global_claim_at || new Date().toISOString();
          // Cập nhật ngay lập tức kho thật giveaway trong local storage (-1 còn lại, +1 đã giật, cập nhật last_global_claim_at)
          const currentClaimerName = (user as any).displayName || user.username || (user.email ? user.email.split('@')[0] : 'Đạo hữu');
          const allGiveaways = this.getGiveaways();
          const updatedGiveaways = allGiveaways.map((g) =>
            g.id === campaignId
              ? {
                  ...g,
                  remaining_codes: Math.max(0, (typeof g.remaining_codes === 'number' ? g.remaining_codes : Number(g.total_codes || 0)) - 1),
                  claimed_codes: (Number(g.claimed_codes) || 0) + 1,
                  last_global_claim_at: nowClaimIso,
                  last_claimer_name: serverData.lastClaimerName || currentClaimerName,
                }
              : g
          );
          try {
            localStorage.setItem(this.GIVEAWAYS_KEY, JSON.stringify(updatedGiveaways));
            localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(updatedGiveaways));
          } catch {}

          const claimedList = this.getClaimedCodes();
          const cleanReturnedCode = String(returnedCode || '').trim().toUpperCase();
          const cleanCampaignId = String(campaignId || '').trim();
          if (!claimedList.some((c) => String(c.code_value || '').trim().toUpperCase() === cleanReturnedCode && String(c.campaign_id || '').trim() === cleanCampaignId)) {
            const newRecord: ClaimedCodeRecord = {
              id: `claim_${Date.now()}`,
              campaign_id: campaignId,
              game_name: campaign.game_name || serverData.campaign?.game_name || 'Sự Kiện',
              game_slug: campaign.game_slug || serverData.campaign?.game_slug || '',
              game_icon_url: campaign.game_icon_url || '',
              code_value: returnedCode,
              rewards: campaign.rewards || serverData.campaign?.rewards || 'Quà tặng sự kiện',
              claimed_at: nowClaimIso,
            };
            claimedList.unshift(newRecord);
            localStorage.setItem(this.CLAIMED_CODES_KEY, JSON.stringify(claimedList));
          }

          // Record real giveaway claim event in marketing service
          try {
            marketingService.recordRealGiveawayClaim(
              campaign.title,
              campaign.id,
              campaign.game_name,
              campaign.game_slug,
              user.displayName || user.username
            );
          } catch {}

          this.notifyListeners();

          return {
            success: true,
            code: returnedCode,
            isNewCode: !serverData.alreadyClaimed,
            alreadyClaimed: Boolean(serverData.alreadyClaimed),
            isAdminBypass: Boolean(serverData.isAdminBypass),
            userClaimsCount: serverData.userClaimsCount,
            last_global_claim_at: nowClaimIso,
            last_claimer_name: serverData.lastClaimerName || currentClaimerName,
            message: serverData.message || (serverData.alreadyClaimed ? `Mã của bạn: ${returnedCode}` : 'Chúc mừng! Bạn đã nhận giftcode sự kiện thành công.'),
          };
        } else {
          // If server reported global cooldown active, sync last_global_claim_at & last_claimer_name
          if (serverData.errorCode === 'GLOBAL_COOLDOWN_ACTIVE' && serverData.nextReleaseAt) {
            const allGiveaways = this.getGiveaways();
            const gw = allGiveaways.find((g) => g.id === campaignId);
            if (gw && gw.global_cooldown_seconds) {
              const estimatedClaimAt = new Date(new Date(serverData.nextReleaseAt).getTime() - gw.global_cooldown_seconds * 1000).toISOString();
              gw.last_global_claim_at = estimatedClaimAt;
              if (serverData.lastClaimerName) {
                gw.last_claimer_name = serverData.lastClaimerName;
              }
              try {
                localStorage.setItem(this.GIVEAWAYS_KEY, JSON.stringify(allGiveaways));
                localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(allGiveaways));
              } catch {}
              this.notifyListeners();
            }
          }

          return {
            success: false,
            code: undefined,
            errorCode: serverData.errorCode,
            remainingSeconds: serverData.remainingSeconds,
            alreadyClaimed: Boolean(serverData.alreadyClaimed),
            isAdminBypass: Boolean(serverData.isAdminBypass),
            message: serverData.message || 'Không thể nhận mã lúc này. Mã quà tặng có thể đã hết hoặc sự kiện đã tạm đóng.',
          };
        }
      }
    } catch (catchErr: any) {
      if (!lastErrorMessage) {
        lastErrorMessage = catchErr?.message || '';
      }
    }

    return {
      success: false,
      message: lastErrorMessage || 'Không thể kết nối đến máy chủ xử lý nhận quà. Vui lòng kiểm tra kết nối mạng và thử lại.',
    };
  }

  getUserProfile(): UserProfile {
    const existing = this.getCurrentUser();
    if (existing) return existing;

    const guestUser: UserProfile = {
      id: `usr_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      username: 'Game Thủ Miễn Phí',
      email: 'guest@universal-mall-shop.pages.dev',
      role: 'user',
      wallet_balance: 0,
    };
    this.saveCurrentUser(guestUser);
    return guestUser;
  }

  getClaimedCodes(): ClaimedCodeRecord[] {
    try {
      const data = localStorage.getItem(this.CLAIMED_CODES_KEY);
      const list: ClaimedCodeRecord[] = data ? JSON.parse(data) : [];
      const invalidErrorCodes = new Set(['OUT_OF_STOCK', 'CAMPAIGN_NOT_STARTED', 'CAMPAIGN_ENDED', 'ACCOUNT_TOO_NEW', 'COOLDOWN_ACTIVE', 'MISSING_CLIENT_IP']);
      
      const seenKeys = new Set<string>();
      const deduplicated: ClaimedCodeRecord[] = [];
      
      for (const c of list) {
        if (!c || !c.code_value) continue;
        const cleanCode = String(c.code_value).trim().toUpperCase();
        if (invalidErrorCodes.has(cleanCode)) continue;
        
        const campId = String(c.campaign_id || '').trim();
        const uniqueKey = `${campId}_${cleanCode}`;
        
        if (!seenKeys.has(uniqueKey)) {
          seenKeys.add(uniqueKey);
          deduplicated.push(c);
        }
      }

      if (deduplicated.length !== list.length) {
        localStorage.setItem(this.CLAIMED_CODES_KEY, JSON.stringify(deduplicated));
      }
      return deduplicated;
    } catch {
      return [];
    }
  }

  // --- MISSION REWARDS SYSTEM ---
  getMissionRewards(): any[] {
    try {
      const data = localStorage.getItem(this.MISSION_REWARDS_KEY);
      const list = data ? JSON.parse(data) : [];
      if (!Array.isArray(list)) return [];
      const seen = new Set<string>();
      return list.filter((item: any) => {
        if (!item) return false;
        const key = String(item.id || item.submission_id || item.code_content || item.reward_delivered || '').trim();
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    } catch {
      return [];
    }
  }

  saveMissionRewards(submissions: any[]): void {
    if (typeof window === 'undefined') return;
    try {
      const existing = this.getMissionRewards();
      const combinedMap = new Map<string, any>();
      (existing || []).forEach((item: any) => {
        const k = String(item.id || item.submission_id || item.code_content || item.reward_delivered || '').trim();
        if (k) combinedMap.set(k, item);
      });
      (submissions || []).forEach((item: any) => {
        const k = String(item.id || item.submission_id || item.code_content || item.reward_delivered || '').trim();
        if (k) combinedMap.set(k, { ...(combinedMap.get(k) || {}), ...item });
      });
      const finalList = Array.from(combinedMap.values());
      localStorage.setItem(this.MISSION_REWARDS_KEY, JSON.stringify(finalList));
      window.dispatchEvent(new CustomEvent('pine_mission_rewards_updated'));
    } catch {}
  }

  addMissionReward(submission: any): void {
    if (!submission) return;
    try {
      const list = this.getMissionRewards();
      const key = String(submission.id || submission.submission_id || submission.reward_delivered || '').trim();
      const exists = list.some((item: any) => {
        const k = String(item.id || item.submission_id || item.reward_delivered || '').trim();
        return k === key;
      });
      if (!exists) {
        list.unshift(submission);
        this.saveMissionRewards(list);
      }
    } catch {}
  }

  // --- STORE & PAID CODES SYSTEM ---
  /**
   * Tải lại tồn kho thật (stock_quantity) của sản phẩm từ máy chủ thời gian thực.
   * D1 là nguồn chân lý (SSOT), trả về đúng số hàng thực tế còn trong kho.
   */
  async refreshRealStock(productId: string): Promise<number | null> {
    if (!productId) return null;
    const cleanId = String(productId).trim();

    try {
      // 1. Nếu là Tiện ích (ut_...)
      if (cleanId.startsWith('ut_')) {
        const res = await fetch(`/api/sync?key=wcg_admin_utilities_v4&fresh=1&_t=${Date.now()}`);
        if (res.ok) {
          const json = await res.json();
          const list = json && (Array.isArray(json.data) ? json.data : (Array.isArray(json.utilities) ? json.utilities : null));
          if (list) {
            const found = list.find((u: any) => u && u.id === cleanId);
            if (found && typeof found.stock_quantity === 'number') {
              const liveStock = Math.max(0, Number(found.stock_quantity));
              return liveStock;
            }
          }
        }
      } else {
        // 2. Gói cửa hàng (sp_... hoặc gói nạp game)
        const res = await fetch(`/api/sync-lite?fresh=1&_t=${Date.now()}`);
        if (res.ok) {
          const json = await res.json();
          if (json && json.success && Array.isArray(json.storeProducts)) {
            try {
              let delList: string[] = [];
              if (json.deletedStoreProducts && Array.isArray(json.deletedStoreProducts)) {
                delList = json.deletedStoreProducts;
              } else {
                const delRaw = localStorage.getItem('pine_deleted_store_products');
                if (delRaw) delList = JSON.parse(delRaw);
              }
              const delSet = new Set(delList);
              delSet.add('sp_idle-cat-gunner_mw5yrnka');
              localStorage.setItem('pine_deleted_store_products', JSON.stringify(Array.from(delSet)));
              const filtered = json.storeProducts.filter((p: any) => p && p.id && !delSet.has(p.id));
              const currentSp = localStorage.getItem('pine_admin_store_products_v4');
              const newSp = JSON.stringify(filtered);
              if (currentSp !== newSp) {
                localStorage.setItem('pine_admin_store_products_v4', newSp);
                localStorage.setItem(this.STORE_PRODUCTS_KEY, newSp);
                window.dispatchEvent(new CustomEvent('pine_store_products_updated', { detail: filtered }));
                this.notifyListeners();
              }
            } catch {}

            const found = json.storeProducts.find((p: any) => p && (p.id === cleanId || (p as any).sku === cleanId));
            if (found && typeof found.stock_quantity === 'number') {
              const liveStock = Math.max(0, Number(found.stock_quantity));
              return liveStock;
            }
          }
        }
      }
    } catch (err) {
      console.warn('[dataService] refreshRealStock error:', err);
    }

    // Fallback: Tìm trong dữ liệu hiện có nếu fetch thất bại
    try {
      const allSp = this.getStoreProducts();
      let localSp = allSp.find((p) => p.id === cleanId || (p as any).sku === cleanId);
      if (!localSp) {
        for (const list of Object.values(INDUSTRY_PRESET_PRODUCTS)) {
          const found = list.find((p) => p.id === cleanId || (p as any).sku === cleanId);
          if (found) {
            localSp = found;
            break;
          }
        }
      }
      if (localSp && typeof localSp.stock_quantity === 'number') {
        return Math.max(0, Number(localSp.stock_quantity));
      }
      const allUt = this.getUtilityProducts();
      const localUt = allUt.find((u) => u.id === cleanId);
      if (localUt && typeof localUt.stock_quantity === 'number') {
        return Math.max(0, Number(localUt.stock_quantity));
      }
    } catch {}

    return null;
  }

  getStoreProducts(customPresetId?: string): StoreProduct[] {
    let prods: StoreProduct[] | null = null;
    let deletedSet = new Set<string>(['sp_idle-cat-gunner_mw5yrnka']);
    try {
      const delRaw = localStorage.getItem('pine_deleted_store_products');
      if (delRaw) {
        const parsedDel = JSON.parse(delRaw);
        if (Array.isArray(parsedDel)) deletedSet = new Set(parsedDel);
      }
    } catch {}

    const isTestSite = typeof window !== 'undefined' && (
      window.location.hostname.includes('test-code-game')
    );

    const activePreset = customPresetId || this.getProductCategoriesConfig().activePresetId || 'universal';

    // Nếu chọn preset đa ngành mẫu (Thời trang, Mỹ phẩm, Công nghệ, Dịch vụ):
    if (activePreset && activePreset !== 'gaming') {
      const presetProds = getIndustryPresetProducts(activePreset);
      if (presetProds && presetProds.length > 0) {
        prods = [...presetProds];
      }
    }

    if (!prods || prods.length === 0) {
      try {
        // Priority: Admin-managed store products from KV sync
        // Purge unversioned pre-epoch browser caches to prevent ghost/deleted test items on first paint
        const cachedEpoch = localStorage.getItem('pine_catalog_epoch_v1');
        const adminSp = isTestSite
          ? (localStorage.getItem('pine_test_store_products_v4') || localStorage.getItem('pine_admin_store_products_v4'))
          : (cachedEpoch ? localStorage.getItem('pine_admin_store_products_v4') : null);
        if (adminSp !== null) {
          const parsed = JSON.parse(adminSp);
          if (Array.isArray(parsed) && parsed.length > 0) {
            prods = parsed.filter((p) => p && p.id && !deletedSet.has(p.id));
          }
        }
      } catch {}
    }

    if (!prods || prods.length === 0) {
      if (isTestSite && activePreset) {
        prods = getIndustryPresetProducts(activePreset);
      } else {
        prods = (this.defaultStoreProducts || []).filter((p) => p && p.id && !deletedSet.has(p.id));
      }
    } else {
      prods = prods.filter((p) => p && p.id && !p.id.startsWith('ut_') && !deletedSet.has(p.id));
    }

    return prods.map((p) => {
      let stock = Math.max(0, Number(p.stock_quantity ?? 0));
      try {
        if (typeof localStorage !== 'undefined') {
          const invRaw = localStorage.getItem('pine_admin_inventory_v4');
          if (invRaw) {
            const invList = JSON.parse(invRaw);
            if (Array.isArray(invList) && invList.length > 0) {
              const matching = invList.filter(
                (i: any) => i && (i.sku === p.id || ((p as any).sku && i.sku === (p as any).sku) || (i.productName && p.title && String(i.productName).trim().toLowerCase() === String(p.title).trim().toLowerCase()))
              );
              if (matching.length > 0) {
                stock = matching.filter((i: any) => i.status === 'AVAILABLE').length;
              }
            }
          }
        }
      } catch {}
      const resolvedCover = resolveProductCoverImage(p, '/package-placeholder.svg');
      return {
        ...p,
        stock_quantity: stock,
        game_icon_url: sanitizeImageUrl(p.game_icon_url) || resolvedCover,
        cover_image_url: sanitizeImageUrl(p.cover_image_url) || resolvedCover,
      };
    }).sort((a, b) => {
      const inStockA = (a.stock_quantity || 0) > 0 ? 1 : 0;
      const inStockB = (b.stock_quantity || 0) > 0 ? 1 : 0;
      if (inStockA !== inStockB) return inStockB - inStockA;
      if (inStockA > 0 && a.stock_quantity !== b.stock_quantity) {
        return (b.stock_quantity || 0) - (a.stock_quantity || 0);
      }
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }

  private async submitOrderToServer(payload: {
    productId?: string;
    utilityId?: string;
    productTitle?: string;
    productCategory?: string;
    unitPrice?: number;
    expected_price?: number;
    quantity: number;
    memberId?: string;
    memberEmail?: string;
    buyerName?: string;
    buyerPhone?: string;
    clientWalletBalance?: number;
    clientInventory?: any[];
    orderType: 'store' | 'utility';
    idempotencyKey?: string;
  }): Promise<{ success: boolean; order?: OrderRecord; remainingBalance?: number; updatedStock?: number; updatedInventory?: any[]; message?: string; code?: string; old_price?: number; new_price?: number }> {
    const activeUser = this.getCurrentUser();
    let token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      activeUser?.session_token ||
      '';

    // Auto-restore token into localStorage if found on user profile
    if (token && typeof localStorage !== 'undefined' && !localStorage.getItem('pine_auth_token')) {
      localStorage.setItem('pine_auth_token', token);
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
    if (payload.idempotencyKey) {
      headers['Idempotency-Key'] = payload.idempotencyKey;
    }

    const currentOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const endpoints = [
      '/api/orders/create',
      ...(currentOrigin && currentOrigin.includes('codegame.shop') ? [] : ['/api/orders/create']),
      'https://universal-mall-shop.pages.dev/api/orders/create',
    ];

    let lastErrorMessage = '';
    for (const url of endpoints) {
      try {
        const res = await fetch(url, {
          method: 'POST',
          headers,
          body: JSON.stringify(payload),
          signal: AbortSignal.timeout ? AbortSignal.timeout(8000) : undefined,
        });

        const contentType = res.headers.get('content-type') || '';
        if (contentType.includes('application/json')) {
          const json = await res.json().catch(() => null);
          if (json && typeof json === 'object') {
            // If the server answered with an authoritative JSON response (200 or 400 error like insufficient balance/out of stock),
            // immediately return without continuing to subsequent fallback URLs
            return json;
          }
        }
      } catch (err: any) {
        lastErrorMessage = err?.message || '';
      }
    }

    return {
      success: false,
      message: lastErrorMessage && !lastErrorMessage.toLowerCase().includes('fetch')
        ? `Lỗi máy chủ: ${lastErrorMessage}`
        : 'Không thể kết nối đến máy chủ xử lý đơn hàng. Vui lòng kiểm tra đường truyền và thử lại.',
    };
  }

  async createOrder(
    productId: string,
    quantity: number = 1,
    idempotencyKey?: string,
    options?: {
      expectedPrice?: number;
      paymentMethod?: 'wallet' | 'vietqr';
      orderType?: 'physical' | 'digital';
      shippingInfo?: {
        name: string;
        phone: string;
        address: string;
        note?: string;
      };
      variantInfo?: {
        id?: string;
        name?: string;
        attributes?: Record<string, string>;
      };
      shippingFee?: number;
      carrier?: string;
      carrierName?: string;
      trackingCode?: string;
      estimatedDelivery?: string;
      voucherCode?: string;
      voucherDiscount?: number;
    }
  ): Promise<{ success: boolean; order?: OrderRecord; message?: string; newBalance?: number; remainingBalance?: number; code?: string; old_price?: number; new_price?: number }> {
    const products = this.getStoreProducts();
    let prod = products.find((p) => p.id === productId || p.sku === productId || p.title === productId);
    if (!prod) {
      for (const list of Object.values(INDUSTRY_PRESET_PRODUCTS)) {
        const found = list.find((p) => p.id === productId || p.sku === productId || p.title === productId);
        if (found) {
          prod = found;
          break;
        }
      }
    }
    if (!prod && (options as any)?.productFallback) {
      prod = (options as any).productFallback;
    }
    if (!prod) return { success: false, message: 'Sản phẩm không tồn tại.' };

    const user = this.getCurrentUser();
    if (!user) {
      return { success: false, message: 'Vui lòng đăng nhập tài khoản để thực hiện mua hàng.' };
    }

    const qty = Math.max(1, Math.min(999, Math.floor(quantity || 1)));
    const unitPrice = options?.expectedPrice !== undefined ? Number(options.expectedPrice) : (Number(prod.current_price) || 0);
    if (unitPrice <= 0) {
      return { success: false, message: 'Giá sản phẩm không hợp lệ.' };
    }
    const totalPrice = unitPrice * qty;

    // Check if this is a physical goods order
    const isPhysical = (options?.orderType === 'physical') || (prod.product_type === 'physical');
    const shippingFee = isPhysical ? (options?.shippingFee !== undefined ? options.shippingFee : (prod.shipping_fee || 0)) : 0;
    const finalAmount = totalPrice + shippingFee;

    // Local balance preliminary check
    const currentBal = Number(user.wallet_balance) || 0;
    const pMethod = options?.paymentMethod || 'wallet';

    if (pMethod === 'wallet' && currentBal <= 0) {
      return {
        success: false,
        message: 'Số dư ví hiện tại là 0. Vui lòng nạp thêm tiền để thanh toán.',
      };
    }

    if (pMethod === 'wallet' && currentBal < finalAmount) {
      return {
        success: false,
        message: `Số dư ví không đủ. Cần ${finalAmount.toLocaleString('vi-VN')} Core (bao gồm phí vận chuyển), ví hiện có ${currentBal.toLocaleString('vi-VN')} Core.`,
      };
    }

    // --- XỬ LÝ ĐẶT HÀNG VẬT LÝ TOÀN QUỐC (PHYSICAL SHIPPING WORKFLOW) ---
    if (isPhysical) {
      // Check available stock
      const currentStock = Number(prod.stock_quantity) || 0;
      if (currentStock < qty) {
        return {
          success: false,
          message: `Sản phẩm không đủ số lượng trong kho (chỉ còn ${currentStock} sản phẩm).`,
        };
      }

      // Deduct wallet if paid via wallet
      let newBalance = currentBal;
      if (pMethod === 'wallet') {
        newBalance = Math.max(0, currentBal - finalAmount);
        user.wallet_balance = newBalance;
        this.saveCurrentUser(user);
      }

      // Update product stock and variants stock
      const targetFinalStock = Math.max(0, currentStock - qty);
      let updatedVariants = prod.variants;
      if (options?.variantInfo?.id && Array.isArray(prod.variants)) {
        updatedVariants = prod.variants.map((v) =>
          v.id === options.variantInfo?.id ? { ...v, stock: Math.max(0, (v.stock || 0) - qty) } : v
        );
      }

      const updatedProducts = products.map((p) =>
        p.id === prod.id
          ? {
              ...p,
              stock_quantity: targetFinalStock,
              sold_count: (Number(p.sold_count) || 0) + qty,
              variants: updatedVariants,
            }
          : p
      );
      localStorage.setItem('pine_admin_store_products_v4', JSON.stringify(updatedProducts));
      localStorage.setItem(this.STORE_PRODUCTS_KEY, JSON.stringify(updatedProducts));

      // Generate Physical Order with WebCrypto fail-closed
      let randSuffix = '';
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        randSuffix = crypto.randomUUID().slice(0, 6).toUpperCase();
      } else if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const b = new Uint8Array(3);
        crypto.getRandomValues(b);
        randSuffix = Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      } else {
        throw new Error('WebCrypto API is required for physical order generation. Failing closed.');
      }
      const orderId = `ORD-PHY-${Date.now()}-${randSuffix}`;

      const physicalOrder: OrderRecord = {
        id: orderId,
        product_id: prod.id,
        product_title: prod.title,
        game_name: prod.brand || prod.industry || 'Hàng Vật Lý',
        amount: finalAmount,
        quantity: qty,
        unit_price: unitPrice,
        code_content: 'Hàng vật lý - Đang đóng gói & chuẩn bị vận chuyển',
        code_items: ['Hàng vật lý - Giao qua bưu cục toàn quốc'],
        status: 'pending',
        created_at: new Date().toISOString(),
        payment_method: pMethod,
        order_type: 'physical',
        shipping_name: options?.shippingInfo?.name || user.displayName || user.username,
        shipping_phone: options?.shippingInfo?.phone || user.phone || '',
        shipping_address: options?.shippingInfo?.address || '',
        shipping_note: options?.shippingInfo?.note || '',
        variant_id: options?.variantInfo?.id,
        variant_name: options?.variantInfo?.name,
        variant_attributes: options?.variantInfo?.attributes,
        shipping_fee: shippingFee,
        carrier: options?.carrier || '',
        carrier_name: options?.carrierName || '',
        tracking_code: options?.trackingCode || '',
        estimated_delivery: options?.estimatedDelivery || '',
        voucher_code: options?.voucherCode || '',
        voucher_discount: options?.voucherDiscount || 0,
      };

      // Save client order
      const orders = this.getOrders();
      orders.unshift(physicalOrder);
      localStorage.setItem(this.ORDERS_KEY, JSON.stringify(orders));

      // Save into Admin Orders for cross-sync
      try {
        const adminOrdersRaw = localStorage.getItem('pine_admin_orders_v4');
        const adminOrders: any[] = adminOrdersRaw ? JSON.parse(adminOrdersRaw) : [];
        const newAdminOrder = {
          id: physicalOrder.id,
          orderCode: physicalOrder.id,
          buyerName: physicalOrder.shipping_name || user.displayName || user.username,
          buyerEmail: user.email,
          buyerPhone: physicalOrder.shipping_phone || user.phone || '',
          productTitle: prod.title + (physicalOrder.variant_name ? ` (${physicalOrder.variant_name})` : ''),
          amount: finalAmount,
          paymentMethod: pMethod === 'vietqr' ? 'VIETQR' : 'WALLET',
          deliveredCodes: [],
          status: 'PROCESSING',
          createdAt: physicalOrder.created_at,
          orderType: 'PHYSICAL',
          shippingName: physicalOrder.shipping_name,
          shippingPhone: physicalOrder.shipping_phone,
          shippingAddress: physicalOrder.shipping_address,
          shippingNote: physicalOrder.shipping_note,
          trackingCode: options?.trackingCode || '',
          carrier: options?.carrier || '',
          carrierName: options?.carrierName || '',
          estimatedDelivery: options?.estimatedDelivery || '',
          voucherCode: options?.voucherCode || '',
          voucherDiscount: options?.voucherDiscount || 0,
          variantName: physicalOrder.variant_name,
          variantAttributes: physicalOrder.variant_attributes,
          shippingFee: physicalOrder.shipping_fee,
        };
        adminOrders.unshift(newAdminOrder);
        localStorage.setItem('pine_admin_orders_v4', JSON.stringify(adminOrders));
        this.saveRemoteData('pine_admin_orders_v4', adminOrders);
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new CustomEvent('pine_admin_data_updated', { detail: { type: 'ORDERS_UPDATED' } }));
        }
      } catch {}

      // Record transaction if wallet
      if (pMethod === 'wallet') {
        try {
          const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
          const txs: any[] = txsRaw ? JSON.parse(txsRaw) : [];
          const purchaseTx = {
            id: physicalOrder.id,
            referenceId: physicalOrder.id,
            memberId: user.id,
            memberEmail: user.email,
            type: 'ORDER',
            amount: finalAmount,
            balanceBefore: currentBal,
            balanceAfter: newBalance,
            status: 'COMPLETED',
            description: `Thanh toán đơn hàng vật lý: ${qty}x ${prod.title}${physicalOrder.variant_name ? ` (${physicalOrder.variant_name})` : ''}`,
            createdAt: physicalOrder.created_at,
          };
          txs.unshift(purchaseTx);
          localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(txs.slice(0, 500)));
        } catch {}
      }

      // Notify updates
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: user }));
        window.dispatchEvent(new CustomEvent('pine_wallet_updated', { detail: { newBalance } }));
      }

      return {
        success: true,
        order: physicalOrder,
        newBalance: user.wallet_balance,
        remainingBalance: user.wallet_balance,
      };
    }

    // --- XỬ LÝ ĐẶT HÀNG MÃ SỐ / GAME DIGITAL (NGUYÊN BẢN CODEGAME.SHOP) ---
    let finalKey = idempotencyKey;
    if (!finalKey) {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        finalKey = crypto.randomUUID();
      } else if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const b = new Uint8Array(8);
        crypto.getRandomValues(b);
        finalKey = 'key_' + Date.now() + '_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      } else {
        throw new Error('WebCrypto API is required for idempotency key. Failing closed.');
      }
    }

    // Submit strictly to Cloudflare Pages Functions Server for KV inventory fulfillment
    let serverRes: any = null;
    try {
      serverRes = await this.submitOrderToServer({
        productId: prod.id,
        productTitle: prod.title,
        productCategory: prod.package_type || prod.game_name,
        unitPrice: unitPrice,
        expected_price: options?.expectedPrice,
        quantity: qty,
        memberId: user.id,
        memberEmail: user.email,
        buyerName: user.displayName || user.username,
        buyerPhone: user.phone,
        orderType: 'store',
        idempotencyKey: finalKey,
      });
    } catch (e: any) {
      return {
        success: false,
        message: 'Lỗi trong quá trình gửi yêu cầu tạo đơn hàng: ' + (e?.message || 'Không xác định'),
      };
    }

    if (serverRes && !serverRes.success && serverRes.code === 'PRICE_ESCALATED') {
      return serverRes;
    }

    if (serverRes && serverRes.success && serverRes.order) {
      if (typeof serverRes.remainingBalance === 'number') {
        user.wallet_balance = serverRes.remainingBalance;
      } else if (typeof serverRes.newBalance === 'number') {
        user.wallet_balance = serverRes.newBalance;
      } else {
        const actualDeducted = Number(serverRes.order?.price_paid ?? serverRes.order?.total_amount ?? totalPrice);
        user.wallet_balance = Math.max(0, currentBal - actualDeducted);
      }
      this.saveCurrentUser(user);

      const targetFinalStock = typeof serverRes.updatedStock === 'number'
        ? serverRes.updatedStock
        : Math.max(0, (Number(prod.stock_quantity) || 0) - qty);

      const updatedProducts = products.map((p) =>
        p.id === prod.id
          ? {
              ...p,
              stock_quantity: targetFinalStock,
              sold_count: (Number(p.sold_count) || 0) + qty,
            }
          : p
      );
      localStorage.setItem('pine_admin_store_products_v4', JSON.stringify(updatedProducts));
      localStorage.setItem(this.STORE_PRODUCTS_KEY, JSON.stringify(updatedProducts));

      const orders = this.getOrders();
      orders.unshift(serverRes.order);
      localStorage.setItem(this.ORDERS_KEY, JSON.stringify(orders));

      // Record atomic debit transaction locally for ledger consistency
      try {
        const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
        const txs: any[] = txsRaw ? JSON.parse(txsRaw) : [];
        const purchaseTx = {
          id: serverRes.order.id || `tx_${Date.now()}`,
          referenceId: serverRes.order.id || `ORD-${Date.now()}`,
          memberId: user.id,
          memberEmail: user.email,
          type: 'ORDER',
          amount: totalPrice,
          balanceBefore: currentBal,
          balanceAfter: user.wallet_balance,
          status: 'COMPLETED',
          description: `Thanh toán ${qty}x ${prod.title}`,
          createdAt: serverRes.order.created_at || new Date().toISOString(),
        };
        txs.unshift(purchaseTx);
        localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(txs.slice(0, 500)));
      } catch {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: user }));
        window.dispatchEvent(new CustomEvent('pine_wallet_updated', { detail: { newBalance: user.wallet_balance } }));
        window.dispatchEvent(new CustomEvent('pine_store_products_updated', { detail: updatedProducts }));
      }
      this.notifyListeners();

      return {
        success: true,
        order: serverRes.order,
        message: serverRes.message || `Thanh toán thành công ${qty} mã! Đã giao hàng tức thì.`,
        newBalance: user.wallet_balance,
        remainingBalance: user.wallet_balance,
      };
    }

    return {
      success: false,
      message: serverRes?.message || 'Giao dịch không thành công. Máy chủ không thể xử lý đơn hàng này.',
    };
  }

  getOrders(): OrderRecord[] {
    try {
      const data = localStorage.getItem(this.ORDERS_KEY);
      const list: OrderRecord[] = data ? JSON.parse(data) : [];
      const seenKeys = new Set<string>();
      const deduplicated: OrderRecord[] = [];
      for (const o of list) {
        if (!o) continue;
        const key = String(o.id || o.orderCode || '').trim();
        if (key && !seenKeys.has(key)) {
          seenKeys.add(key);
          deduplicated.push(o);
        }
      }
      if (deduplicated.length !== list.length) {
        localStorage.setItem(this.ORDERS_KEY, JSON.stringify(deduplicated));
      }
      return deduplicated;
    } catch {
      return [];
    }
  }

  // --- UTILITIES SYSTEM (TIỆN ÍCH & DỊCH VỤ SỐ NGOÀI LỀ) ---
  getUtilityProducts(): UtilityProduct[] {
    let utilities: UtilityProduct[] | null = null;
    let deletedSet = new Set<string>(['sp_idle-cat-gunner_mw5yrnka']);
    try {
      const delRaw = localStorage.getItem('pine_deleted_utilities');
      if (delRaw) {
        const parsedDel = JSON.parse(delRaw);
        if (Array.isArray(parsedDel)) deletedSet = new Set(parsedDel);
      }
    } catch {}

    try {
      // Priority: Admin-managed utility products from KV sync
      const adminUt = localStorage.getItem('pine_admin_utilities_v4');
      if (adminUt !== null) {
        const parsed = JSON.parse(adminUt);
        if (Array.isArray(parsed)) {
          utilities = parsed.filter((u) => u && u.id && !deletedSet.has(u.id));
        }
      }
    } catch {}

    if (!utilities || utilities.length === 0) {
      utilities = (this.defaultUtilities || []).filter((u) => u && u.id && !deletedSet.has(u.id));
    } else {
      utilities = utilities.filter((u) => u && u.id && !u.id.startsWith('sp_') && !deletedSet.has(u.id));
    }

    return utilities.map((u) => {
      let stock = Math.max(0, Number(u.stock_quantity ?? 0));
      try {
        if (typeof localStorage !== 'undefined') {
          const invRaw = localStorage.getItem('pine_admin_inventory_v4');
          if (invRaw) {
            const invList = JSON.parse(invRaw);
            if (Array.isArray(invList) && invList.length > 0) {
              const matching = invList.filter(
                (i: any) => i && (i.sku === u.id || (u.sku && i.sku === u.sku) || (i.productName && u.title && String(i.productName).trim().toLowerCase() === String(u.title).trim().toLowerCase()))
              );
              if (matching.length > 0) {
                stock = matching.filter((i: any) => i.status === 'AVAILABLE').length;
              }
            }
          }
        }
      } catch {}
      return {
        ...u,
        stock_quantity: stock,
      };
    }).sort((a, b) => {
      const inStockA = (a.stock_quantity || 0) > 0 ? 1 : 0;
      const inStockB = (b.stock_quantity || 0) > 0 ? 1 : 0;
      if (inStockA !== inStockB) return inStockB - inStockA;
      if (inStockA > 0 && a.stock_quantity !== b.stock_quantity) {
        return (b.stock_quantity || 0) - (a.stock_quantity || 0);
      }
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
  }

  saveUtilityProducts(products: UtilityProduct[]): void {
    try {
      localStorage.setItem(this.UTILITIES_KEY, JSON.stringify(products));
      localStorage.setItem('pine_admin_utilities_v4', JSON.stringify(products));
      this.notifyListeners();
    } catch {}
  }

  getUtilityCategories(): UtilityCategory[] {
    const defaultCats: UtilityCategory[] = [
      { id: 'account', label: 'Tài khoản Premium', icon: '📺', isSystem: true },
      { id: 'key', label: 'Key Bản Quyền', icon: '🔑', isSystem: true },
      { id: 'tool', label: 'Tool & Game Mod', icon: '🛠️', isSystem: true },
      { id: 'service', label: 'Dịch vụ Số / VPS', icon: '🖥️', isSystem: true },
    ];
    let list: UtilityCategory[] = [...defaultCats];
    try {
      const saved = localStorage.getItem('pine_admin_utility_categories_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const idSet = new Set(parsed.map((c: any) => c.id));
          defaultCats.forEach((dc) => {
            if (!idSet.has(dc.id)) parsed.push(dc);
          });
          list = parsed;
        }
      }
    } catch {}

    // Auto-discover any categories used in existing utilities
    try {
      const utilities = this.getUtilityProducts();
      const existingIds = new Set(list.map((c) => c.id));
      utilities.forEach((p) => {
        if (p.category && !existingIds.has(p.category)) {
          list.push({
            id: p.category,
            label: p.category_label || p.category,
            icon: '✨',
            isSystem: false,
          });
          existingIds.add(p.category);
        }
      });
    } catch {}

    return list;
  }

  getStoreCategories(): StoreCategory[] {
    const defaultCats: StoreCategory[] = [
      { id: 'pack', label: 'Gói nạp', icon: '📦', isSystem: true },
      { id: 'monthly', label: 'Thẻ tháng / Pass', icon: '🎫', isSystem: true },
      { id: 'gift', label: 'Code VIP', icon: '🎁', isSystem: true },
      { id: 'account', label: 'Tài khoản', icon: '🎮', isSystem: true },
    ];
    let list: StoreCategory[] = [...defaultCats];
    try {
      const saved = localStorage.getItem('pine_admin_store_categories_v1');
      if (saved) {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          const idSet = new Set(parsed.map((c: any) => c.id));
          defaultCats.forEach((dc) => {
            if (!idSet.has(dc.id)) parsed.push(dc);
          });
          list = parsed;
        }
      }
    } catch {}

    // Auto-discover any categories used in existing store products
    try {
      const prods = this.getStoreProducts();
      const existingIds = new Set(list.map((c) => c.id));
      prods.forEach((p) => {
        const catId = p.category || p.package_type;
        if (catId && !existingIds.has(catId)) {
          list.push({
            id: catId,
            label: p.category_label || catId,
            icon: '🏷️',
            isSystem: false,
          });
          existingIds.add(catId);
        }
      });
    } catch {}

    return list;
  }

  async createUtilityOrder(
    utilityId: string,
    quantity: number = 1,
    idempotencyKey?: string
  ): Promise<{ success: boolean; order?: OrderRecord; message?: string }> {
    const utilities = this.getUtilityProducts();
    const prod = utilities.find((p) => p.id === utilityId || p.sku === utilityId || p.title === utilityId);
    if (!prod) return { success: false, message: 'Sản phẩm tiện ích không tồn tại.' };

    const user = this.getCurrentUser();
    if (!user) {
      return { success: false, message: 'Vui lòng đăng nhập tài khoản để thực hiện mua tiện ích.' };
    }

    const qty = Math.max(1, Math.min(999, Math.floor(quantity || 1)));
    const unitPrice = Number(prod.current_price) || 0;
    if (unitPrice <= 0) {
      return { success: false, message: 'Giá sản phẩm tiện ích không hợp lệ.' };
    }
    const totalPrice = unitPrice * qty;

    // Local balance preliminary check
    const currentBal = Number(user.wallet_balance) || 0;
    if (currentBal < totalPrice) {
      return {
        success: false,
        message: `Số dư ví không đủ. Cần ${totalPrice.toLocaleString('vi-VN')} Core nhưng ví hiện có ${currentBal.toLocaleString('vi-VN')} Core. Vui lòng nạp thêm Core để thanh toán.`,
      };
    }

    let finalKey = idempotencyKey;
    if (!finalKey) {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        finalKey = crypto.randomUUID();
      } else if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        const b = new Uint8Array(8);
        crypto.getRandomValues(b);
        finalKey = 'key_' + Date.now() + '_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
      } else {
        throw new Error('WebCrypto API is required for idempotency key. Failing closed.');
      }
    }

    // Submit strictly to Cloudflare Pages Functions Server for KV inventory fulfillment
    let serverRes: any = null;
    try {
      serverRes = await this.submitOrderToServer({
        utilityId: prod.id,
        productTitle: prod.title,
        productCategory: prod.category_label || prod.category,
        unitPrice: unitPrice,
        quantity: qty,
        memberId: user.id,
        memberEmail: user.email,
        buyerName: user.displayName || user.username,
        buyerPhone: user.phone,
        orderType: 'utility',
        idempotencyKey: finalKey,
      });
    } catch (e: any) {
      return {
        success: false,
        message: 'Lỗi trong quá trình gửi yêu cầu tạo đơn hàng: ' + (e?.message || 'Không xác định'),
      };
    }

    if (serverRes && serverRes.success && serverRes.order) {
      if (typeof serverRes.remainingBalance === 'number') {
        user.wallet_balance = serverRes.remainingBalance;
      } else {
        user.wallet_balance = Math.max(0, currentBal - totalPrice);
      }
      this.saveCurrentUser(user);

      const targetFinalStock = typeof serverRes.updatedStock === 'number'
        ? serverRes.updatedStock
        : Math.max(0, (Number(prod.stock_quantity) || 0) - qty);

      const updatedUtilities = utilities.map((p) =>
        p.id === prod.id
          ? {
              ...p,
              stock_quantity: targetFinalStock,
              sold_count: (Number(p.sold_count) || 0) + qty,
            }
          : p
      );
      this.saveUtilityProducts(updatedUtilities);


      const orders = this.getOrders();
      orders.unshift(serverRes.order);
      localStorage.setItem(this.ORDERS_KEY, JSON.stringify(orders));

      // Record atomic debit transaction locally for ledger consistency
      try {
        const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
        const txs: any[] = txsRaw ? JSON.parse(txsRaw) : [];
        const purchaseTx = {
          id: serverRes.order.id || `tx_${Date.now()}`,
          referenceId: serverRes.order.id || `UTL-${Date.now()}`,
          memberId: user.id,
          memberEmail: user.email,
          type: 'ORDER',
          amount: totalPrice,
          balanceBefore: currentBal,
          balanceAfter: user.wallet_balance,
          status: 'COMPLETED',
          description: `Thanh toán ${qty}x ${prod.title}`,
          createdAt: serverRes.order.created_at || new Date().toISOString(),
        };
        txs.unshift(purchaseTx);
        localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(txs.slice(0, 500)));
      } catch {}

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: user }));
        window.dispatchEvent(new CustomEvent('pine_wallet_updated', { detail: { newBalance: user.wallet_balance } }));
        window.dispatchEvent(new CustomEvent('pine_utilities_updated', { detail: updatedUtilities }));
      }
      this.notifyListeners();

      return {
        success: true,
        order: serverRes.order,
        message: serverRes.message || `Thanh toán thành công ${qty} sản phẩm! Đã giao hàng tức thì.`,
      };
    }

    return {
      success: false,
      message: serverRes?.message || 'Không thể tạo đơn hàng tiện ích lúc này. Vui lòng thử lại sau.',
    };
  }

  private buildCompactCookieUser(user: UserProfile): Record<string, any> {
    return {
      id: user.id,
      username: user.username || '',
      displayName: user.displayName || user.username || '',
      email: user.email || '',
      phone: user.phone || '',
      role: user.role || 'user',
      wallet_balance: Number(user.wallet_balance || 0),
      avatar_url:
        user.avatar_url && String(user.avatar_url).length <= 240 ? user.avatar_url : '',
      email_verified: Boolean(user.email_verified),
    };
  }

  public bumpSessionGeneration(): void {
    this.sessionGeneration += 1;
  }

  private expireAuthCookies(): void {
    if (typeof document === 'undefined') return;
    const cookieNames = ['pine_auth_user', 'pine_auth_token'];
    const currentPath =
      typeof window !== 'undefined' && window.location?.pathname ? window.location.pathname : '/';
    const pathCandidates = Array.from(new Set(['/', currentPath, '/tai-khoan', '/en/tai-khoan', '/seller', '/en/seller']));
    const host = typeof window !== 'undefined' && window.location?.hostname ? window.location.hostname : '';
    const domainSuffixes = host && host.includes('.') ? ['', `; domain=${host}`, `; domain=.${host}`] : [''];

    for (const name of cookieNames) {
      for (const p of pathCandidates) {
        for (const d of domainSuffixes) {
          try {
            document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${p}${d}; SameSite=Lax`;
            document.cookie = `${name}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=${p}${d}`;
          } catch {}
        }
      }
    }
  }

  // Multi-tier storage persistence for authenticated user sessions (isolated per tier so QuotaExceeded on 1 tier never skips others)
  public persistUserMultiTier(user: UserProfile): void {
    if (typeof window === 'undefined' || !user || !user.id) return;
    try {
      if (localStorage.getItem('pine_explicit_logout') === '1') return;
    } catch {}

    const userStr = JSON.stringify(user);
    const compactStr = JSON.stringify(this.buildCompactCookieUser(user));

    try {
      localStorage.removeItem('pine_persistent_account');
      try {
        localStorage.setItem(this.USER_KEY, userStr);
      } catch {
        // Evict heavy non-auth catalog/news caches on QuotaExceededError and retry once
        [
          'pine_admin_free_codes_v5',
          'pine_news_articles_v1',
          'pine_admin_games_v5',
          'pine_admin_giveaways_v4',
          'pine_admin_store_products_v4',
          'pine_admin_utilities_v4',
          'pine_admin_members_v4',
          'pine_admin_orders_v4',
        ].forEach((k) => {
          try { localStorage.removeItem(k); } catch {}
        });
        localStorage.setItem(this.USER_KEY, userStr);
      }
    } catch {}

    try {
      sessionStorage.setItem(this.USER_KEY, userStr);
    } catch {}

    let token: string | null = user.session_token || null;
    if (!token) {
      try { token = localStorage.getItem('pine_auth_token'); } catch {}
    }
    if (!token) {
      try { token = sessionStorage.getItem('pine_auth_token'); } catch {}
    }
    if (token) {
      try { localStorage.setItem('pine_auth_token', token); } catch {}
      try { sessionStorage.setItem('pine_auth_token', token); } catch {}
    }

    // Set 365-day persistent cookie (compact payload < 1KB so browser never silently keeps stale previous-account cookie)
    if (typeof document !== 'undefined') {
      try {
        const expires = new Date(Date.now() + 365 * 864e5).toUTCString();
        document.cookie = `pine_auth_user=${encodeURIComponent(compactStr)}; expires=${expires}; path=/; SameSite=Lax`;
        if (token) {
          document.cookie = `pine_auth_token=${encodeURIComponent(token)}; expires=${expires}; path=/; SameSite=Lax`;
        }
      } catch {}
    }
  }

  public clearUserMultiTier(options?: { keepExplicitLogout?: boolean }): void {
    this.logoutEpoch += 1;
    this.sessionGeneration += 1;
    if (typeof window === 'undefined') return;
    const setExplicitLogout = options?.keepExplicitLogout !== false;
    try {
      if (setExplicitLogout) {
        localStorage.setItem('pine_explicit_logout', '1');
      } else {
        localStorage.removeItem('pine_explicit_logout');
      }
      [
        this.USER_KEY,
        'pine_persistent_account',
        'pine_current_user',
        'wcg_user',
        'wcg_auth_user',
        'pine_auth_token',
        'wcg_auth_token',
        'pine_remember_login',
        'pine_user_wishlist_local',
        'pine_admin_sync_key',
        this.ORDERS_KEY,
        this.CLAIMED_CODES_KEY,
        this.MISSION_REWARDS_KEY,
        'pine_admin_transactions_v4',
        'pine_admin_private_codes_v4',
      ].forEach((k) => {
        try { localStorage.removeItem(k); } catch {}
      });

      [this.USER_KEY, 'pine_current_user', 'wcg_user', 'wcg_auth_user', 'pine_auth_token', 'wcg_auth_token', 'pine_admin_sync_key'].forEach((k) => {
        try { sessionStorage.removeItem(k); } catch {}
      });

      // Xóa session_token / sessionToken khỏi bản ghi thành viên trong pine_admin_members_v4
      const membersRaw = localStorage.getItem('pine_admin_members_v4');
      if (membersRaw) {
        try {
          const members = JSON.parse(membersRaw);
          if (Array.isArray(members)) {
            const sanitized = members.map((m: any) => {
              if (!m || typeof m !== 'object') return m;
              const copy = { ...m };
              delete copy.session_token;
              delete copy.sessionToken;
              return copy;
            });
            localStorage.setItem('pine_admin_members_v4', JSON.stringify(sanitized));
          }
        } catch {}
      }

      this.expireAuthCookies();
    } catch {}
  }

  // --- USER AUTH & WALLET ---
  getCurrentUser(): UserProfile | null {
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('pine_explicit_logout') === '1') {
        return null;
      }
      let data = typeof localStorage !== 'undefined' ? localStorage.getItem(this.USER_KEY) : null;
      if (!data && typeof localStorage !== 'undefined') {
        data = localStorage.getItem('pine_persistent_account');
      }
      if (!data && typeof sessionStorage !== 'undefined') {
        data = sessionStorage.getItem(this.USER_KEY);
      }
      if (!data && typeof document !== 'undefined') {
        const match = document.cookie.match(/(?:^|;\s*)pine_auth_user=([^;]+)/);
        if (match) {
          try {
            data = decodeURIComponent(match[1]);
          } catch {}
        }
      }
      if (!data) return null;
      const user: UserProfile = JSON.parse(data);
      if (!user || !user.id) return null;

      // SỬA 1: Kiểm tra còn token không — tính cả user.session_token lẫn pine_auth_token ở 3 chỗ lưu trữ
      const isGuest = user.id.startsWith('guest_') || user.role === 'guest';
      if (!isGuest) {
        let storageToken = '';
        if (typeof localStorage !== 'undefined') {
          storageToken = localStorage.getItem('pine_auth_token') || '';
        }
        if (!storageToken && typeof sessionStorage !== 'undefined') {
          storageToken = sessionStorage.getItem('pine_auth_token') || '';
        }
        if (!storageToken && typeof document !== 'undefined') {
          const m = document.cookie.match(/(?:^|;\s*)pine_auth_token=([^;]+)/);
          if (m) {
            try { storageToken = decodeURIComponent(m[1]); } catch {}
          }
        }
        if (!storageToken && !user.session_token) {
          return null;
        }
        if (storageToken && !user.session_token) {
          user.session_token = storageToken;
        }
      }

      const resetFlag = 'pine_user_wallet_zero_v1';
      if (typeof localStorage !== 'undefined' && !localStorage.getItem(resetFlag)) {
        if (user && user.wallet_balance !== 0) {
          user.wallet_balance = 0;
          try { localStorage.setItem(this.USER_KEY, JSON.stringify(user)); } catch {}
        }
        try { localStorage.setItem(resetFlag, 'true'); } catch {}
      }

      return user;
    } catch {
      return null;
    }
  }

  saveCurrentUser(user: UserProfile | null): void {
    if (user) {
      if (typeof localStorage !== 'undefined' && localStorage.getItem('pine_explicit_logout') === '1') {
        return;
      }
      try {
        const existingRaw = typeof localStorage !== 'undefined' ? localStorage.getItem(this.USER_KEY) : null;
        if (existingRaw) {
          const existingParsed = JSON.parse(existingRaw);
          if (existingParsed?.id && existingParsed.id !== user.id) {
            this.clearUserMultiTier({ keepExplicitLogout: false });
          }
        }
      } catch {}
      if (!user.session_token && typeof localStorage !== 'undefined') {
        let savedToken =
          localStorage.getItem('pine_auth_token') ||
          sessionStorage.getItem('pine_auth_token');
        if (!savedToken && typeof document !== 'undefined') {
          const match = document.cookie.match(/(?:^|;\s*)pine_auth_token=([^;]+)/);
          if (match) {
            try {
              savedToken = decodeURIComponent(match[1]);
            } catch {}
          }
        }
        if (savedToken) user.session_token = savedToken;
      }
      this.persistUserMultiTier(user);

      // Instant event dispatch to keep React header and UI in sync in 0 seconds
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: user }));
        try {
          const bc = new BroadcastChannel('pine_data_sync');
          bc.postMessage({ type: 'pine_user_updated', user });
          bc.close();
        } catch {}
      }

      // Synchronize directly into Admin Members collection & push to Cloudflare KV
      try {
        const membersRaw = localStorage.getItem('pine_admin_members_v4');
        let members: any[] = membersRaw ? JSON.parse(membersRaw) : [];
        const cleanUserId = (user.id || '').trim();
        const cleanEmail = (user.email || '').trim().toLowerCase();

        const existingIdx = members.findIndex(
          (m) =>
            (cleanUserId && m.id && m.id === cleanUserId) ||
            (cleanEmail && m.email && m.email.trim().toLowerCase() === cleanEmail)
        );

        const now = new Date().toISOString();
        if (existingIdx >= 0) {
          members[existingIdx] = {
            ...members[existingIdx],
            displayName: user.displayName || user.username || members[existingIdx].displayName,
            email: user.email || members[existingIdx].email,
            phone: user.phone || members[existingIdx].phone || '',
            balance: user.wallet_balance !== undefined ? user.wallet_balance : members[existingIdx].balance,
            avatar: user.avatar_url || members[existingIdx].avatar,
            sessionToken: user.session_token || members[existingIdx].sessionToken || members[existingIdx].session_token,
            session_token: user.session_token || members[existingIdx].session_token || members[existingIdx].sessionToken,
            lastLogin: now,
          };
        } else {
          members.unshift({
            id: user.id,
            displayName: user.displayName || user.username,
            email: user.email || `${user.username}@member.pine-mall.internal`,
            phone: user.phone || '',
            role: user.role === 'admin' ? 'ADMIN' : user.role === 'VIP' ? 'VIP' : 'MEMBER',
            balance: user.wallet_balance || 0,
            totalSpent: 0,
            status: 'ACTIVE',
            avatar: user.avatar_url || `https://api.dicebear.com/7.x/bottts/svg?seed=${encodeURIComponent(user.username || user.id)}`,
            sessionToken: user.session_token,
            session_token: user.session_token,
            createdAt: user.created_at || now,
            lastLogin: now,
          });
        }

        localStorage.setItem('pine_admin_members_v4', JSON.stringify(members));
      } catch {}
    } else {
      this.clearUserMultiTier();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: null }));
        try {
          const bc = new BroadcastChannel('pine_data_sync');
          bc.postMessage({ type: 'pine_user_updated', user: null });
          bc.close();
        } catch {}
      }
    }
  }

  topupWallet(amount: number): number {
    const user = this.getCurrentUser() || {
      id: `usr_${Date.now()}`,
      username: 'GameThuvn',
      email: 'member@universal-mall-shop.pages.dev',
      role: 'user',
      wallet_balance: 0,
    };
    const balanceBefore = user.wallet_balance;
    user.wallet_balance += amount;
    this.saveCurrentUser(user);

    // Save transaction & sync to Cloudflare KV
    try {
      const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
      const txs = txsRaw ? JSON.parse(txsRaw) : [];
      const newTx = {
        id: `tx_${Date.now()}`,
        referenceId: `TOPUP-${Date.now().toString().slice(-6)}`,
        memberId: user.id,
        memberEmail: user.email,
        type: 'DEPOSIT',
        amount,
        balanceBefore,
        balanceAfter: user.wallet_balance,
        status: 'COMPLETED',
        note: 'Nạp tiền vào ví tài khoản',
        createdAt: new Date().toISOString(),
      };
      txs.unshift(newTx);
      localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(txs));
      this.pushToCloudflareKV('pine_admin_transactions_v4', txs);
    } catch {}

    return user.wallet_balance;
  }

  // Bookmarks
  getBookmarks(): string[] {
    try {
      const data = localStorage.getItem(this.BOOKMARKS_KEY);
      return data ? JSON.parse(data) : [];
    } catch {
      return [];
    }
  }

  toggleBookmark(gameId: string): { isBookmarked: boolean; bookmarks: string[] } {
    try {
      const current = this.getBookmarks();
      const index = current.indexOf(gameId);
      let next: string[];
      let isBookmarked: boolean;

      if (index >= 0) {
        next = current.filter((id) => id !== gameId);
        isBookmarked = false;
      } else {
        next = [...current, gameId];
        isBookmarked = true;
      }

      localStorage.setItem(this.BOOKMARKS_KEY, JSON.stringify(next));
      return { isBookmarked, bookmarks: next };
    } catch {
      return { isBookmarked: false, bookmarks: [] };
    }
  }

  // Code Votes
  voteCode(codeValue: string, voteType: 'up' | 'down', isExpiredStatus: boolean = false): { up: number; down: number } {
    try {
      const votes = this.getLocalVotes();
      const current = votes[codeValue] || { up: 0, down: 0 };
      if (voteType === 'up') current.up += 1;
      else current.down += 1;
      votes[codeValue] = current;
      localStorage.setItem(this.VOTES_KEY, JSON.stringify(votes));
      const base = marketingService.getSimulatedVotes(codeValue, isExpiredStatus);
      return {
        up: base.up + current.up,
        down: base.down + current.down,
      };
    } catch {
      return { up: 1, down: 0 };
    }
  }

  getCodeVotes(codeValue: string, isExpiredStatus: boolean = false): { up: number; down: number } {
    const votes = this.getLocalVotes();
    const current = votes[codeValue] || { up: 0, down: 0 };
    const base = marketingService.getSimulatedVotes(codeValue, isExpiredStatus);
    return {
      up: base.up + current.up,
      down: base.down + current.down,
    };
  }

  // Submitting Custom Code & Pushing to Admin Moderation Queue
  submitCode(
    gameSlug: string,
    code: string,
    rewards: string,
    submitterName?: string,
    submitterEmail?: string
  ): boolean {
    if (!gameSlug || !code) return false;
    const cleanCode = code.trim().toUpperCase();
    const cleanRewards = rewards.trim() || 'Mã đóng góp từ cộng đồng';

    // 1. Add to local custom codes for instant visual feedback
    const customCodes = this.getLocalCustomCodes();
    const list = customCodes[gameSlug] || [];
    const newCode: GiftCode = {
      code: cleanCode,
      rewards: cleanRewards,
      status: 'verified',
      added_at: new Date().toISOString(),
    };
    customCodes[gameSlug] = [newCode, ...list];
    localStorage.setItem(this.CUSTOM_CODES_KEY, JSON.stringify(customCodes));

    const existing = this.codesMap.get(gameSlug) || [];
    this.codesMap.set(gameSlug, [newCode, ...existing]);

    const game = this.games.find((g) => g.slug === gameSlug);
    if (game) {
      game.codes_count = (game.codes_count || 0) + 1;
      game.codes = [newCode, ...(game.codes || [])];
    }

    // 2. Queue into Admin Moderation Submissions and sync to Cloudflare KV
    try {
      const subsRaw = localStorage.getItem('pine_admin_submissions_v4');
      const submissions = subsRaw ? JSON.parse(subsRaw) : [];
      const newSub = {
        id: `sub_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
        codeValue: cleanCode,
        gameSlug,
        submitterName: submitterName || 'Game thủ Cộng đồng',
        submitterEmail: submitterEmail || 'user@universal-mall-shop.pages.dev',
        rewards: cleanRewards,
        status: 'PENDING',
        notes: 'Đóng góp trực tuyến từ web khách',
        submittedAt: new Date().toISOString(),
      };
      submissions.unshift(newSub);
      localStorage.setItem('pine_admin_submissions_v4', JSON.stringify(submissions));
      this.pushToCloudflareKV('pine_admin_submissions_v4', submissions);
    } catch {}

    return true;
  }

  // Announcement Banner
  getAnnouncementBanner(): { id: string; title: string; content: string; isActive: boolean } | null {
    try {
      const saved = localStorage.getItem('pine_admin_content_v4');
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          const banner = items.find((i: any) => i.key === 'announcement_banner' || i.type === 'ANNOUNCEMENT');
          if (banner) {
            return {
              id: banner.id || 'announcement_banner',
              title: banner.title !== undefined ? banner.title : '🎁 Sự Kiện Tân Thủ: Đăng ký nhận ngay 50.000đ vào ví trải nghiệm!',
              content: banner.content !== undefined ? banner.content : 'Khuyến mãi nạp đầu tặng 20% giá trị qua cổng SePay MBBank.',
              isActive: banner.isActive !== false,
            };
          }
        }
      }
    } catch {}
    return {
      id: 'default_banner',
      title: '🎁 Sự Kiện Tân Thủ: Đăng ký nhận ngay 50.000đ vào ví trải nghiệm!',
      content: 'Khuyến mãi nạp đầu tặng 20% giá trị qua cổng SePay MBBank.',
      isActive: true,
    };
  }

  // Dynamic CMS Content (Hero, Giveaways, Store, Utilities, Terms, Privacy Policy, Footer)
  getContentByKey(key: string): { title: string; content: string; extraData?: any; isActive?: boolean } | null {
    try {
      const saved = localStorage.getItem('pine_admin_content_v4');
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          const item = items.find((i: any) => i.key === key);
          if (item) {
            return {
              title: item.title,
              content: item.content,
              extraData: item.extraData,
              isActive: item.isActive !== false,
            };
          }
        }
      }
    } catch {}
    return null;
  }

  // Floating Announcement Widget Config
  getFloatingNotificationConfig(): FloatingNotificationConfig {
    try {
      const item = this.getContentByKey('floating_notification');
      if (item) {
        const extra = item.extraData && typeof item.extraData === 'object' ? item.extraData : {};
        return {
          ...DEFAULT_FLOATING_NOTIFICATION,
          ...extra,
          enabled: item.isActive !== false,
          title: item.title || DEFAULT_FLOATING_NOTIFICATION.title,
          message: item.content || DEFAULT_FLOATING_NOTIFICATION.message,
          updatedAt: (extra as any).updatedAt || new Date().toISOString(),
        };
      }
      if (typeof window !== 'undefined') {
        const raw = localStorage.getItem('pine_admin_floating_notification_v1');
        if (raw) {
          const parsed = JSON.parse(raw);
          return { ...DEFAULT_FLOATING_NOTIFICATION, ...parsed };
        }
      }
    } catch {}
    return { ...DEFAULT_FLOATING_NOTIFICATION };
  }

  // Website Branding & Media Assets (Logo, Avatar/Favicon, Background)
  getWebsiteBranding(): {
    logoUrl?: string;
    avatarUrl?: string;
    backgroundUrl?: string;
    backgroundStyle?: string;
    backgroundOpacity?: number;
    siteTitle?: string;
    shortName?: string;
    brandBadge?: string;
    sellerPortalName?: string;
    adminPortalName?: string;
    aiBrandName?: string;
    coreUnitName?: string;
    portalSubtitle?: string;
    taglineEn?: string;
    copyrightHolder?: string;
    hotline?: string;
    supportEmail?: string;
    telegramUrl?: string;
    zaloUrl?: string;
    currencyMode?: 'VND' | 'CORE';
    themeAccent?: 'orange' | 'blue' | 'red' | 'green' | 'purple';
    extraData?: any;
  } {
    const defaultBg =
      'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=1920&auto=format&fit=crop&q=80';
    const activeBrand = getActiveBrandIdentity();

    try {
      const saved = localStorage.getItem('pine_admin_content_v4');
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          const branding = items.find((i: any) => i.key === 'website_branding');
          const footer = items.find((i: any) => i.key === 'footer_support');
          const bExtra = branding?.extraData || {};

          return {
            logoUrl: activeBrand.logoUrl || bExtra.logoUrl || footer?.extraData?.brandLogo || '/logo.webp',
            avatarUrl: activeBrand.faviconUrl || bExtra.avatarUrl || '/logo.webp',
            backgroundUrl: bExtra.backgroundUrl || defaultBg,
            backgroundStyle: bExtra.backgroundStyle || 'ambient',
            backgroundOpacity: bExtra.backgroundOpacity ?? 0.35,
            siteTitle: activeBrand.brandName,
            shortName: activeBrand.shortName,
            brandBadge: activeBrand.brandBadge,
            sellerPortalName: activeBrand.sellerPortalName,
            adminPortalName: activeBrand.adminPortalName,
            aiBrandName: activeBrand.aiBrandName,
            coreUnitName: activeBrand.coreUnitName,
            portalSubtitle: activeBrand.taglineVi || bExtra.portalSubtitle || 'Sàn Thương Mại Điện Tử Đa Ngành Chính Hãng',
            taglineEn: activeBrand.taglineEn,
            copyrightHolder: activeBrand.copyrightHolder,
            hotline: activeBrand.supportHotline || bExtra.hotline || footer?.extraData?.supportHotline || '0987.654.321',
            supportEmail: activeBrand.supportEmail,
            telegramUrl: activeBrand.telegramUrl,
            zaloUrl: activeBrand.zaloUrl,
            currencyMode: activeBrand.currencyMode || bExtra.currencyMode || 'VND',
            themeAccent: activeBrand.themeAccent || bExtra.themeAccent || 'orange',
            extraData: bExtra,
          };
        }
      }
    } catch {}
    return {
      logoUrl: activeBrand.logoUrl || '/logo.webp',
      avatarUrl: activeBrand.faviconUrl || '/logo.webp',
      backgroundUrl: defaultBg,
      backgroundStyle: 'ambient',
      backgroundOpacity: 0.35,
      siteTitle: activeBrand.brandName,
      shortName: activeBrand.shortName,
      brandBadge: activeBrand.brandBadge,
      sellerPortalName: activeBrand.sellerPortalName,
      adminPortalName: activeBrand.adminPortalName,
      aiBrandName: activeBrand.aiBrandName,
      coreUnitName: activeBrand.coreUnitName,
      portalSubtitle: activeBrand.taglineVi,
      taglineEn: activeBrand.taglineEn,
      copyrightHolder: activeBrand.copyrightHolder,
      hotline: activeBrand.supportHotline,
      supportEmail: activeBrand.supportEmail,
      telegramUrl: activeBrand.telegramUrl,
      zaloUrl: activeBrand.zaloUrl,
      currencyMode: activeBrand.currencyMode,
      themeAccent: activeBrand.themeAccent,
      extraData: {},
    };
  }

  // Website Pagination Configuration (Classic Numbered Pages vs Infinite Scroll)
  getPaginationConfig(): { mode: 'classic' | 'infinite'; pageSize: number } {
    try {
      const saved = localStorage.getItem('pine_admin_content_v4');
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          const item = items.find((i: any) => i.key === 'catalog_pagination' || i.key === 'pagination_config');
          if (item && item.extraData) {
            return {
              mode: item.extraData.mode === 'infinite' ? 'infinite' : 'classic',
              pageSize: Number(item.extraData.pageSize) || 24,
            };
          }
        }
      }
    } catch {}
    return {
      mode: 'classic',
      pageSize: 24,
    };
  }

  // Universal Product Categories Configuration (Đa Ngành Hàng)
  getProductCategoriesConfig(): ProductCategoriesConfig {
    try {
      if (typeof window !== 'undefined') {
        // 1. Kiểm tra trực tiếp key wcg_admin_categories_config
        const saved = localStorage.getItem('pine_admin_categories_config');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && Array.isArray(parsed.categories) && parsed.categories.length > 0) {
            // Nếu là preset gaming cũ (kiếm hiệp, tiên hiệp...), tự động chuyển sang universal đa ngành
            if (parsed.activePresetId === 'gaming' || parsed.categories.some((c: any) => c.id === 'kiem-hiep-tien-hiep')) {
              return getDefaultCategoriesConfig('universal');
            }
            return {
              activePresetId: parsed.activePresetId || 'universal',
              categories: parsed.categories,
              searchSuggestions: Array.isArray(parsed.searchSuggestions) ? parsed.searchSuggestions : [],
              footerCategoryTitle: parsed.footerCategoryTitle || 'Chuyên Mục Hàng Đầu',
              headerCategoryTitle: parsed.headerCategoryTitle || 'Tất Cả Danh Mục',
            };
          }
        }

        // 2. Fallback kiểm tra trong wcg_admin_content_v4 nếu được lưu dạng ContentItem
        const contentSaved = localStorage.getItem('pine_admin_content_v4');
        if (contentSaved) {
          const items = JSON.parse(contentSaved);
          if (Array.isArray(items)) {
            const catItem = items.find((i: any) => i.key === 'product_categories_config');
            if (catItem && catItem.extraData && Array.isArray(catItem.extraData.categories)) {
              if (catItem.extraData.activePresetId === 'gaming' || catItem.extraData.categories.some((c: any) => c.id === 'kiem-hiep-tien-hiep')) {
                return getDefaultCategoriesConfig('universal');
              }
              return {
                activePresetId: catItem.extraData.activePresetId || 'universal',
                categories: catItem.extraData.categories,
                searchSuggestions: Array.isArray(catItem.extraData.searchSuggestions) ? catItem.extraData.searchSuggestions : [],
                footerCategoryTitle: catItem.extraData.footerCategoryTitle || 'Chuyên Mục Hàng Đầu',
                headerCategoryTitle: catItem.extraData.headerCategoryTitle || 'Tất Cả Danh Mục',
              };
            }
          }
        }
      }
    } catch {}
    return getDefaultCategoriesConfig('universal');
  }

  saveProductCategoriesConfig(config: ProductCategoriesConfig): void {
    try {
      if (typeof window !== 'undefined') {
        localStorage.setItem('pine_admin_categories_config', JSON.stringify(config));
        window.dispatchEvent(new CustomEvent('pine_admin_data_updated', {
          detail: { key: 'categories_config', config }
        }));
      }
    } catch {}
  }

  // Private Codes for logged-in user
  getPrivateCodesForEmail(email?: string): any[] {
    if (!email) return [];
    try {
      const saved = localStorage.getItem('pine_admin_private_codes_v4');
      if (saved) {
        const items = JSON.parse(saved);
        if (Array.isArray(items)) {
          return items.filter(
            (i: any) => i.memberEmail && i.memberEmail.toLowerCase() === email.toLowerCase()
          );
        }
      }
    } catch {}
    return [];
  }

  // SePay Configuration
  getSePayConfig(): {
    apiKey?: string;
    bankAccount?: string;
    accountNumber?: string;
    bankName?: string;
    paymentPrefix?: string;
    autoCreditCoreRatio?: number;
    minQrAmount?: number;
    qrOrderExpiryMinutes?: number;
  } {
    try {
      const saved = localStorage.getItem('pine_admin_sepay_v4');
      if (saved) {
        if (saved.includes('10004681879') || saved.toUpperCase().includes('SEPAY_KEY_MUSE_ACTIVE')) {
          const scrubbed = {
            apiKey: '',
            bankAccount: '',
            accountNumber: '',
            bankName: '',
            paymentPrefix: 'UM',
            autoCreditCoreRatio: 1,
            minQrAmount: 2000,
            qrOrderExpiryMinutes: 15,
            isConnected: false,
          };
          localStorage.setItem('pine_admin_sepay_v4', JSON.stringify(scrubbed));
          return scrubbed;
        }
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === 'object') {
          const acc = String(parsed.accountNumber || '').trim();
          const isDummy = !acc || acc === '0987654321' || acc === '0900000001' || acc === '0000000000';
          return {
            apiKey: parsed.apiKey || '',
            bankAccount: isDummy ? '' : String(parsed.bankAccount || parsed.accountHolder || '').trim(),
            accountNumber: isDummy ? '' : acc,
            bankName: isDummy ? '' : String(parsed.bankName || '').trim(),
            paymentPrefix: String(parsed.paymentPrefix || 'UM').trim().toUpperCase() || 'UM',
            autoCreditCoreRatio: parsed.autoCreditCoreRatio || 1,
            minQrAmount: Number(parsed.minQrAmount) > 0 ? Number(parsed.minQrAmount) : 2000,
            qrOrderExpiryMinutes: Number(parsed.qrOrderExpiryMinutes) > 0 ? Number(parsed.qrOrderExpiryMinutes) : 15,
          };
        }
      }
    } catch {}
    return {
      apiKey: '',
      bankAccount: '',
      accountNumber: '',
      bankName: '',
      paymentPrefix: 'UM',
      autoCreditCoreRatio: 1,
      minQrAmount: 2000,
      qrOrderExpiryMinutes: 15,
    };
  }

  // Check if a deposit has been confirmed by SePay for the current user
  async checkUserDepositStatus(userId: string): Promise<{ confirmed: boolean; transaction?: any; newBalance?: number }> {
    if (this.isSellerPortalRoute()) {
      return { confirmed: false };
    }
    const startEpoch = this.logoutEpoch;
    const startGen = this.sessionGeneration;
    await this.syncWithCloudflareKV();
    const cleanUserId = (userId || '').trim();
    const normUserId = cleanUserId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const currentUser = this.getCurrentUser();
    if (
      !currentUser ||
      startEpoch !== this.logoutEpoch ||
      startGen !== this.sessionGeneration ||
      (cleanUserId && currentUser.id !== cleanUserId)
    ) {
      return { confirmed: false };
    }
    const expectedUserId = currentUser.id;
    const cleanEmail = (currentUser?.email || '').trim().toLowerCase();

    try {
      const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
      if (txsRaw) {
        const txs: any[] = JSON.parse(txsRaw);
        if (Array.isArray(txs)) {
          // 1. Get ALL transactions for this user (both DEPOSIT and ORDER/PURCHASE), sorted newest first
          const parseTxTime = (s: any): number => {
            if (!s) return 0;
            const str = String(s).trim();
            const norm = str.includes('T') ? (str.endsWith('Z') ? str : str + 'Z') : str.replace(' ', 'T') + 'Z';
            const ms = Date.parse(norm);
            return isNaN(ms) ? 0 : ms;
          };

          const allUserTxs = txs
            .filter((t) => {
              if (!t || t.status !== 'COMPLETED') return false;
              const tEmail = (t.memberEmail || '').trim().toLowerCase();
              const tId = (t.memberId || '').trim();
              const normTId = tId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
              const matchesEmail = cleanEmail && tEmail && tEmail === cleanEmail;
              const matchesId =
                (cleanUserId && tId && tId === cleanUserId) ||
                (normUserId && normTId && normUserId === normTId);
              return Boolean(matchesEmail || matchesId);
            })
            .sort((a, b) => {
              const diff = parseTxTime(b.createdAt) - parseTxTime(a.createdAt);
              if (diff !== 0) return diff;
              return String(b.id || '').localeCompare(String(a.id || ''));
            });

          if (allUserTxs.length > 0 && currentUser) {
            const latestTx = allUserTxs[0];
            const latestTxBal = Number(latestTx.balanceAfter);

            // If the latest transaction overall is a DEPOSIT, check if it's a new confirmed top-up
            if (latestTx.type === 'DEPOSIT') {
              const currentBal = Number(currentUser.wallet_balance || 0);
              const txTime = parseTxTime(latestTx.createdAt);
              // Only treat as newly confirmed top-up if the deposit was made within the last 15 minutes
              const isRecent = txTime > 0 && (Date.now() - txTime) < 15 * 60 * 1000;
              const stillSame =
                startEpoch === this.logoutEpoch &&
                startGen === this.sessionGeneration &&
                this.getCurrentUser()?.id === expectedUserId;
              if (isRecent && stillSame && !isNaN(latestTxBal) && latestTxBal > currentBal) {
                currentUser.wallet_balance = latestTxBal;
                this.saveCurrentUser(currentUser);
                this.notifyListeners();
                return { confirmed: true, transaction: latestTx, newBalance: latestTxBal };
              }
            } else if (!isNaN(latestTxBal) && currentUser.wallet_balance !== latestTxBal) {
              const txTime = parseTxTime(latestTx.createdAt);
              const isRecent = txTime > 0 && (Date.now() - txTime) < 15 * 60 * 1000;
              const stillSame =
                startEpoch === this.logoutEpoch &&
                startGen === this.sessionGeneration &&
                this.getCurrentUser()?.id === expectedUserId;
              if (isRecent && stillSame) {
                currentUser.wallet_balance = latestTxBal;
                this.saveCurrentUser(currentUser);
                this.notifyListeners();
              }
            }
          }
        }
      }
    } catch {}

    return { confirmed: false };
  }

  // Get deposit transaction history for user
  getUserDepositTransactions(userId?: string, userEmail?: string): any[] {
    const u = this.getCurrentUser();
    if (!userId && !userEmail) {
      if (!u) return [];
      userId = u.id;
      userEmail = u.email;
    }
    const cleanUserId = (userId || u?.id || '').trim();
    const normUserId = cleanUserId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
    const cleanEmail = (userEmail || u?.email || '').trim().toLowerCase();
    const cleanUsername = (u?.username || '').trim().toLowerCase();

    try {
      const txsRaw = localStorage.getItem('pine_admin_transactions_v4');
      if (txsRaw) {
        const txs: any[] = JSON.parse(txsRaw);
        if (Array.isArray(txs)) {
          return txs
            .filter((t) => {
              if (!t || String(t.type || '').toUpperCase() !== 'DEPOSIT') return false;
              const tEmail = String(t.memberEmail || t.userEmail || t.email || '').trim().toLowerCase();
              const tId = String(t.memberId || t.userId || t.user_id || '').trim();
              const normTId = tId.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
              const tUsername = String(t.memberUsername || t.username || '').trim().toLowerCase();

              const matchesEmail = cleanEmail && tEmail && tEmail === cleanEmail;
              const matchesId =
                (cleanUserId && tId && tId === cleanUserId) ||
                (normUserId && normTId && normUserId === normTId);
              const matchesUser = cleanUsername && tUsername && tUsername === cleanUsername;
              return Boolean(matchesEmail || matchesId || matchesUser);
            })
            .sort((a, b) => new Date(b.createdAt || b.created_at || 0).getTime() - new Date(a.createdAt || a.created_at || 0).getTime());
        }
      }
    } catch {}
    return [];
  }

  // Refresh current user's balance from Cloudflare Edge and local transactions
  async refreshCurrentUserBalance(): Promise<number> {
    const startEpoch = this.logoutEpoch;
    const startGen = this.sessionGeneration;
    if (typeof localStorage !== 'undefined' && localStorage.getItem('pine_explicit_logout') === '1') {
      return 0;
    }
    const user = this.getCurrentUser();
    if (!user || !user.id) return 0;
    const startUserId = user.id;

    // 1. Cloudflare Edge / KV live query via /api/auth/me (only for authenticated registered members).
    // FIX: Always call /api/auth/me first for registered users — local cache may be stale after
    // a SePay webhook has updated KV on the server side but localStorage hasn't been updated yet.
    const token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      user.session_token;

    // Guest users don't have session tokens — use local balance only
    if (!token || user.id.startsWith('guest_') || user.role === 'guest') {
      return user.wallet_balance || 0;
    }

    const endpoint = '/api/auth/me';

    try {
      const res = await fetch(endpoint, {
        cache: 'no-store',
        headers: {
          'Authorization': `Bearer ${token}`,
          'Cache-Control': 'no-cache, no-store',
          'X-Member-Id': user.id || '',
          'X-Member-Email': user.email || '',
        },
        signal: AbortSignal.timeout(12000),
      });
      if (startEpoch !== this.logoutEpoch || startGen !== this.sessionGeneration || this.getCurrentUser()?.id !== startUserId) {
        return 0;
      }
      if (res.status === 403) {
        // Account banned
        this.clearUserMultiTier();
        this.notifyListeners();
        return 0;
      }

      if (res.status === 401) {
        // Phiên hết hạn / token không còn hợp lệ trên D1 -> xóa ngay token cũ để ngừng bão 401 từ /api/auth/me & /api/messages/unread-summary
        this.clearUserMultiTier();
        try {
          localStorage.removeItem('pine_auth_token');
          sessionStorage.removeItem('pine_auth_token');
        } catch {}
        this.notifyListeners();
        return 0;
      }

      if (res.ok) {
        const data = await res.json();
        const matchesUser =
          data?.success &&
          data?.user &&
          (data.user.id === user.id ||
            (user.email && data.user.email?.toLowerCase() === user.email?.toLowerCase()) ||
            (user.username && data.user.username?.toLowerCase() === user.username?.toLowerCase()));

        if (matchesUser) {
          // Chống race condition: nếu người dùng đã bấm đăng xuất hoặc đổi sang tài khoản khác trong lúc /api/auth/me đang chờ -> bỏ qua!
          const latestUser = this.getCurrentUser();
          if (
            startEpoch !== this.logoutEpoch ||
            startGen !== this.sessionGeneration ||
            !latestUser ||
            latestUser.id !== startUserId
          ) {
            return 0;
          }
          if (data.token) {
            user.session_token = data.token;
            this.persistUserMultiTier(user);
          }
          const updatedBal = Number(data.user.wallet_balance ?? data.user.balance) || 0;
          let changed = false;
          if (user.wallet_balance !== updatedBal) {
            user.wallet_balance = updatedBal;
            changed = true;
          }
          if (data.user.role && user.role !== data.user.role) {
            user.role = data.user.role;
            changed = true;
          }

            // Sync User's Private Codes from Cloudflare KV
            if (Array.isArray(data.privateCodes) && data.privateCodes.length > 0) {
              try {
                const privRaw = localStorage.getItem('pine_admin_private_codes_v4');
                let existingPriv: any[] = privRaw ? JSON.parse(privRaw) : [];
                const privMap = new Map<string, any>();
                existingPriv.forEach((p) => p?.id && privMap.set(p.id, p));
                data.privateCodes.forEach((p: any) => p?.id && privMap.set(p.id, p));
                localStorage.setItem('pine_admin_private_codes_v4', JSON.stringify(Array.from(privMap.values())));
                changed = true;
              } catch {}
            }

            // Sync User's Orders from Cloudflare D1 (Authoritative SSOT)
            if (Array.isArray(data.orders)) {
              try {
                const ordRaw = localStorage.getItem(this.ORDERS_KEY);
                let existingOrd: any[] = ordRaw ? JSON.parse(ordRaw) : [];
                const ordMap = new Map<string, any>();
                
                // First insert authoritative server orders
                data.orders.forEach((o: any) => {
                  const oKey = o?.orderCode || o?.id;
                  if (oKey) {
                    ordMap.set(oKey, {
                      id: oKey,
                      product_id: o.productId || o.utilityId || o.id,
                      product_title: o.productTitle || o.title,
                      game_name: o.gameName || 'Hệ thống',
                      amount: o.amount,
                      quantity: o.quantity || 1,
                      unit_price: o.unitPrice || o.amount,
                      code_content: Array.isArray(o.deliveredCodes) ? o.deliveredCodes.join('\n') : (o.deliveredCodes || ''),
                      code_items: Array.isArray(o.deliveredCodes) ? o.deliveredCodes : [o.deliveredCodes].filter(Boolean),
                      status: (o.status || 'COMPLETED').toLowerCase(),
                      created_at: o.createdAt || new Date().toISOString(),
                      payment_method: 'wallet',
                    });
                  }
                });

                // Then keep any fresh local orders placed in this session not yet in server list
                existingOrd.forEach((o) => {
                  const oKey = o?.id || o?.orderCode;
                  if (oKey && !ordMap.has(oKey)) {
                    ordMap.set(oKey, o);
                  }
                });

                const finalOrders = Array.from(ordMap.values()).sort(
                  (a, b) => new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime()
                );
                localStorage.setItem(this.ORDERS_KEY, JSON.stringify(finalOrders));
                changed = true;
              } catch {}
            }

            // Sync User's Wallet Transactions from Cloudflare KV
            if (Array.isArray(data.transactions) && data.transactions.length > 0) {
              try {
                const txRaw = localStorage.getItem('pine_admin_transactions_v4');
                let existingTx: any[] = txRaw ? JSON.parse(txRaw) : [];
                const txMap = new Map<string, any>();
                existingTx.forEach((t) => t?.id && txMap.set(t.id, t));
                data.transactions.forEach((t: any) => t?.id && txMap.set(t.id, t));
                const mergedTxs = Array.from(txMap.values()).sort(
                  (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime()
                );
                localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(mergedTxs));
                changed = true;
              } catch {}
            }

            // Sync User's Giveaway Claims from Cloudflare D1
            if (Array.isArray(data.giveawayClaims) && data.giveawayClaims.length > 0) {
              try {
                const claimRaw = localStorage.getItem(this.CLAIMED_CODES_KEY);
                let existingClaims: any[] = claimRaw ? JSON.parse(claimRaw) : [];
                const claimMap = new Map<string, any>();
                
                const getClaimUniqueKey = (c: any) => {
                  if (!c) return '';
                  const campId = String(c.campaign_id || '').trim();
                  const codeVal = String(c.code_value || '').trim().toUpperCase();
                  if (campId && codeVal) return `${campId}_${codeVal}`;
                  return c.id ? String(c.id).trim() : '';
                };

                existingClaims.forEach((c) => {
                  const key = getClaimUniqueKey(c);
                  if (key) claimMap.set(key, c);
                });

                data.giveawayClaims.forEach((c: any) => {
                  const key = getClaimUniqueKey(c);
                  if (key) {
                    const existing = claimMap.get(key);
                    claimMap.set(key, {
                      id: c.id || existing?.id || `claim_${Date.now()}`,
                      campaign_id: c.campaign_id || existing?.campaign_id,
                      game_name: c.game_name || existing?.game_name || 'Sự Kiện',
                      game_slug: c.game_slug || existing?.game_slug || '',
                      game_icon_url: c.game_icon_url || existing?.game_icon_url || '',
                      code_value: c.code_value || existing?.code_value,
                      rewards: c.rewards || existing?.rewards || 'Quà tặng sự kiện',
                      claimed_at: c.claimed_at || existing?.claimed_at || new Date().toISOString(),
                    });
                  }
                });

                const mergedClaims = Array.from(claimMap.values()).sort(
                  (a, b) => new Date(b.claimed_at || 0).getTime() - new Date(a.claimed_at || 0).getTime()
                );
                localStorage.setItem(this.CLAIMED_CODES_KEY, JSON.stringify(mergedClaims));
                changed = true;
              } catch {}
            }

            if (changed) {
              const finalActive = this.getCurrentUser();
              if (
                startEpoch === this.logoutEpoch &&
                startGen === this.sessionGeneration &&
                finalActive &&
                finalActive.id === startUserId
              ) {
                this.saveCurrentUser(user);
                this.notifyListeners();
              }
            }
            return updatedBal;
          }
        }
      } catch {}

    // 2. Never fallback to checkUserDepositStatus for registered users with a token
    // Server-authoritative balance via /api/auth/me is the single source of truth.
    // checkUserDepositStatus only reads top-up transactions which would incorrectly overwrite reduced balances.
    if (!token) {
      const checkRes = await this.checkUserDepositStatus(user.id);
      if (checkRes.confirmed && checkRes.newBalance !== undefined) {
        return checkRes.newBalance;
      }
    }

    return user.wallet_balance || 0;
  }

  private getLocalVotes(): Record<string, { up: number; down: number }> {
    try {
      const data = localStorage.getItem(this.VOTES_KEY);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  }

  private getLocalCustomCodes(): Record<string, GiftCode[]> {
    try {
      const data = localStorage.getItem(this.CUSTOM_CODES_KEY);
      return data ? JSON.parse(data) : {};
    } catch {
      return {};
    }
  }

  public applyFullStateSnapshot(snapshot: any): void {
    if (!snapshot || typeof snapshot !== 'object') return;
    try {
      if (Array.isArray(snapshot.storeProducts)) {
        localStorage.setItem(this.STORE_PRODUCTS_KEY, JSON.stringify(snapshot.storeProducts));
        localStorage.setItem('pine_admin_store_products_v4', JSON.stringify(snapshot.storeProducts));
      }
      if (Array.isArray(snapshot.utilities)) {
        localStorage.setItem(this.UTILITIES_KEY, JSON.stringify(snapshot.utilities));
        localStorage.setItem('pine_admin_utilities_v4', JSON.stringify(snapshot.utilities));
      }
      if (Array.isArray(snapshot.deletedStoreProducts)) {
        localStorage.setItem('pine_deleted_store_products', JSON.stringify(snapshot.deletedStoreProducts));
      }
      if (Array.isArray(snapshot.deletedUtilities)) {
        localStorage.setItem('pine_deleted_utilities', JSON.stringify(snapshot.deletedUtilities));
      }
      if (Array.isArray(snapshot.games) && snapshot.games.length > 0) {
        localStorage.setItem('pine_admin_games_v5', JSON.stringify(snapshot.games));
      }
      if (Array.isArray(snapshot.freeCodes) && snapshot.freeCodes.length > 0) {
        try {
          const codesStr = JSON.stringify(snapshot.freeCodes);
          if (codesStr.length <= 1.5 * 1024 * 1024) {
            localStorage.setItem('pine_admin_free_codes_v5', codesStr);
          }
        } catch {}
      }
      if (Array.isArray(snapshot.customFreeCodes)) {
        localStorage.setItem('pine_admin_custom_free_codes_v1', JSON.stringify(snapshot.customFreeCodes));
      }
      if (Array.isArray(snapshot.deletedFreeCodes)) {
        localStorage.setItem('pine_deleted_free_codes', JSON.stringify(snapshot.deletedFreeCodes));
      }
      if (Array.isArray(snapshot.giveaways)) {
        localStorage.setItem(this.GIVEAWAYS_KEY, JSON.stringify(snapshot.giveaways));
        localStorage.setItem('pine_admin_giveaways_v4', JSON.stringify(snapshot.giveaways));
      }
      if (Array.isArray(snapshot.content) && snapshot.content.length > 0) {
        localStorage.setItem('pine_admin_content_v4', JSON.stringify(snapshot.content));
      }
      if (Array.isArray(snapshot.inventory)) {
        localStorage.setItem('pine_admin_inventory_v4', JSON.stringify(snapshot.inventory));
      }
      if (snapshot.sepay && typeof snapshot.sepay === 'object') {
        localStorage.setItem('pine_admin_sepay_v4', JSON.stringify(snapshot.sepay));
      }
      if (Array.isArray(snapshot.orders)) {
        localStorage.setItem('pine_admin_orders_v4', JSON.stringify(snapshot.orders));
        const currentUser = this.getCurrentUser();
        if (currentUser) {
          const myOrders = snapshot.orders.filter(
            (o: any) =>
              (o.memberId && o.memberId === currentUser.id) ||
              (o.buyerEmail && currentUser.email && o.buyerEmail.toLowerCase() === currentUser.email.toLowerCase())
          );
          if (myOrders.length > 0) {
            localStorage.setItem(this.ORDERS_KEY, JSON.stringify(myOrders));
          }
        }
      }
      if (Array.isArray(snapshot.transactions)) {
        localStorage.setItem('pine_admin_transactions_v4', JSON.stringify(snapshot.transactions));
      }
      if (Array.isArray(snapshot.members)) {
        localStorage.setItem('pine_admin_members_v4', JSON.stringify(snapshot.members));
      }
      if (snapshot.marketingConfig && typeof snapshot.marketingConfig === 'object') {
        localStorage.setItem('pine_marketing_config_v1', JSON.stringify(snapshot.marketingConfig));
        window.dispatchEvent(new CustomEvent('pine_marketing_config_updated', { detail: snapshot.marketingConfig }));
      }
      if (Array.isArray(snapshot.storeCategories)) {
        localStorage.setItem('pine_admin_store_categories_v1', JSON.stringify(snapshot.storeCategories));
      }
      if (Array.isArray(snapshot.utilityCategories)) {
        localStorage.setItem('pine_admin_utility_categories_v1', JSON.stringify(snapshot.utilityCategories));
      }
      if (Array.isArray(snapshot.newsArticles)) {
        let deletedSet = new Set<string>(['sp_idle-cat-gunner_mw5yrnka']);
        try {
          const delRaw = localStorage.getItem('pine_deleted_news_articles_v1');
          if (delRaw) {
            const p = JSON.parse(delRaw);
            if (Array.isArray(p)) deletedSet = new Set(p.map(String));
          }
        } catch {}
        const cleanArticles = snapshot.newsArticles.filter(
          (a: any) => !deletedSet.has(a.id) && !deletedSet.has(a.slug)
        );
        localStorage.setItem('pine_news_articles_v1', JSON.stringify(cleanArticles));
        newsService.applyServerSnapshot(cleanArticles, snapshot.newsAutoSources, snapshot.newsScheduleConfig);
        window.dispatchEvent(new CustomEvent('pine_news_updated', { detail: cleanArticles }));
      }

      localStorage.setItem('pine_store_initialized', 'true');
      console.log('[DataService] Applied full state snapshot successfully');
      this.reload();
      this.notifyListeners();
    } catch (e) {
      console.error('Error applying snapshot:', e);
    }
  }

  async verifyEmail(code?: string, action?: string): Promise<{ success: boolean; message: string; email_verified?: boolean; maskedEmail?: string }> {
    const user = this.getCurrentUser();
    if (!user) {
      return { success: false, message: 'Vui lòng đăng nhập trước khi xác minh email.' };
    }

    const token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      user.session_token ||
      '';

    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) headers['Authorization'] = 'Bearer ' + token;

    const payload: any = {};
    if (code) payload.code = code;
    if (action) payload.action = action;

    try {
      const res = await fetch('/api/auth/verify-email', {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data.success) {
        if (data.email_verified) {
          const updatedUser: UserProfile = {
            ...user,
            email_verified: true,
            email_verified_at: data.email_verified_at || new Date().toISOString(),
          };
          this.saveCurrentUser(updatedUser);
        }
        return {
          success: true,
          message: data.message || 'Xác minh email thành công!',
          email_verified: !!data.email_verified,
          maskedEmail: data.maskedEmail,
        };
      }
      return {
        success: false,
        message: data.message || 'Không thể xác minh email. Vui lòng thử lại sau.',
      };
    } catch (e: any) {
      return {
        success: false,
        message: 'Lỗi kết nối khi xác minh email: ' + (e?.message || 'Không xác định'),
      };
    }
  }

  // ==================== TENANT LEADS & PLATFORM SOLUTIONS ====================
  getTenantLeads(): TenantLeadRecord[] {
    const STORAGE_KEY = 'tenant_leads_records';
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed) && parsed.length > 0) {
            return parsed;
          }
        }
      }
    } catch (e) {
      console.warn('Failed to read tenant leads from localStorage:', e);
    }

    // Default sample leads for initial showcase (strictly synthetic dummy data)
    const defaultLeads: TenantLeadRecord[] = [
      {
        id: 'LEAD-20261116-001',
        full_name: 'Khách Hàng Mẫu 1 (Demo)',
        phone: '0900000001',
        email: 'sample.lead1@example.com',
        shop_name: 'Demo Fashion Store',
        industry: 'fashion',
        plan_type: 'rental_business',
        expected_domain: 'sample-fashion.example.com',
        budget_range: 'Dưới 10 triệu',
        note: 'Muốn mở shop thời trang tích hợp giao hàng GHTK và thanh toán QR tự động.',
        status: 'NEW',
        admin_notes: 'Khách quan tâm gói Thuê Chuyên Nghiệp 790k/tháng, hẹn gọi lại lúc 14h.',
        created_at: new Date(Date.now() - 3600000 * 5).toISOString(),
      },
      {
        id: 'LEAD-20261115-002',
        full_name: 'Khách Hàng Mẫu 2 (Demo)',
        phone: '0900000002',
        email: 'sample.lead2@example.com',
        shop_name: 'Demo Cosmetics Shop',
        industry: 'beauty',
        plan_type: 'buyout_full',
        expected_domain: 'sample-beauty.example.com',
        budget_range: '15 - 25 triệu',
        note: 'Cần mua đứt mã nguồn để tự host và quản lý độc lập cho chuỗi 3 cửa hàng mỹ phẩm.',
        status: 'QUALIFIED',
        admin_notes: 'Đã tư vấn qua Zalo, khách đồng ý gói Mua Đứt 15 triệu, đang chuẩn bị hợp đồng bàn giao.',
        created_at: new Date(Date.now() - 3600000 * 28).toISOString(),
      },
      {
        id: 'LEAD-20261114-003',
        full_name: 'Khách Hàng Mẫu 3 (Demo)',
        phone: '0900000003',
        email: 'sample.lead3@example.com',
        shop_name: 'Demo Gaming Gear',
        industry: 'tech',
        plan_type: 'rental_starter',
        expected_domain: 'sample-gaming.example.com',
        budget_range: 'Dưới 5 triệu',
        note: 'Shop bán phụ kiện gaming và acc game, cần giao code số tự động 0s.',
        status: 'CLOSED_WON',
        admin_notes: 'Đã thanh toán cọc 6 tháng gói Khởi Nghiệp, đã bàn giao tên miền và link admin.',
        created_at: new Date(Date.now() - 3600000 * 72).toISOString(),
      },
    ];

    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(defaultLeads));
      }
    } catch {}

    return defaultLeads;
  }

  async submitTenantLead(leadInput: Omit<TenantLeadRecord, 'id' | 'status' | 'created_at'>): Promise<{
    success: boolean;
    lead: TenantLeadRecord;
    message?: string;
  }> {
    const STORAGE_KEY = 'tenant_leads_records';
    const newLead: TenantLeadRecord = {
      id: `LEAD-${Date.now()}-${Math.random().toString(36).substring(2, 6).toUpperCase()}`,
      ...leadInput,
      status: 'NEW',
      created_at: new Date().toISOString(),
    };

    try {
      const currentLeads = this.getTenantLeads();
      const updatedLeads = [newLead, ...currentLeads];
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(updatedLeads));
        window.dispatchEvent(new CustomEvent('tenant_leads_updated', { detail: { lead: newLead } }));
      }

      // Try sending to Cloudflare worker endpoint if available
      try {
        await fetch('/api/tenant-leads', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(newLead),
        }).catch(() => {});
      } catch {}

      return {
        success: true,
        lead: newLead,
        message: 'Đăng ký tư vấn thành công! Chuyên viên sẽ liên hệ với bạn trong vòng 15 phút qua Zalo/SĐT.',
      };
    } catch (e: any) {
      return {
        success: false,
        lead: newLead,
        message: 'Lỗi lưu thông tin: ' + (e?.message || 'Không xác định'),
      };
    }
  }

  updateTenantLeadStatus(id: string, status: string, adminNotes?: string): boolean {
    const STORAGE_KEY = 'tenant_leads_records';
    try {
      const leads = this.getTenantLeads();
      const idx = leads.findIndex((l) => l.id === id);
      if (idx !== -1) {
        leads[idx].status = status;
        if (adminNotes !== undefined) {
          leads[idx].admin_notes = adminNotes;
        }
        if (typeof window !== 'undefined' && window.localStorage) {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(leads));
          window.dispatchEvent(new CustomEvent('tenant_leads_updated', { detail: { updatedId: id } }));
        }
        return true;
      }
    } catch (e) {
      console.error('Error updating tenant lead:', e);
    }
    return false;
  }

  deleteTenantLead(id: string): boolean {
    const STORAGE_KEY = 'tenant_leads_records';
    try {
      const leads = this.getTenantLeads();
      const filtered = leads.filter((l) => l.id !== id);
      if (typeof window !== 'undefined' && window.localStorage) {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(filtered));
        window.dispatchEvent(new CustomEvent('tenant_leads_updated', { detail: { deletedId: id } }));
      }
      return true;
    } catch (e) {
      console.error('Error deleting tenant lead:', e);
    }
    return false;
  }
}

export const dataService = new DataService();
