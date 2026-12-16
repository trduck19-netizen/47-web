import React, { Suspense } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { mapLegacyTabToMallSubView, withLangPrefix, type SharePayload } from '../../utils/appRoutingHelpers';
import { useLanguage } from '../../context/LanguageContext';
import { dataService } from '../../services/dataService';
import type { QuickChatIntent } from '../../hooks/useAdaptiveMessaging';
import type { GameItem, UpcomingGame, UserProfile } from '../../types/game';
import type { MallSubView } from '../mall/UniversalMallView';

const QuickChatWidget = lazyWithRetry(() => import('../chat/QuickChatWidget'));
const FloatingAnnouncement = lazyWithRetry(() =>
  import('../FloatingAnnouncement').then((m) => ({ default: m.FloatingAnnouncement }))
);
const MarketingNotificationToast = lazyWithRetry(() =>
  import('../MarketingNotificationToast').then((m) => ({ default: m.MarketingNotificationToast }))
);
const SubmitCodeModal = lazyWithRetry(() =>
  import('../SubmitCodeModal').then((m) => ({ default: m.SubmitCodeModal }))
);
const BookmarkDrawer = lazyWithRetry(() =>
  import('../BookmarkDrawer').then((m) => ({ default: m.BookmarkDrawer }))
);
const AllUpcomingGamesModal = lazyWithRetry(() =>
  import('../AllUpcomingGamesModal').then((m) => ({ default: m.AllUpcomingGamesModal }))
);
const CodePlaygroundModal = lazyWithRetry(() =>
  import('../CodePlaygroundModal').then((m) => ({ default: m.CodePlaygroundModal }))
);
const GrowthCenterModal = lazyWithRetry(() =>
  import('../GrowthCenterModal').then((m) => ({ default: m.GrowthCenterModal }))
);
const ShareModal = lazyWithRetry(() =>
  import('../ShareModal').then((m) => ({ default: m.ShareModal }))
);
const AuthModal = lazyWithRetry(() =>
  import('../AuthModal').then((m) => ({ default: m.AuthModal }))
);
const UserWalletModal = lazyWithRetry(() =>
  import('../UserWalletModal').then((m) => ({ default: m.UserWalletModal }))
);
const MyReceivedCodesModal = lazyWithRetry(() =>
  import('../MyReceivedCodesModal').then((m) => ({ default: m.MyReceivedCodesModal }))
);
const UserProfileModal = lazyWithRetry(() =>
  import('../UserProfileModal').then((m) => ({ default: m.UserProfileModal }))
);
const DownloadAppModal = lazyWithRetry(() =>
  import('../DownloadAppModal').then((m) => ({ default: m.DownloadAppModal }))
);
const EmailSubscriptionModal = lazyWithRetry(() =>
  import('../notification/EmailSubscriptionModal').then((m) => ({ default: m.EmailSubscriptionModal }))
);
const CartDrawerModal = lazyWithRetry(() =>
  import('../cart/CartDrawerModal').then((m) => ({ default: m.CartDrawerModal }))
);
const WishlistDrawerModal = lazyWithRetry(() =>
  import('../wishlist/WishlistDrawerModal').then((m) => ({ default: m.WishlistDrawerModal }))
);

export type ReceivedCodesTab = 'giveaways' | 'orders' | 'privates' | 'missions' | 'marketplace';

export interface SellerPortalSecondaryModalsProps {
  isAuthModalOpen: boolean;
  onCloseAuth: () => void;
  isWalletModalOpen: boolean;
  platformWalletEnabled: boolean;
  onCloseWallet: () => void;
  onOpenAuth: () => void;
  currentUser: UserProfile | null;
  onUpdateUser: (usr: UserProfile, options?: { broadcast?: boolean }) => void;
  showToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const SellerPortalSecondaryModals: React.FC<SellerPortalSecondaryModalsProps> = ({
  isAuthModalOpen,
  onCloseAuth,
  isWalletModalOpen,
  platformWalletEnabled,
  onCloseWallet,
  onOpenAuth,
  currentUser,
  onUpdateUser,
  showToast,
}) => (
  <>
    <AuthModal
      isOpen={isAuthModalOpen}
      onClose={onCloseAuth}
      onSuccess={(u: UserProfile) => {
        onUpdateUser(u, { broadcast: false });
      }}
      onShowToast={showToast}
    />
    <UserWalletModal
      isOpen={isWalletModalOpen && platformWalletEnabled}
      onClose={onCloseWallet}
      user={currentUser}
      onUpdateUser={(u: UserProfile) => onUpdateUser(u, { broadcast: true })}
      onShowToast={showToast}
      onOpenAuth={onOpenAuth}
    />
  </>
);

export interface AppSecondaryModalsProps {
  currentTab: 'admin' | 'seller' | 'mall';
  mallSubView: MallSubView;
  currentUser: UserProfile | null;
  allGamesList: GameItem[];
  onSetAllGamesList: (games: GameItem[]) => void;
  bookmarks: string[];
  bookmarkedGamesList: GameItem[];
  upcomingGames: UpcomingGame[];
  platformWalletEnabled: boolean;
  isDarkMode: boolean;
  isFloatingEnabled: boolean;
  unreadMessagesCount: number;

  sharePayload: SharePayload | null;
  onCloseShareModal: () => void;

  isSubmitModalOpen: boolean;
  onCloseSubmitModal: () => void;

  isBookmarkDrawerOpen: boolean;
  onCloseBookmarkDrawer: () => void;

  isAllUpcomingModalOpen: boolean;
  onCloseAllUpcomingModal: () => void;
  selectedUpcomingSlug: string | null;

  isPlaygroundModalOpen: boolean;
  onClosePlaygroundModal: () => void;

  isGrowthCenterOpen: boolean;
  onCloseGrowthCenter: () => void;
  growthInitialTab: 'wheel' | 'welcome' | 'referral' | 'checkin' | 'leaderboard';

  isAuthModalOpen: boolean;
  onCloseAuthModal: (reason?: 'cancel' | 'success') => void;
  onAuthModalSuccess: (user: UserProfile) => void;
  onOpenAuthStandalone: () => void;
  onOpenAuthFromDrawer: () => void;

  isWalletModalOpen: boolean;
  onCloseWalletModal: () => void;
  onOpenWalletSafe: () => void;

  isReceivedCodesOpen: boolean;
  receivedCodesInitialTab: ReceivedCodesTab;
  onCloseReceivedCodes: () => void;
  onOpenReceivedCodes: (tab?: ReceivedCodesTab) => void;

  isProfileModalOpen: boolean;
  profileInitialTab: 'profile' | 'security' | 'telegram' | 'missions' | 'ai_keys';
  onCloseProfileModal: () => void;

  isCartOpen: boolean;
  onSetCartOpen: (open: boolean) => void;
  onCloseCartDrawer: () => void;
  onOpenCartDrawer: () => void;

  isWishlistOpen: boolean;
  onCloseWishlistDrawer: () => void;

  isDownloadModalOpen: boolean;
  onCloseDownloadModal: () => void;

  isEmailModalOpen: boolean;
  onCloseEmailModal: () => void;

  isQuickChatOpen: boolean;
  pendingQuickChatIntent: QuickChatIntent | null;
  onSetQuickChatOpen: (open: boolean) => void;
  onClearPendingQuickChatIntent: () => void;
  onSetInitialMessageIntent: (intent: QuickChatIntent | null) => void;
  onRefreshUnreadMessages: () => void;

  onUpdateUser: (usr: UserProfile, options?: { broadcast?: boolean }) => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  onToggleBookmark: (gameId: string, e?: React.MouseEvent) => void;
  onClearAllBookmarks: () => void;
  onToggleTheme: () => void;
  onLogout: () => void;
  onFilterStoreByGame: (slug: string) => void;
  onSelectProductById: (productId: string) => void;
  onExploreOrSubmitSearch: () => void;
  onSelectMallView: (
    sub: MallSubView,
    extra?: {
      storeSlug?: string;
      storeCategory?: string;
      newsSlug?: string | null;
      utilityId?: string | null;
      giveawayId?: string | null;
      missionId?: string | null;
      hash?: string;
    }
  ) => void;
}

/**
 * Isolated lazy secondary modals, drawers, announcement, marketing toast, and quick chat widget.
 * Each modal stays inside its own Suspense boundary so loading one never suspends another open dialog.
 */
export const AppSecondaryModals: React.FC<AppSecondaryModalsProps> = ({
  currentTab,
  mallSubView,
  currentUser,
  allGamesList,
  onSetAllGamesList,
  bookmarks,
  bookmarkedGamesList,
  upcomingGames,
  platformWalletEnabled,
  isDarkMode,
  isFloatingEnabled,
  unreadMessagesCount,
  sharePayload,
  onCloseShareModal,
  isSubmitModalOpen,
  onCloseSubmitModal,
  isBookmarkDrawerOpen,
  onCloseBookmarkDrawer,
  isAllUpcomingModalOpen,
  onCloseAllUpcomingModal,
  selectedUpcomingSlug,
  isPlaygroundModalOpen,
  onClosePlaygroundModal,
  isGrowthCenterOpen,
  onCloseGrowthCenter,
  growthInitialTab,
  isAuthModalOpen,
  onCloseAuthModal,
  onAuthModalSuccess,
  onOpenAuthStandalone,
  onOpenAuthFromDrawer,
  isWalletModalOpen,
  onCloseWalletModal,
  onOpenWalletSafe,
  isReceivedCodesOpen,
  receivedCodesInitialTab,
  onCloseReceivedCodes,
  onOpenReceivedCodes,
  isProfileModalOpen,
  profileInitialTab,
  onCloseProfileModal,
  isCartOpen,
  onSetCartOpen,
  onCloseCartDrawer,
  onOpenCartDrawer,
  isWishlistOpen,
  onCloseWishlistDrawer,
  isDownloadModalOpen,
  onCloseDownloadModal,
  isEmailModalOpen,
  onCloseEmailModal,
  isQuickChatOpen,
  pendingQuickChatIntent,
  onSetQuickChatOpen,
  onClearPendingQuickChatIntent,
  onSetInitialMessageIntent,
  onRefreshUnreadMessages,
  onUpdateUser,
  onShowToast,
  onToggleBookmark,
  onClearAllBookmarks,
  onToggleTheme,
  onLogout,
  onFilterStoreByGame,
  onSelectProductById,
  onExploreOrSubmitSearch,
  onSelectMallView,
}) => {
  const { t, language } = useLanguage();

  return (
    <>
      <Suspense fallback={null}>
        <ShareModal
          isOpen={Boolean(sharePayload)}
          onClose={onCloseShareModal}
          title={sharePayload?.title || ''}
          subtitle={sharePayload?.subtitle}
          shareUrl={sharePayload?.shareUrl || ''}
          itemType={sharePayload?.itemType || 'game'}
          imageUrl={sharePayload?.imageUrl}
          badge={sharePayload?.badge}
          onShowToast={onShowToast}
        />
      </Suspense>

      <Suspense fallback={null}>
        <SubmitCodeModal
          isOpen={isSubmitModalOpen}
          onClose={onCloseSubmitModal}
          games={allGamesList}
          onSuccess={(_slug: string, code: string) => {
            onShowToast(t('toast.submitCodeSuccessTitle'), t('toast.submitCodeSuccessDesc', { code }), 'success');
            const freshGames = dataService.getGames();
            if (freshGames && freshGames.length > 0) onSetAllGamesList(freshGames);
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <BookmarkDrawer
          isOpen={isBookmarkDrawerOpen}
          onClose={onCloseBookmarkDrawer}
          bookmarkedGames={bookmarkedGamesList}
          onRemoveBookmark={(id: string) => onToggleBookmark(id)}
          onSelectGame={(game: GameItem) => {
            onCloseBookmarkDrawer();
            onFilterStoreByGame(game.slug || game.id);
          }}
          onClearAll={onClearAllBookmarks}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AllUpcomingGamesModal
          isOpen={isAllUpcomingModalOpen}
          onClose={onCloseAllUpcomingModal}
          upcomingGames={upcomingGames}
          bookmarkedSlugs={bookmarks}
          onToggleBookmark={onToggleBookmark}
          onShowToast={onShowToast}
          initialSelectedSlug={selectedUpcomingSlug}
        />
      </Suspense>

      <Suspense fallback={null}>
        <CodePlaygroundModal
          isOpen={isPlaygroundModalOpen}
          onClose={onClosePlaygroundModal}
          games={allGamesList}
          onSelectGame={(game: GameItem) => {
            onClosePlaygroundModal();
            onFilterStoreByGame(game.slug || game.id);
          }}
          onShowToast={onShowToast}
        />
      </Suspense>

      <Suspense fallback={null}>
        <GrowthCenterModal
          isOpen={isGrowthCenterOpen}
          onClose={onCloseGrowthCenter}
          currentUser={currentUser}
          onOpenAuth={onOpenAuthStandalone}
          onOpenWallet={onOpenWalletSafe}
          onShowToast={onShowToast}
          initialTab={growthInitialTab}
        />
      </Suspense>

      <Suspense fallback={null}>
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={onCloseAuthModal}
          onSuccess={onAuthModalSuccess}
          onShowToast={onShowToast}
        />
      </Suspense>

      <Suspense fallback={null}>
        <UserWalletModal
          isOpen={isWalletModalOpen && platformWalletEnabled}
          onClose={onCloseWalletModal}
          user={currentUser}
          onUpdateUser={onUpdateUser}
          onShowToast={onShowToast}
          onOpenAuth={onOpenAuthStandalone}
        />
      </Suspense>

      <Suspense fallback={null}>
        <MyReceivedCodesModal
          isOpen={isReceivedCodesOpen}
          initialTab={receivedCodesInitialTab}
          onClose={onCloseReceivedCodes}
          onShowToast={onShowToast}
          onNavigateToMissions={() => {
            onCloseReceivedCodes();
            onSelectMallView('missions');
          }}
          onOpenAuth={() => {
            onCloseReceivedCodes();
            onOpenAuthStandalone();
          }}
        />
      </Suspense>

      <Suspense fallback={null}>
        <UserProfileModal
          isOpen={isProfileModalOpen}
          onClose={onCloseProfileModal}
          initialTab={profileInitialTab}
          onOpenAuth={() => {
            onCloseProfileModal();
            onOpenAuthStandalone();
          }}
          currentUser={currentUser}
          onUpdateUser={onUpdateUser}
          onOpenWallet={onOpenWalletSafe}
          onOpenReceivedCodes={onOpenReceivedCodes}
          onNavigateToSellerCenter={() => {
            onCloseProfileModal();
            window.open(withLangPrefix('/seller', language === 'vi' ? 'vi' : 'en'), '_blank', 'noopener,noreferrer');
          }}
          onLogout={onLogout}
          onShowToast={onShowToast}
          isDarkMode={isDarkMode}
          onToggleTheme={onToggleTheme}
        />
      </Suspense>

      {isCartOpen && (
        <Suspense fallback={null}>
          <CartDrawerModal
            isOpen={isCartOpen}
            onClose={onCloseCartDrawer}
            currentUser={currentUser}
            onOpenLogin={() => {
              onSetCartOpen(false);
              onOpenAuthFromDrawer();
            }}
            onOpenWallet={() => {
              onSetCartOpen(false);
              onOpenWalletSafe();
            }}
            onOpenReceivedCodes={(initialTab?: 'giveaways' | 'orders' | 'privates' | 'missions') => {
              onSetCartOpen(false);
              onOpenReceivedCodes(initialTab);
            }}
            onNavigateStore={(slug: string) => {
              onSetCartOpen(false);
              onSelectMallView('store-detail', { storeSlug: slug });
            }}
          />
        </Suspense>
      )}

      {isWishlistOpen && (
        <Suspense fallback={null}>
          <WishlistDrawerModal
            isOpen={isWishlistOpen}
            onClose={onCloseWishlistDrawer}
            currentUser={currentUser}
            onOpenLogin={() => {
              onCloseWishlistDrawer();
              onOpenAuthFromDrawer();
            }}
            onOpenCart={() => {
              onCloseWishlistDrawer();
              onOpenCartDrawer();
            }}
            onNavigateDetail={(id: string, type: 'game' | 'product') => {
              onCloseWishlistDrawer();
              if (type === 'game') {
                const game = allGamesList.find((g) => g.id === id || g.slug === id);
                if (game) onFilterStoreByGame(game.slug || game.id);
              } else {
                onSelectProductById(id);
              }
            }}
          />
        </Suspense>
      )}

      <Suspense fallback={null}>
        <DownloadAppModal isOpen={isDownloadModalOpen} onClose={onCloseDownloadModal} />
      </Suspense>

      {isEmailModalOpen && (
        <Suspense fallback={null}>
          <EmailSubscriptionModal
            isOpen={isEmailModalOpen}
            onClose={onCloseEmailModal}
            currentUser={currentUser}
            bookmarks={bookmarks}
            bookmarkedGames={bookmarkedGamesList}
            upcomingGames={upcomingGames}
            onToggleBookmark={(slug: string) => onToggleBookmark(slug)}
            onSelectGame={(game: GameItem) => {
              onCloseEmailModal();
              onFilterStoreByGame(game.slug || game.id);
            }}
            onShowToast={onShowToast}
          />
        </Suspense>
      )}

      {isFloatingEnabled && (
        <Suspense fallback={null}>
          <MarketingNotificationToast
            onSelectGameSlug={(slug: string) => onFilterStoreByGame(slug)}
            onSelectProduct={onSelectProductById}
            onSelectUtility={(utilityId: string) => {
              onSelectMallView('utilities', { utilityId });
              window.location.hash = `#utility=${utilityId}`;
            }}
            onSelectGiveaway={(giveawayId: string) => {
              onSelectMallView('giveaways', { giveawayId });
              window.location.hash = `#gw=${giveawayId}`;
            }}
            onOpenWallet={onOpenWalletSafe}
            onExploreClick={onExploreOrSubmitSearch}
          />

          {currentTab === 'mall' && mallSubView === 'home' && (
            <FloatingAnnouncement onNavigateTab={(tab: string) => onSelectMallView(mapLegacyTabToMallSubView(tab))} />
          )}
        </Suspense>
      )}

      {currentTab === 'mall' && mallSubView !== 'messages' && (
        <Suspense fallback={null}>
          <QuickChatWidget
            currentUser={currentUser}
            unreadCount={unreadMessagesCount}
            isOpen={isQuickChatOpen}
            pendingIntent={pendingQuickChatIntent}
            onSetOpen={onSetQuickChatOpen}
            onClearIntent={onClearPendingQuickChatIntent}
            onOpenAuth={onOpenAuthStandalone}
            onExpandFullPage={(convId?: string | null) => {
              if (convId) {
                onSetInitialMessageIntent({ conversationId: convId });
              }
              onSelectMallView('messages');
            }}
            onNavigateStore={(slug: string) => onSelectMallView('store-detail', { storeSlug: slug })}
            onNavigateProduct={(productId: string) => {
              onSetQuickChatOpen(false);
              onSelectProductById(productId);
            }}
            onRefreshUnread={onRefreshUnreadMessages}
          />
        </Suspense>
      )}
    </>
  );
};
