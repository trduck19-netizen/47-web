import React, { Suspense, type Dispatch, type SetStateAction } from 'react';
import { lazyWithRetry } from '../../utils/lazyWithRetry';
import type { MallSubView } from '../mall/UniversalMallView';
import type { ProductAuthTriggerSlot, ProductRestoreFocusRequest } from '../../utils/authReturnContext';
import type { ProductPackageVariant, StoreProduct, UserProfile } from '../../types/game';
import type { ShowToastFn } from '../../hooks/useAppRouteAndProductActions';

const ProductDetailModal = lazyWithRetry(() =>
  import('../ProductDetailModal').then((m) => ({ default: m.ProductDetailModal }))
);
const SimilarProductsModal = lazyWithRetry(() =>
  import('../mall/SimilarProductsModal').then((m) => ({ default: m.SimilarProductsModal }))
);
const ProductCheckoutModal = lazyWithRetry(() =>
  import('../ProductCheckoutModal').then((m) => ({ default: m.ProductCheckoutModal }))
);

export interface AppPrimaryCommerceModalsProps {
  selectedProduct: StoreProduct | null;
  selectedPackageIdParam: string | null;
  selectedProductDescExpanded: boolean;
  productRestoreFocusReq: ProductRestoreFocusRequest | null;
  similarSourceProduct: StoreProduct | null;
  checkoutProduct: StoreProduct | null;
  checkoutPackage: ProductPackageVariant | null;
  checkoutQuantity: number;
  currentUser: UserProfile | null;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSelectedPackageIdParam: Dispatch<SetStateAction<string | null>>;
  setSelectedProductDescExpanded: Dispatch<SetStateAction<boolean>>;
  setProductRestoreFocusReq: Dispatch<SetStateAction<ProductRestoreFocusRequest | null>>;
  setSimilarSourceProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setCheckoutProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setCheckoutPackage: Dispatch<SetStateAction<ProductPackageVariant | null>>;
  setCheckoutQuantity: Dispatch<SetStateAction<number>>;
  setStoreCategoryFilter: Dispatch<SetStateAction<string>>;
  openAuthModalFromProduct: (ctx?: {
    product: StoreProduct;
    packageId: string | null;
    triggerSlot: ProductAuthTriggerSlot;
    descExpanded?: boolean;
  }) => void;
  openAuthModalStandalone: () => void;
  openWalletSafe: () => void;
  handleUpdateUser: (user: UserProfile, options?: { broadcast?: boolean }) => void;
  handleOpenShareProduct: (product: StoreProduct, e?: React.MouseEvent) => void;
  pushProductModalHistory: (prodId: string, opts?: { replace?: boolean }) => void;
  clearProductModalUrlParam: (options?: { preferHistoryBack?: boolean }) => void;
  handleSelectMallView: (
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
  showToast: ShowToastFn;
}

export const AppPrimaryCommerceModals: React.FC<AppPrimaryCommerceModalsProps> = ({
  selectedProduct,
  selectedPackageIdParam,
  selectedProductDescExpanded,
  productRestoreFocusReq,
  similarSourceProduct,
  checkoutProduct,
  checkoutPackage,
  checkoutQuantity,
  currentUser,
  setSelectedProduct,
  setSelectedPackageIdParam,
  setSelectedProductDescExpanded,
  setProductRestoreFocusReq,
  setSimilarSourceProduct,
  setCheckoutProduct,
  setCheckoutPackage,
  setCheckoutQuantity,
  setStoreCategoryFilter,
  openAuthModalFromProduct,
  openAuthModalStandalone,
  openWalletSafe,
  handleUpdateUser,
  handleOpenShareProduct,
  pushProductModalHistory,
  clearProductModalUrlParam,
  handleSelectMallView,
  showToast,
}) => (
  <>
    {selectedProduct && (
      <Suspense fallback={null}>
        <ProductDetailModal
          product={selectedProduct}
          initialPackageId={selectedPackageIdParam || undefined}
          initialDescExpanded={selectedProductDescExpanded}
          currentUser={currentUser}
          onOpenAuth={openAuthModalFromProduct}
          restoreFocusRequest={productRestoreFocusReq}
          onRestoreFocusApplied={() => setProductRestoreFocusReq(null)}
          onOpenShare={handleOpenShareProduct}
          onFindSimilar={(prod: StoreProduct) => setSimilarSourceProduct(prod)}
          onSelectRelatedProduct={(prod: StoreProduct) => {
            setProductRestoreFocusReq(null);
            setSelectedProductDescExpanded(false);
            setSelectedPackageIdParam(null);
            setSelectedProduct(prod);
            pushProductModalHistory(prod.id, { replace: true });
          }}
          onClose={() => {
            setProductRestoreFocusReq(null);
            setSelectedProduct(null);
            setSelectedPackageIdParam(null);
            setSelectedProductDescExpanded(false);
            clearProductModalUrlParam({ preferHistoryBack: true });
          }}
          onShowToast={showToast}
          onBuyNow={(prod: StoreProduct, pkg?: ProductPackageVariant | null, qty?: number) => {
            if (!currentUser) {
              openAuthModalFromProduct({
                product: prod,
                packageId: pkg?.id || null,
                triggerSlot: 'desktop-buy',
              });
            } else {
              setProductRestoreFocusReq(null);
              setSelectedProduct(null);
              setSelectedPackageIdParam(null);
              setSelectedProductDescExpanded(false);
              clearProductModalUrlParam();
              setCheckoutProduct(prod);
              setCheckoutPackage(pkg || null);
              setCheckoutQuantity(qty || 1);
            }
          }}
        />
      </Suspense>
    )}

    {similarSourceProduct && (
      <Suspense fallback={null}>
        <SimilarProductsModal
          sourceProduct={similarSourceProduct}
          onClose={() => setSimilarSourceProduct(null)}
          onSelectProduct={(prod: StoreProduct) => {
            const replacingOpenProduct = Boolean(selectedProduct);
            setSimilarSourceProduct(null);
            setProductRestoreFocusReq(null);
            setSelectedProductDescExpanded(false);
            setSelectedPackageIdParam(null);
            setSelectedProduct(prod);
            pushProductModalHistory(prod.id, { replace: replacingOpenProduct });
          }}
          onExploreCategory={(prod: StoreProduct) => {
            const targetCategory = String(prod.category || prod.game_slug || 'all').trim() || 'all';
            setSimilarSourceProduct(null);
            setSelectedProduct(null);
            setSelectedPackageIdParam(null);
            setSelectedProductDescExpanded(false);
            clearProductModalUrlParam();
            setStoreCategoryFilter(targetCategory);
            handleSelectMallView('store', { storeCategory: targetCategory });
            window.scrollTo({ top: 0, behavior: 'smooth' });
          }}
          onShowToast={showToast}
        />
      </Suspense>
    )}

    {checkoutProduct && (
      <Suspense fallback={null}>
        <ProductCheckoutModal
          product={checkoutProduct}
          selectedPackage={checkoutPackage}
          initialQuantity={checkoutQuantity}
          currentUser={currentUser}
          onUpdateUser={handleUpdateUser}
          onOpenAuth={openAuthModalStandalone}
          onOpenWallet={openWalletSafe}
          onClose={() => {
            setCheckoutProduct(null);
            setCheckoutPackage(null);
            clearProductModalUrlParam();
          }}
          onShowToast={showToast}
        />
      </Suspense>
    )}
  </>
);
