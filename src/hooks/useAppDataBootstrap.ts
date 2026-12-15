import { useEffect, useRef, type Dispatch, type SetStateAction } from 'react';
import { dataService } from '../services/dataService';
import { cartService } from '../services/cartService';
import { homepageSectionsService } from '../services/homepageSectionsService';
import { BRAND_UPDATED_EVENT, getActivePlatformWalletEnabled } from '../utils/brandRuntime';
import { subscribeCrossTabEvents } from '../utils/crossTabSync';
import { balancePollerGate } from '../utils/pollerBackoff';
import { isSellerPortalPathname } from '../components/seller/sellerPortalTheme';
import type { QuickChatIntent } from './useAdaptiveMessaging';
import type { MallSubView } from '../components/mall/UniversalMallView';
import type { GameItem, UpcomingGame, UserProfile } from '../types/game';
import { withLangPrefix } from '../utils/appRoutingHelpers';

type WebsiteBrandingState = ReturnType<typeof dataService.getWebsiteBranding>;

export interface UseAppDataBootstrapParams {
  currentUser: UserProfile | null;
  language: string;
  onResolveInitialRoute: () => Promise<void>;
  onUpdateUser: (usr: UserProfile, options?: { broadcast?: boolean }) => void;
  onSetCurrentUser: Dispatch<SetStateAction<UserProfile | null>>;
  onSetBranding: Dispatch<SetStateAction<WebsiteBrandingState>>;
  onSetAllGamesList: Dispatch<SetStateAction<GameItem[]>>;
  onSetBookmarks: Dispatch<SetStateAction<string[]>>;
  onSetUpcomingGames: Dispatch<SetStateAction<UpcomingGame[]>>;
  onSetBookmarkedGamesList: Dispatch<SetStateAction<GameItem[]>>;
  onSetIsFloatingEnabled: Dispatch<SetStateAction<boolean>>;
  onSetIsInitialLoadDone: Dispatch<SetStateAction<boolean>>;
  onSetIsAuthModalOpen: Dispatch<SetStateAction<boolean>>;
  onSetPendingQuickChatIntent: Dispatch<SetStateAction<QuickChatIntent | null>>;
  onSetIsQuickChatOpen: Dispatch<SetStateAction<boolean>>;
  onSetInitialMessageIntent: Dispatch<SetStateAction<QuickChatIntent | null>>;
  onSetCurrentTab: Dispatch<SetStateAction<'admin' | 'seller' | 'mall'>>;
  onSetMallSubView: Dispatch<SetStateAction<MallSubView>>;
  showToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  t: (key: string, params?: Record<string, any>) => string;
}

/**
 * Orchestrates initial storefront/portal bootstrap, cross-tab/StorageEvent sync,
 * visibility-aware user balance reconciliation, and global window event listeners.
 */
export function useAppDataBootstrap({
  currentUser,
  language,
  onResolveInitialRoute,
  onUpdateUser,
  onSetCurrentUser,
  onSetBranding,
  onSetAllGamesList,
  onSetBookmarks,
  onSetUpcomingGames,
  onSetBookmarkedGamesList,
  onSetIsFloatingEnabled,
  onSetIsInitialLoadDone,
  onSetIsAuthModalOpen,
  onSetPendingQuickChatIntent,
  onSetIsQuickChatOpen,
  onSetInitialMessageIntent,
  onSetCurrentTab,
  onSetMallSubView,
  showToast,
  t,
}: UseAppDataBootstrapParams): void {
  const onResolveInitialRouteRef = useRef(onResolveInitialRoute);
  onResolveInitialRouteRef.current = onResolveInitialRoute;

  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;

  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    const unsub = homepageSectionsService.subscribe(() => {
      onSetIsFloatingEnabled(homepageSectionsService.isSectionEnabled('floating_notification'));
    });
    return unsub;
  }, [onSetIsFloatingEnabled]);

  useEffect(() => {
    const onOpenQuickChat = (ev: Event) => {
      const detail = (ev as CustomEvent<QuickChatIntent>)?.detail || {};
      if (!dataService.getCurrentUser()) {
        onSetIsAuthModalOpen(true);
        return;
      }
      if (detail.openFullPage) {
        onSetInitialMessageIntent(detail);
        onSetCurrentTab('mall');
        onSetMallSubView('messages');
        const target = withLangPrefix('/messages', language);
        if (window.location.pathname !== target) {
          window.history.pushState(null, '', target);
        }
        return;
      }
      onSetPendingQuickChatIntent(detail);
      onSetIsQuickChatOpen(true);
    };
    window.addEventListener('pine_open_quick_chat', onOpenQuickChat);
    return () => window.removeEventListener('pine_open_quick_chat', onOpenQuickChat);
  }, [
    language,
    onSetCurrentTab,
    onSetInitialMessageIntent,
    onSetIsAuthModalOpen,
    onSetIsQuickChatOpen,
    onSetMallSubView,
    onSetPendingQuickChatIntent,
  ]);

  // Capture referral tracking parameters (?ref=... or ?invite=...) on mount
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const params = new URLSearchParams(window.location.search);
      const ref = params.get('ref') || params.get('invite');
      if (ref) {
        localStorage.setItem('pine_referrer_id', ref);
      }
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    cartService
      .setActiveAccountDurable(currentUser?.id ?? null, currentUser?.session_token)
      .then(() => {
        if (!cancelled && currentUser?.id) {
          return cartService.syncWithServer({
            memberId: currentUser.id,
            token: currentUser.session_token,
          });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [currentUser?.id, currentUser?.session_token]);

  // Real-time listener for user state updates across components, tabs and storage events
  useEffect(() => {
    const handleUserUpdate = (e: Event) => {
      const customEv = e as CustomEvent<UserProfile | null | undefined>;
      const u = customEv?.detail !== undefined ? customEv.detail : dataService.getCurrentUser();
      if (u) {
        onUpdateUser(u, { broadcast: false });
      } else {
        onSetCurrentUser(null);
      }
    };
    window.addEventListener('pine_user_updated', handleUserUpdate);
    const unsubscribeCrossTab = subscribeCrossTabEvents((ev) => {
      if (ev.type === 'AUTH_LOGOUT') {
        dataService.clearUserMultiTier({ keepExplicitLogout: true });
        onSetCurrentUser(null);
        return;
      }
      if (ev.type === 'AUTH_UPDATED' || ev.type === 'WALLET_UPDATED') {
        if (ev.type === 'AUTH_UPDATED') {
          dataService.bumpSessionGeneration();
        }
        const syncedLocalUser = dataService.getCurrentUser();
        if (syncedLocalUser) {
          onUpdateUser(syncedLocalUser, { broadcast: false });
        } else if (ev.type === 'AUTH_UPDATED') {
          onSetCurrentUser(null);
        }
        if (typeof window !== 'undefined' && isSellerPortalPathname(window.location.pathname.toLowerCase())) {
          return;
        }
        const expectedId = syncedLocalUser?.id;
        dataService
          .refreshCurrentUserBalance()
          .then(() => {
            const fresh = dataService.getCurrentUser();
            if (fresh && (!expectedId || fresh.id === expectedId)) {
              onUpdateUser(fresh, { broadcast: false });
            }
          })
          .catch(() => {});
      }
    });
    return () => {
      window.removeEventListener('pine_user_updated', handleUserUpdate);
      unsubscribeCrossTab();
    };
  }, [onSetCurrentUser, onUpdateUser]);

  // Global listener for floating toast events (from components/cards)
  useEffect(() => {
    const handleCustomToast = (e: Event) => {
      const customEv = e as CustomEvent<{
        title?: string;
        message?: string;
        type?: 'success' | 'error' | 'info';
      }>;
      const { title, message, type } = customEv.detail || {};
      if (title) {
        showToastRef.current(title, message, type || 'success');
      }
    };
    window.addEventListener('pine_show_toast', handleCustomToast);
    return () => window.removeEventListener('pine_show_toast', handleCustomToast);
  }, []);

  // Initial Load & Cross-Origin Snapshot Listener
  useEffect(() => {
    const loadInitialData = async () => {
      await onResolveInitialRouteRef.current();
      onSetIsInitialLoadDone(true);

      const bmarks = dataService.getBookmarks();
      onSetBookmarks(bmarks);
      const isSellerRoute = isSellerPortalPathname(
        typeof window !== 'undefined' ? window.location.pathname.toLowerCase() : ''
      );
      if (isSellerRoute) {
        return;
      }
      dataService.getBookmarkedGames(bmarks).then((bList) => onSetBookmarkedGamesList(bList));
      dataService.getUpcomingGames().then((uList) => {
        if (uList && uList.length > 0) onSetUpcomingGames(uList);
      });
      dataService.syncBrandingAndContentOnly().then(() => {
        onSetBranding(dataService.getWebsiteBranding());
      });

      const pCfg = dataService.getPaginationConfig();
      const res = await dataService.queryGames(
        { search: '', category: 'all', tag: 'all', sortBy: 'release_date', sortOrder: 'desc' },
        1,
        Math.max(pCfg.pageSize || 24, 100),
        bmarks
      );
      onSetAllGamesList(res.items);
    };
    void loadInitialData();

    const ALLOWED_ADMIN_ORIGINS = [
      window.location.origin,
      'https://admin-universal-mall.pages.dev',
      'http://localhost:5173',
      'http://localhost:3000',
      'http://localhost:8788',
      'http://127.0.0.1:5173',
    ];

    const handleCrossMessage = (event: MessageEvent) => {
      if (!ALLOWED_ADMIN_ORIGINS.includes(event.origin)) {
        return;
      }
      if (event.data?.type === 'WCG_TRANSFER_FULL_STATE' && event.data.payload) {
        dataService.applyFullStateSnapshot(event.data.payload);
        showToastRef.current(tRef.current('toast.adminSyncSuccess'), undefined, 'success');
      }
    };
    window.addEventListener('message', handleCrossMessage);

    return () => {
      window.removeEventListener('message', handleCrossMessage);
    };
  }, [
    onSetAllGamesList,
    onSetBookmarkedGamesList,
    onSetBookmarks,
    onSetBranding,
    onSetIsInitialLoadDone,
    onSetUpcomingGames,
  ]);

  // Real-time Data Sync Subscription (Reflect Admin updates instantly without CPU loops)
  useEffect(() => {
    const unsubscribe = dataService.subscribe(async () => {
      const newBranding = dataService.getWebsiteBranding();
      onSetBranding((prev) => {
        if (
          prev.logoUrl === newBranding.logoUrl &&
          prev.avatarUrl === newBranding.avatarUrl &&
          prev.siteTitle === newBranding.siteTitle &&
          prev.backgroundUrl === newBranding.backgroundUrl
        ) {
          return prev;
        }
        return newBranding;
      });

      const syncedGames = dataService.getGames();
      if (syncedGames && syncedGames.length > 0) {
        onSetAllGamesList(syncedGames);
      }

      const u = dataService.getCurrentUser();
      onSetCurrentUser((prev) => {
        if (!prev && !u) return null;
        if (!prev && u) return u;
        if (prev && !u) return null;
        if (prev && u) {
          if (
            prev.wallet_balance !== u.wallet_balance ||
            prev.id !== u.id ||
            prev.role !== u.role ||
            prev.displayName !== u.displayName ||
            prev.email !== u.email ||
            prev.session_token !== u.session_token
          ) {
            return u;
          }
          return prev;
        }
        return prev;
      });
    });
    return () => unsubscribe();
  }, [onSetAllGamesList, onSetBranding, onSetCurrentUser]);

  // Gentle Event-Driven User Balance Refresh (Mount once + Event + Jittered 90s when wallet enabled)
  useEffect(() => {
    const syncUser = (forceRefresh: boolean = false, isFocusEvent: boolean = false) => {
      if (document.visibilityState !== 'visible') return;
      if (typeof window !== 'undefined' && isSellerPortalPathname(window.location.pathname.toLowerCase())) {
        return;
      }
      if (!balancePollerGate.canRun({ force: forceRefresh, isFocusEvent })) {
        return;
      }
      balancePollerGate.markRun();
      dataService.refreshCurrentUserBalance().then(() => {
        const u = dataService.getCurrentUser();
        onSetCurrentUser((prev) => {
          if (!prev && !u) return null;
          if (!prev && u) return u;
          if (prev && !u) return null;
          if (prev && u) {
            if (
              prev.wallet_balance !== u.wallet_balance ||
              prev.id !== u.id ||
              prev.role !== u.role ||
              prev.email !== u.email ||
              prev.displayName !== u.displayName ||
              prev.session_token !== u.session_token
            ) {
              return u;
            }
            return prev;
          }
          return prev;
        });
      });
    };

    syncUser(true, false);

    let balanceTimer: ReturnType<typeof setTimeout> | null = null;
    let isDisposed = false;
    const clearBalanceTimer = () => {
      if (balanceTimer) {
        clearTimeout(balanceTimer);
        balanceTimer = null;
      }
    };
    const scheduleNextBalancePoll = () => {
      if (isDisposed || !getActivePlatformWalletEnabled()) {
        clearBalanceTimer();
        return;
      }
      clearBalanceTimer();
      balanceTimer = setTimeout(() => {
        if (!isDisposed && getActivePlatformWalletEnabled()) {
          syncUser(false, false);
          scheduleNextBalancePoll();
        } else {
          clearBalanceTimer();
        }
      }, balancePollerGate.getNextDelayMs());
    };

    if (getActivePlatformWalletEnabled()) {
      scheduleNextBalancePoll();
    }

    const onBrandUpdated = () => {
      if (getActivePlatformWalletEnabled()) {
        if (!balanceTimer) scheduleNextBalancePoll();
      } else {
        clearBalanceTimer();
      }
    };
    const onWindowFocus = () => syncUser(false, true);
    const onVisibilityChange = () => syncUser(false, true);

    window.addEventListener('focus', onWindowFocus);
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener(BRAND_UPDATED_EVENT, onBrandUpdated);

    return () => {
      isDisposed = true;
      clearBalanceTimer();
      window.removeEventListener('focus', onWindowFocus);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener(BRAND_UPDATED_EVENT, onBrandUpdated);
    };
  }, [onSetCurrentUser]);

  // Real-time listener for CMS content changes (Events, Storage & BroadcastChannel)
  useEffect(() => {
    const handleContentUpdate = () => {
      onSetBranding(dataService.getWebsiteBranding());
    };
    window.addEventListener('pine_admin_content_updated', handleContentUpdate);
    window.addEventListener('pine_admin_data_updated', handleContentUpdate);
    window.addEventListener(BRAND_UPDATED_EVENT, handleContentUpdate);

    const handleStorageChange = (e: StorageEvent) => {
      if (e.key && e.key.startsWith('pine_admin_content')) {
        handleContentUpdate();
      }
    };
    window.addEventListener('storage', handleStorageChange);

    let bc: BroadcastChannel | null = null;
    if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
      try {
        bc = new BroadcastChannel('pine_data_sync');
        bc.onmessage = (event) => {
          const type = event.data?.type || event.data?.key || '';
          if (!type || (typeof type === 'string' && (type.includes('content') || type.includes('branding')))) {
            handleContentUpdate();
          }
        };
      } catch {}
    }

    return () => {
      window.removeEventListener('pine_admin_content_updated', handleContentUpdate);
      window.removeEventListener('pine_admin_data_updated', handleContentUpdate);
      window.removeEventListener(BRAND_UPDATED_EVENT, handleContentUpdate);
      window.removeEventListener('storage', handleStorageChange);
      if (bc) bc.close();
    };
  }, [onSetBranding]);
}
