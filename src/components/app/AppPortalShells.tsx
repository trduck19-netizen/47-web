import React from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import { ToastContainer, type ToastMessage } from '../Toast';
import { AppDialogHost } from '../ui/AppDialogHost';
import { SellerPortalSecondaryModals } from './AppSecondaryModals';
import { withLangPrefix } from '../../utils/appRoutingHelpers';
import { useLanguage } from '../../context/LanguageContext';
import type { MallSubView } from '../mall/UniversalMallView';
import type { GameItem, UserProfile } from '../../types/game';
import type { ShowToastFn } from '../../hooks/useAppRouteAndProductActions';

const AdminApp = lazyWithRetry(() => import('../../admin/AdminApp'));
const SellerPortalApp = lazyWithRetry(() => import('../seller/SellerPortalApp'));

export interface SellerPortalShellProps {
  currentUser: UserProfile | null;
  allGamesList: GameItem[];
  isAuthModalOpen: boolean;
  isWalletModalOpen: boolean;
  platformWalletEnabled: boolean;
  toasts: ToastMessage[];
  onOpenAuth: () => void;
  onCloseAuth: () => void;
  onOpenWallet: () => void;
  onCloseWallet: () => void;
  onLogout: () => void;
  onUpdateUser: (user: UserProfile, options?: { broadcast?: boolean }) => void;
  onShowToast: ShowToastFn;
  onDismissToast: (id: string) => void;
}

export const SellerPortalShell: React.FC<SellerPortalShellProps> = ({
  currentUser,
  allGamesList,
  isAuthModalOpen,
  isWalletModalOpen,
  platformWalletEnabled,
  toasts,
  onOpenAuth,
  onCloseAuth,
  onOpenWallet,
  onCloseWallet,
  onLogout,
  onUpdateUser,
  onShowToast,
  onDismissToast,
}) => {
  const { t } = useLanguage();
  return (
    <>
      <React.Suspense
        fallback={
          <div className="min-h-dvh bg-slate-50 dark:bg-slate-950 flex flex-col items-center justify-center gap-3 text-slate-800 dark:text-slate-100">
            <div className="w-9 h-9 rounded-full border-4 border-[#ee4d2d] border-t-transparent animate-spin" />
            <p className="text-sm font-semibold">{t('sellerPortal.loadingPortal')}</p>
          </div>
        }
      >
        <SellerPortalApp
          currentUser={currentUser}
          games={allGamesList}
          onOpenLogin={onOpenAuth}
          onOpenWallet={onOpenWallet}
          onLogout={onLogout}
          onShowToast={onShowToast}
        />
        <SellerPortalSecondaryModals
          isAuthModalOpen={isAuthModalOpen}
          onCloseAuth={onCloseAuth}
          isWalletModalOpen={isWalletModalOpen}
          platformWalletEnabled={platformWalletEnabled}
          onCloseWallet={onCloseWallet}
          onOpenAuth={onOpenAuth}
          currentUser={currentUser}
          onUpdateUser={onUpdateUser}
          showToast={onShowToast}
        />
      </React.Suspense>

      <ToastContainer toasts={toasts} onDismiss={onDismissToast} maxVisible={3} />
      <AppDialogHost />
    </>
  );
};

export interface AdminPortalShellProps {
  onSelectMallView: (sub: MallSubView) => void;
}

export const AdminPortalShell: React.FC<AdminPortalShellProps> = ({ onSelectMallView }) => {
  const { language, t } = useLanguage();
  return (
    <React.Suspense
      fallback={
        <div className="min-h-screen bg-slate-900 flex flex-col items-center justify-center gap-3 text-white">
          <div className="w-10 h-10 rounded-full border-4 border-indigo-500 border-t-transparent animate-spin" />
          <p className="text-sm font-medium">{t('common.loadingAdminPanel')}</p>
        </div>
      }
    >
      <AdminApp
        onBackToClient={() => {
          const targetPath = withLangPrefix('/', language);
          const host = typeof window !== 'undefined' ? window.location.hostname : '';
          if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
            const target = `https://universal-mall-shop.pages.dev${targetPath}`;
            const newWin = window.open(target, '_blank');
            if (!newWin || newWin.closed || typeof newWin.closed === 'undefined') {
              window.location.href = target;
            }
            return;
          }
          const curPath = window.location.pathname.toLowerCase();
          if (curPath.startsWith('/admin') || /^\/(en|vi|zh|lo|th|ru)\/admin(?=\/|$)/.test(curPath)) {
            window.location.href = targetPath;
          } else {
            onSelectMallView('store');
          }
        }}
      />
    </React.Suspense>
  );
};
