import { useEffect, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import { detectExplicitLanguageFromUrl } from '../context/LanguageContext';
import { DEFAULT_LANGUAGE } from '../i18n/config';
import { getActivePlatformWalletEnabled } from '../utils/brandRuntime';
import {
  canonicalizeExtraLangPortalUrl,
  isExtraLangAdminPathname,
  isSellerPortalPathname,
} from '../components/seller/sellerPortalTheme';
import { fetchShopRiskBatches, getCachedShopRisk, prefetchShopRisk } from './useShopRiskCheck';
import {
  extractGameFromUrl,
  extractGiveawayFromUrl,
  extractProductFromUrl,
  extractProductPageIdFromUrl,
  extractStoreSlugFromUrl,
  findStoreProductByQuery,
  stripLangPrefix,
  waitBounded,
  withLangPrefix,
} from '../utils/appRoutingHelpers';
import { dataService } from '../services/dataService';
import { getProductPackages } from '../utils/productPackageUtils';
import type { MallSubView } from '../components/mall/UniversalMallView';
import type { ProductPackageVariant, StoreProduct } from '../types/game';
import type { ShowToastFn } from './useAppRouteAndProductActions';

export interface UseAppPopStateSyncParams {
  adminHashPrefixes: readonly string[];
  resolveRouteToMallSubView: (pathnameInput: string, hashInput: string) => MallSubView;
  popStateSeqRef: MutableRefObject<number>;
  pendingModalBackRef: MutableRefObject<boolean>;
  syncLanguageFromUrlRef: MutableRefObject<() => void>;
  tRef: MutableRefObject<(key: string, params?: Record<string, string | number>) => string>;
  showToast: ShowToastFn;
  loadProductForPage: (productId: string) => Promise<void>;
  setCurrentTab: Dispatch<SetStateAction<'admin' | 'seller' | 'mall'>>;
  setMallSubView: Dispatch<SetStateAction<MallSubView>>;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSelectedProductDescExpanded: Dispatch<SetStateAction<boolean>>;
  setSelectedPackageIdParam: Dispatch<SetStateAction<string | null>>;
  setCheckoutProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setCheckoutPackage: Dispatch<SetStateAction<ProductPackageVariant | null>>;
  setSimilarSourceProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setIsWalletModalOpen: Dispatch<SetStateAction<boolean>>;
  setIsCartOpen: Dispatch<SetStateAction<boolean>>;
  setProfileInitialTab: Dispatch<SetStateAction<'profile' | 'security' | 'telegram' | 'missions' | 'ai_keys'>>;
  setIsProfileModalOpen: Dispatch<SetStateAction<boolean>>;
  setInitialNewsSlug: Dispatch<SetStateAction<string | null>>;
  setInitialGiveawayId: Dispatch<SetStateAction<string | null>>;
  setCurrentStoreSlug: Dispatch<SetStateAction<string>>;
}

export function useAppPopStateSync({
  adminHashPrefixes,
  resolveRouteToMallSubView,
  popStateSeqRef,
  pendingModalBackRef,
  syncLanguageFromUrlRef,
  tRef,
  showToast,
  loadProductForPage,
  setCurrentTab,
  setMallSubView,
  setSelectedProduct,
  setSelectedProductDescExpanded,
  setSelectedPackageIdParam,
  setCheckoutProduct,
  setCheckoutPackage,
  setSimilarSourceProduct,
  setIsWalletModalOpen,
  setIsCartOpen,
  setProfileInitialTab,
  setIsProfileModalOpen,
  setInitialNewsSlug,
  setInitialGiveawayId,
  setCurrentStoreSlug,
}: UseAppPopStateSyncParams): void {
  useEffect(() => {
    const handlePopState = () => {
      const popSeq = ++popStateSeqRef.current;
      pendingModalBackRef.current = false;
      syncLanguageFromUrlRef.current();
      const rawPath = window.location.pathname;
      const path = rawPath.toLowerCase();
      const cleanPath = stripLangPrefix(rawPath);
      const cleanPathLower = cleanPath.toLowerCase();
      const hash = window.location.hash.toLowerCase();
      const host = window.location.hostname.toLowerCase();
      const popLang = detectExplicitLanguageFromUrl(rawPath, window.location.search) || DEFAULT_LANGUAGE;

      setCheckoutProduct(null);
      setCheckoutPackage(null);
      setSimilarSourceProduct(null);

      const isAdminDomain = host.includes('admin-universal-mall') || host.startsWith('admin.');
      const isAdminPath =
        path.startsWith('/admin') ||
        path.startsWith('/en/admin') ||
        path.startsWith('/vi/admin') ||
        isExtraLangAdminPathname(path);
      canonicalizeExtraLangPortalUrl();
      if (!isAdminDomain && isSellerPortalPathname(path)) {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('seller');
        return;
      }
      const isAdminHash = adminHashPrefixes.some((p) => hash.startsWith(p));
      const isBlockedWalletHash =
        !isAdminDomain &&
        !isAdminPath &&
        !getActivePlatformWalletEnabled() &&
        (hash === '#/wallet' || hash.startsWith('#/wallet/') || hash.startsWith('#/wallet?'));
      if ((isAdminDomain || isAdminPath || isAdminHash) && !isBlockedWalletHash) {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('admin');
        return;
      }
      if (isBlockedWalletHash || (!getActivePlatformWalletEnabled() && (hash === '#wallet' || cleanPathLower === '/wallet'))) {
        window.history.replaceState(null, '', withLangPrefix('/', popLang));
        setIsWalletModalOpen(false);
        setCurrentTab('mall');
        setMallSubView('home');
        return;
      }

      const resolvedSub = resolveRouteToMallSubView(rawPath, hash);
      const isRootOrCart =
        cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
      if (
        cleanPathLower.startsWith('/game/') ||
        cleanPathLower.startsWith('/g/') ||
        hash === '#catalog' ||
        hash.startsWith('#catalog') ||
        (resolvedSub === 'home' && !isRootOrCart)
      ) {
        window.history.replaceState(null, '', withLangPrefix('/', popLang));
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        setCurrentTab('mall');
        setMallSubView('home');
        return;
      }

      if (hash === '#cart' || hash === '#gio-hang' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart') {
        setIsCartOpen(true);
      }
      if (cleanPathLower.startsWith('/account/ai-approvals') || cleanPathLower.startsWith('/tai-khoan/ai-approvals')) {
        setProfileInitialTab('ai_keys');
        setIsProfileModalOpen(true);
      }

      setCurrentTab('mall');
      setMallSubView(resolvedSub);

      const popGame = extractGameFromUrl(window.location.search, window.location.hash);
      const popPkg = extractProductFromUrl(window.location.search, window.location.hash);

      if (resolvedSub === 'news') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const nSlug =
          cleanPathLower.startsWith('/news/') || cleanPathLower.startsWith('/tin-tuc/')
            ? cleanPath.replace(/^\/(?:news|tin-tuc)\//i, '').replace(/\/$/, '').trim()
            : null;
        setInitialNewsSlug(nSlug || null);
      } else if (resolvedSub === 'giveaways') {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        const popGwId = extractGiveawayFromUrl(rawPath, window.location.hash, window.location.search);
        if (popGwId) setInitialGiveawayId(popGwId);
      } else if ((resolvedSub === 'store' || resolvedSub === 'home' || resolvedSub === 'store-detail') && (popGame || popPkg)) {
        const storeProducts = dataService.getStoreProducts();
        const found = findStoreProductByQuery(storeProducts, popPkg, popGame, popLang);
        if (found) {
          const openPopProduct = () => {
            if (popSeq !== popStateSeqRef.current) return;
            setSelectedProduct(found);
            if (popPkg) {
              const allPkgs = getProductPackages(found, popLang);
              const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === popPkg.toLowerCase());
              if (matchedPkg) {
                setSelectedPackageIdParam(matchedPkg.id);
              } else {
                setSelectedPackageIdParam(null);
                showToast(tRef.current('toast.noticeTitle'), tRef.current('toast.packageUnavailableDesc'), 'info');
              }
            } else {
              setSelectedPackageIdParam(null);
            }
          };
          const foundRecord = found as StoreProduct & { seller_id?: string; sellerId?: string };
          const popSellerId = String(foundRecord.seller_id || foundRecord.sellerId || '').trim();
          if (popSellerId && popSellerId !== 'admin_store' && !getCachedShopRisk(popSellerId)) {
            prefetchShopRisk(popSellerId);
            void waitBounded(fetchShopRiskBatches({ sellerKey: popSellerId }), 600).then(openPopProduct);
          } else {
            openPopProduct();
          }
        } else {
          setSelectedProduct(null);
          setSelectedProductDescExpanded(false);
          setSelectedPackageIdParam(null);
        }
      } else {
        setSelectedProduct(null);
        setSelectedProductDescExpanded(false);
        setSelectedPackageIdParam(null);
        if (resolvedSub === 'store-detail') {
          const sSlug = extractStoreSlugFromUrl(rawPath);
          if (sSlug) setCurrentStoreSlug(sSlug);
        } else if (resolvedSub === 'product-detail') {
          const pid = extractProductPageIdFromUrl(rawPath);
          if (pid) void loadProductForPage(pid);
        }
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', handlePopState);
    return () => {
      popStateSeqRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('hashchange', handlePopState);
    };
  }, [
    adminHashPrefixes,
    loadProductForPage,
    pendingModalBackRef,
    popStateSeqRef,
    resolveRouteToMallSubView,
    setCheckoutPackage,
    setCheckoutProduct,
    setCurrentStoreSlug,
    setCurrentTab,
    setInitialGiveawayId,
    setInitialNewsSlug,
    setIsCartOpen,
    setIsProfileModalOpen,
    setIsWalletModalOpen,
    setMallSubView,
    setProfileInitialTab,
    setSelectedPackageIdParam,
    setSelectedProduct,
    setSelectedProductDescExpanded,
    setSimilarSourceProduct,
    showToast,
    syncLanguageFromUrlRef,
    tRef,
  ]);
}
