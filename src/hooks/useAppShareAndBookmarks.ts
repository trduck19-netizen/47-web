import { useCallback, type Dispatch, type MouseEvent, type SetStateAction } from 'react';
import { dataService } from '../services/dataService';
import { authService } from '../services/authService';
import { broadcastCrossTabEvent } from '../utils/crossTabSync';
import { persistStorefrontTheme } from '../utils/storefrontTheme';
import {
  buildGiveawaySharePayload,
  buildProductSharePayload,
  buildUtilitySharePayload,
  type SharePayload,
} from '../utils/appRoutingHelpers';
import type { GameItem, GiveawayCampaign, StoreProduct, UserProfile, UtilityProduct } from '../types/game';

export interface UseAppShareAndBookmarksParams {
  allGamesList: GameItem[];
  setBookmarks: Dispatch<SetStateAction<string[]>>;
  setSharePayload: Dispatch<SetStateAction<SharePayload | null>>;
  isDarkMode: boolean;
  setIsDarkMode: Dispatch<SetStateAction<boolean>>;
  setCurrentUser: Dispatch<SetStateAction<UserProfile | null>>;
  showToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  t: (key: string, params?: Record<string, any>) => string;
  language: string;
}

export interface UseAppShareAndBookmarksResult {
  handleToggleBookmark: (gameId: string, e?: MouseEvent) => void;
  handleClearAllBookmarks: () => void;
  handleOpenShareGiveaway: (campaign: GiveawayCampaign, e?: MouseEvent) => void;
  handleOpenShareProduct: (product: StoreProduct, e?: MouseEvent) => void;
  handleOpenShareUtility: (utility: UtilityProduct, e?: MouseEvent) => void;
  handleToggleTheme: () => void;
  handleLogout: () => void;
}

/**
 * Encapsulates bookmarking, universal share modal payloads, storefront theme toggling,
 * and cross-tab session logout handlers for App.
 */
export function useAppShareAndBookmarks({
  allGamesList,
  setBookmarks,
  setSharePayload,
  isDarkMode,
  setIsDarkMode,
  setCurrentUser,
  showToast,
  t,
  language,
}: UseAppShareAndBookmarksParams): UseAppShareAndBookmarksResult {
  const handleToggleBookmark = useCallback(
    (gameId: string, e?: MouseEvent) => {
      if (e) e.stopPropagation();
      const res = dataService.toggleBookmark(gameId);
      setBookmarks(res.bookmarks);
      showToast(
        res.isBookmarked ? t('toast.bookmarkAdded') : t('toast.bookmarkRemoved'),
        undefined,
        res.isBookmarked ? 'success' : 'info'
      );
    },
    [setBookmarks, showToast, t]
  );

  const handleClearAllBookmarks = useCallback(() => {
    localStorage.removeItem('pine_bookmarks');
    setBookmarks([]);
    showToast(t('toast.bookmarksCleared'), undefined, 'info');
  }, [setBookmarks, showToast, t]);

  const handleOpenShareGiveaway = useCallback(
    (campaign: GiveawayCampaign, e?: MouseEvent) => {
      if (e) e.stopPropagation();
      setSharePayload(buildGiveawaySharePayload(campaign, allGamesList, language));
    },
    [allGamesList, language, setSharePayload]
  );

  const handleOpenShareProduct = useCallback(
    (product: StoreProduct, e?: MouseEvent) => {
      if (e) e.stopPropagation();
      setSharePayload(buildProductSharePayload(product, allGamesList, language));
    },
    [allGamesList, language, setSharePayload]
  );

  const handleOpenShareUtility = useCallback(
    (utility: UtilityProduct, e?: MouseEvent) => {
      if (e) e.stopPropagation();
      setSharePayload(buildUtilitySharePayload(utility, language));
    },
    [language, setSharePayload]
  );

  const handleToggleTheme = useCallback(() => {
    const next = !isDarkMode;
    setIsDarkMode(next);
    persistStorefrontTheme(next ? 'dark' : 'light');
  }, [isDarkMode, setIsDarkMode]);

  const handleLogout = useCallback(() => {
    authService.logout();
    setCurrentUser(null);
    broadcastCrossTabEvent('AUTH_LOGOUT');
    showToast(t('sellerPortal.toast.loggedOut'), undefined, 'info');
  }, [setCurrentUser, showToast, t]);

  return {
    handleToggleBookmark,
    handleClearAllBookmarks,
    handleOpenShareGiveaway,
    handleOpenShareProduct,
    handleOpenShareUtility,
    handleToggleTheme,
    handleLogout,
  };
}
