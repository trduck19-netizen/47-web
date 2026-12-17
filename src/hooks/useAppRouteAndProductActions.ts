import { useCallback, useRef, type Dispatch, type MutableRefObject, type SetStateAction } from 'react';
import type { MallSubView } from '../components/mall/UniversalMallView';
import { dataService } from '../services/dataService';
import { fetchShopRiskBatches, getCachedShopRisk, prefetchShopRisk } from '../hooks/useShopRiskCheck';
import type { StoreProduct, UserProfile } from '../types/game';
import {
  buildProductSalesPagePath,
  extractGameFromUrl,
  extractGiveawayFromUrl,
  extractMissionIdFromUrl,
  extractNewsSlugFromUrl,
  extractProductFromUrl,
  extractProductPageIdFromUrl,
  extractStoreSlugFromUrl,
  extractUtilityFromUrl,
  fetchPublicProductById,
  findStoreProductByQuery,
  stripLangPrefix,
  waitBounded,
  withLangPrefix,
} from '../utils/appRoutingHelpers';
import {
  createAuthReturnController,
  type ProductAuthTriggerSlot,
  type ProductRestoreFocusRequest,
} from '../utils/authReturnContext';
import { broadcastCrossTabEvent } from '../utils/crossTabSync';
import { getProductPackages, groupStoreProductsByGame } from '../utils/productPackageUtils';
import { isExtraLangAdminPathname, isSellerPortalPathname } from '../components/seller/sellerPortalTheme';

export type ShowToastFn = (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;

export interface UseAppAuthModalHandlersParams {
  language?: string;
  selectedProduct: StoreProduct | null;
  selectedPackageIdParam: string | null;
  selectedProductDescExpanded: boolean;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSelectedPackageIdParam: Dispatch<SetStateAction<string | null>>;
  setSelectedProductDescExpanded: Dispatch<SetStateAction<boolean>>;
  setProductRestoreFocusReq: Dispatch<SetStateAction<ProductRestoreFocusRequest | null>>;
  setIsAuthModalOpen: Dispatch<SetStateAction<boolean>>;
  setCurrentUser: Dispatch<SetStateAction<UserProfile | null>>;
}

export function useAppAuthModalHandlers({
  language = 'en',
  selectedProduct,
  selectedPackageIdParam,
  selectedProductDescExpanded,
  setSelectedProduct,
  setSelectedPackageIdParam,
  setSelectedProductDescExpanded,
  setProductRestoreFocusReq,
  setIsAuthModalOpen,
  setCurrentUser,
}: UseAppAuthModalHandlersParams) {
  const authReturnControllerRef = useRef(createAuthReturnController<StoreProduct>());
  const pendingPageReturnRef = useRef<{ productId: string; triggerSlot: ProductAuthTriggerSlot } | null>(null);
  const restoreFocusNonceRef = useRef(0);

  const openAuthModalStandalone = useCallback(() => {
    authReturnControllerRef.current.clearForHeaderOrExternal();
    pendingPageReturnRef.current = null;
    setProductRestoreFocusReq(null);
    setIsAuthModalOpen(true);
  }, [setIsAuthModalOpen, setProductRestoreFocusReq]);

  const openAuthModalFromProductPage = useCallback(
    (ctx?: { product: StoreProduct; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => {
      authReturnControllerRef.current.clearForHeaderOrExternal();
      pendingPageReturnRef.current = ctx?.product
        ? {
            productId: String(ctx.product.id || ''),
            triggerSlot: ctx.triggerSlot || 'desktop-buy',
          }
        : null;
      setProductRestoreFocusReq(null);
      setIsAuthModalOpen(true);
    },
    [setIsAuthModalOpen, setProductRestoreFocusReq]
  );

  const openAuthModalFromProduct = useCallback(
    (ctx?: { product: StoreProduct; packageId: string | null; triggerSlot: ProductAuthTriggerSlot; descExpanded?: boolean }) => {
      pendingPageReturnRef.current = null;
      if (ctx?.product) {
        authReturnControllerRef.current.captureFromProduct({
          product: ctx.product,
          packageId: ctx.packageId ?? null,
          triggerSlot: ctx.triggerSlot,
          descExpanded: Boolean(ctx.descExpanded),
        });
      } else if (selectedProduct) {
        authReturnControllerRef.current.captureFromProduct({
          product: selectedProduct,
          packageId: selectedPackageIdParam ?? null,
          triggerSlot: 'desktop-buy',
          descExpanded: selectedProductDescExpanded,
        });
      } else {
        authReturnControllerRef.current.clearForHeaderOrExternal();
      }
      setProductRestoreFocusReq(null);
      setSelectedProduct(null);
      setSelectedPackageIdParam(null);
      setSelectedProductDescExpanded(false);
      setIsAuthModalOpen(true);
    },
    [
      selectedProduct,
      selectedPackageIdParam,
      selectedProductDescExpanded,
      setIsAuthModalOpen,
      setProductRestoreFocusReq,
      setSelectedPackageIdParam,
      setSelectedProduct,
      setSelectedProductDescExpanded,
    ]
  );

  const handleUpdateUser = useCallback(
    (usr: UserProfile, options?: { broadcast?: boolean }) => {
      setCurrentUser((prev) => {
        if (!prev && !usr) return null;
        if (!prev && usr) return usr;
        if (prev && !usr) return null;
        if (prev && usr) {
          if (
            prev.wallet_balance !== usr.wallet_balance ||
            (prev as any).balance !== (usr as any).balance ||
            prev.id !== usr.id ||
            prev.role !== usr.role ||
            prev.email !== usr.email ||
            prev.username !== usr.username ||
            prev.displayName !== usr.displayName ||
            prev.avatar_url !== usr.avatar_url ||
            prev.session_token !== usr.session_token
          ) {
            return usr;
          }
          return prev;
        }
        return usr;
      });
      if (usr && options?.broadcast === true) {
        const bal = Number((usr as any).balance ?? usr.wallet_balance ?? 0);
        broadcastCrossTabEvent('WALLET_UPDATED', { balance: bal });
      }
    },
    [setCurrentUser]
  );

  const isDedicatedProductPageActive = () =>
    typeof window !== 'undefined' && /\/(?:(?:vi|en|zh|lo|th|ru)\/)?(?:san-pham|product)\/[^/?#]+/i.test(window.location.pathname) && !/\/san-pham-cam-ban(?:\/|$)/i.test(window.location.pathname);

  const handleAuthModalSuccess = useCallback(
    (u: UserProfile) => {
      handleUpdateUser(u, { broadcast: false });
      const ctx = authReturnControllerRef.current.consumeOnSuccess();
      if (ctx?.source === 'product_detail') {
        pendingPageReturnRef.current = null;
        restoreFocusNonceRef.current += 1;
        if (!isDedicatedProductPageActive()) {
          setSelectedProduct(ctx.product);
          setSelectedPackageIdParam(ctx.packageId);
          setSelectedProductDescExpanded(Boolean(ctx.descExpanded));
        }
        setProductRestoreFocusReq({
          productId: String(ctx.product?.id || ''),
          slot: ctx.triggerSlot,
          nonce: restoreFocusNonceRef.current,
          outcome: 'success',
        });
      } else if (pendingPageReturnRef.current) {
        const pageCtx = pendingPageReturnRef.current;
        pendingPageReturnRef.current = null;
        restoreFocusNonceRef.current += 1;
        setProductRestoreFocusReq({
          productId: pageCtx.productId,
          slot: pageCtx.triggerSlot,
          nonce: restoreFocusNonceRef.current,
          outcome: 'success',
        });
      }
    },
    [handleUpdateUser, setProductRestoreFocusReq, setSelectedPackageIdParam, setSelectedProduct, setSelectedProductDescExpanded]
  );

  const handleAuthModalClose = useCallback(
    (reason: 'cancel' | 'success' = 'cancel') => {
      setIsAuthModalOpen(false);
      if (typeof window !== 'undefined') {
        const cleanPath = stripLangPrefix(window.location.pathname).toLowerCase();
        if (cleanPath === '/login' || cleanPath === '/dang-nhap') {
          window.history.replaceState(null, '', withLangPrefix('/', language));
        }
      }
      const ctx = authReturnControllerRef.current.consumeOnClose(reason);
      if (ctx?.source === 'product_detail') {
        pendingPageReturnRef.current = null;
        restoreFocusNonceRef.current += 1;
        if (!isDedicatedProductPageActive()) {
          setSelectedProduct(ctx.product);
          setSelectedPackageIdParam(ctx.packageId);
          setSelectedProductDescExpanded(Boolean(ctx.descExpanded));
        }
        setProductRestoreFocusReq({
          productId: String(ctx.product?.id || ''),
          slot: ctx.triggerSlot,
          nonce: restoreFocusNonceRef.current,
          outcome: 'cancel',
        });
      } else if (reason === 'success') {
        pendingPageReturnRef.current = null;
      } else if (pendingPageReturnRef.current) {
        const pageCtx = pendingPageReturnRef.current;
        pendingPageReturnRef.current = null;
        restoreFocusNonceRef.current += 1;
        setProductRestoreFocusReq({
          productId: pageCtx.productId,
          slot: pageCtx.triggerSlot,
          nonce: restoreFocusNonceRef.current,
          outcome: 'cancel',
        });
      }
    },
    [language, setIsAuthModalOpen, setProductRestoreFocusReq, setSelectedPackageIdParam, setSelectedProduct, setSelectedProductDescExpanded]
  );

  return {
    openAuthModalStandalone,
    openAuthModalFromProduct,
    openAuthModalFromProductPage,
    handleUpdateUser,
    handleAuthModalSuccess,
    handleAuthModalClose,
  };
}

export interface UseAppInitialRouteResolverParams {
  language: string;
  adminHashPrefixes: readonly string[];
  resolveRouteToMallSubView: (pathnameInput: string, hashInput: string) => MallSubView;
  showToast: ShowToastFn;
  tRef: MutableRefObject<(key: string, params?: Record<string, any>) => string>;
  setCurrentTab: Dispatch<SetStateAction<'admin' | 'seller' | 'mall'>>;
  setMallSubView: Dispatch<SetStateAction<MallSubView>>;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSelectedPackageIdParam: Dispatch<SetStateAction<string | null>>;
  setSelectedUtilityId: Dispatch<SetStateAction<string | null>>;
  setInitialGiveawayId: Dispatch<SetStateAction<string | null>>;
  setInitialNewsSlug: Dispatch<SetStateAction<string | null>>;
  setInitialMissionId: Dispatch<SetStateAction<string | null>>;
  setCurrentStoreSlug: Dispatch<SetStateAction<string>>;
  onHandlePkgIdParam?: (pkgIdParam: string) => Promise<void>;
  onHandleProductPageId?: (productId: string) => Promise<void>;
  onOpenLoginRoute?: () => void;
}

export function useAppInitialRouteResolver({
  language,
  adminHashPrefixes,
  resolveRouteToMallSubView,
  showToast,
  tRef,
  setCurrentTab,
  setMallSubView,
  setSelectedProduct,
  setSelectedPackageIdParam,
  setSelectedUtilityId,
  setInitialGiveawayId,
  setInitialNewsSlug,
  setInitialMissionId,
  setCurrentStoreSlug,
  onHandlePkgIdParam,
  onHandleProductPageId,
  onOpenLoginRoute,
}: UseAppInitialRouteResolverParams) {
  return useCallback(async () => {
    const hash = window.location.hash;
    const hashLower = hash.toLowerCase();
    const host = window.location.hostname;
    const search = window.location.search;

    if (host.includes('admin-universal-mall') || host.startsWith('admin.')) {
      setCurrentTab('admin');
      return;
    }

    const currentPath = window.location.pathname.toLowerCase();
    if (isSellerPortalPathname(currentPath)) {
      setCurrentTab('seller');
      return;
    }

    const isAdminHash = adminHashPrefixes.some((p) => hashLower.startsWith(p));
    if (
      isAdminHash ||
      currentPath.startsWith('/admin') ||
      currentPath.startsWith('/en/admin') ||
      currentPath.startsWith('/vi/admin') ||
      isExtraLangAdminPathname(currentPath)
    ) {
      setCurrentTab('admin');
      return;
    }

    const pkgIdParam = extractProductFromUrl(search, hash);
    const gwId = extractGiveawayFromUrl(window.location.pathname, hash, search, { includePath: false });
    const utilityId = extractUtilityFromUrl(search, hash);

    if (pkgIdParam) {
      if (onHandlePkgIdParam) {
        await onHandlePkgIdParam(pkgIdParam);
        return;
      }
      setCurrentTab('mall');
      setMallSubView('store');
      const storeProducts = dataService.getStoreProducts();
      const found = findStoreProductByQuery(storeProducts, pkgIdParam);
      if (found) {
        const foundSellerId = String((found as any).seller_id || (found as any).sellerId || '').trim();
        if (foundSellerId && foundSellerId !== 'admin_store' && !getCachedShopRisk(foundSellerId)) {
          prefetchShopRisk(foundSellerId);
          await waitBounded(fetchShopRiskBatches({ sellerKey: foundSellerId }), 600);
        }
        const allPkgs = getProductPackages(found);
        const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase());
        setSelectedProduct(found);
        if (matchedPkg) {
          setSelectedPackageIdParam(matchedPkg.id);
        } else {
          setSelectedPackageIdParam(null);
          showToast(tRef.current('toast.noticeTitle'), tRef.current('toast.packageUnavailableDesc'), 'info');
        }
        return;
      }
      prefetchShopRisk('', pkgIdParam);
      const riskPromise = fetchShopRiskBatches({ sellerKey: '', productKey: pkgIdParam }).catch(() => null);
      const remoteProd = await fetchPublicProductById(pkgIdParam);
      if (remoteProd) {
        await waitBounded(riskPromise, 800);
        const remoteSellerId = String((remoteProd as any).seller_id || (remoteProd as any).sellerId || '').trim();
        if (remoteSellerId && remoteSellerId !== 'admin_store' && !getCachedShopRisk(remoteSellerId)) {
          prefetchShopRisk(remoteSellerId);
        }
        const remotePkgs = getProductPackages(remoteProd);
        const matchedRemotePkg = remotePkgs.find((pkg) => pkg.id.toLowerCase() === pkgIdParam.toLowerCase());
        setSelectedProduct(remoteProd);
        setSelectedPackageIdParam(matchedRemotePkg ? matchedRemotePkg.id : null);
        return;
      }
      showToast(tRef.current('messaging.productUnavailableTitle'), tRef.current('messaging.productUnavailableDesc'), 'info');
      return;
    }
    if (utilityId) {
      setCurrentTab('mall');
      setMallSubView('utilities');
      setSelectedUtilityId(utilityId);
      return;
    }
    if (gwId) {
      setCurrentTab('mall');
      setMallSubView('giveaways');
      setInitialGiveawayId(gwId);
      return;
    }
    if (extractGameFromUrl(search, hash)) {
      window.history.replaceState(null, '', withLangPrefix('/', language));
      setCurrentTab('mall');
      setMallSubView('home');
      return;
    }

    const rawPathname = window.location.pathname;
    const cleanPathname = stripLangPrefix(rawPathname);
    const cleanPathLower = cleanPathname.toLowerCase();
    if (cleanPathLower === '/login' || cleanPathLower === '/dang-nhap') {
      setCurrentTab('mall');
      setMallSubView('home');
      onOpenLoginRoute?.();
      return;
    }
    const resolvedSub = resolveRouteToMallSubView(rawPathname, hashLower);
    const isRootOrCart =
      cleanPathLower === '/' || cleanPathLower === '' || cleanPathLower === '/gio-hang' || cleanPathLower === '/cart';
    if (
      cleanPathLower.startsWith('/game/') ||
      cleanPathLower.startsWith('/g/') ||
      hashLower === '#catalog' ||
      hashLower.startsWith('#catalog') ||
      (resolvedSub === 'home' && !isRootOrCart)
    ) {
      window.history.replaceState(null, '', withLangPrefix('/', language));
      setCurrentTab('mall');
      setMallSubView('home');
      return;
    }

    setCurrentTab('mall');
    setMallSubView(resolvedSub);

    if (resolvedSub === 'news') {
      const nSlug = extractNewsSlugFromUrl(rawPathname, hash);
      if (nSlug) setInitialNewsSlug(nSlug);
    } else if (resolvedSub === 'giveaways') {
      const pGwId = extractGiveawayFromUrl(rawPathname, hash, search);
      if (pGwId) setInitialGiveawayId(pGwId);
    } else if (resolvedSub === 'missions') {
      const mId = extractMissionIdFromUrl(rawPathname, hash);
      if (mId) setInitialMissionId(mId);
    } else if (resolvedSub === 'store-detail') {
      const sSlug = extractStoreSlugFromUrl(rawPathname);
      if (sSlug) setCurrentStoreSlug(sSlug);
    } else if (resolvedSub === 'product-detail') {
      const pageProdId = extractProductPageIdFromUrl(rawPathname);
      if (pageProdId && onHandleProductPageId) {
        await onHandleProductPageId(pageProdId);
      }
    }
  }, [
    adminHashPrefixes,
    language,
    onHandlePkgIdParam,
    onHandleProductPageId,
    onOpenLoginRoute,
    resolveRouteToMallSubView,
    setCurrentStoreSlug,
    setCurrentTab,
    setInitialGiveawayId,
    setInitialMissionId,
    setInitialNewsSlug,
    setMallSubView,
    setSelectedPackageIdParam,
    setSelectedProduct,
    setSelectedUtilityId,
    showToast,
    tRef,
  ]);
}

export interface UseAppProductSelectorParams {
  popStateSeqRef: MutableRefObject<number>;
  pushProductModalHistory: (prodId: string, opts?: { replace?: boolean }) => void;
  showToast: ShowToastFn;
  t: (key: string, params?: Record<string, any>) => string;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSelectedPackageIdParam: Dispatch<SetStateAction<string | null>>;
  setSelectedProductDescExpanded: Dispatch<SetStateAction<boolean>>;
}

export function useAppProductSelector({
  popStateSeqRef,
  pushProductModalHistory,
  showToast,
  t,
  setSelectedProduct,
  setSelectedPackageIdParam,
  setSelectedProductDescExpanded,
}: UseAppProductSelectorParams) {
  return useCallback(
    async (productId: string) => {
      popStateSeqRef.current += 1;
      const cleanId = String(productId || '').trim();
      if (!cleanId) return;
      const prods = dataService.getStoreProducts();
      const grouped = groupStoreProductsByGame(prods);
      const found =
        grouped.find(
          (p) =>
            p.id === cleanId ||
            p.id.toLowerCase() === cleanId.toLowerCase() ||
            (p.packages && p.packages.some((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase()))
        ) || prods.find((p) => p.id === cleanId || p.id.toLowerCase() === cleanId.toLowerCase());
      if (found) {
        const foundSellerId = String((found as any).seller_id || (found as any).sellerId || '').trim();
        if (foundSellerId && foundSellerId !== 'admin_store') {
          prefetchShopRisk(foundSellerId);
        }
        setSelectedProduct(found);
        const allPkgs = getProductPackages(found);
        const matchedPkg = allPkgs.find((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase());
        setSelectedPackageIdParam(matchedPkg && matchedPkg.id !== found.id ? matchedPkg.id : null);
        setSelectedProductDescExpanded(false);
        pushProductModalHistory(matchedPkg?.id || found.id);
        return;
      }
      prefetchShopRisk('', cleanId);
      const riskPromise = fetchShopRiskBatches({ sellerKey: '', productKey: cleanId }).catch(() => null);
      const remoteProd = await fetchPublicProductById(cleanId);
      if (remoteProd) {
        await waitBounded(riskPromise, 800);
        const remoteSellerId = String((remoteProd as any).seller_id || (remoteProd as any).sellerId || '').trim();
        if (remoteSellerId && remoteSellerId !== 'admin_store' && !getCachedShopRisk(remoteSellerId)) {
          prefetchShopRisk(remoteSellerId);
        }
        const remotePkgs = getProductPackages(remoteProd);
        const matchedRemotePkg = remotePkgs.find((pkg) => pkg.id.toLowerCase() === cleanId.toLowerCase());
        setSelectedProduct(remoteProd);
        setSelectedPackageIdParam(matchedRemotePkg ? matchedRemotePkg.id : null);
        setSelectedProductDescExpanded(false);
        pushProductModalHistory(matchedRemotePkg?.id || remoteProd.id);
        return;
      }
      showToast(t('messaging.productUnavailableTitle'), t('messaging.productUnavailableDesc'), 'info');
    },
    [
      popStateSeqRef,
      pushProductModalHistory,
      setSelectedPackageIdParam,
      setSelectedProduct,
      setSelectedProductDescExpanded,
      showToast,
      t,
    ]
  );
}

export interface UseAppProductPageNavigationParams {
  language: string;
  popStateSeqRef: MutableRefObject<number>;
  setCurrentTab: Dispatch<SetStateAction<'mall' | 'seller' | 'admin'>>;
  setMallSubView: Dispatch<SetStateAction<MallSubView>>;
  setSelectedProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setSimilarSourceProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setPageProduct: Dispatch<SetStateAction<StoreProduct | null>>;
  setPageProductLoading: Dispatch<SetStateAction<boolean>>;
}

export function useAppProductPageNavigation({
  language,
  popStateSeqRef,
  setCurrentTab,
  setMallSubView,
  setSelectedProduct,
  setSimilarSourceProduct,
  setPageProduct,
  setPageProductLoading,
}: UseAppProductPageNavigationParams) {
  const loadProductForPage = useCallback(
    async (prodId: string) => {
      const cleanId = String(prodId || '').trim();
      if (!cleanId) return;
      setCurrentTab('mall');
      setMallSubView('product-detail');
      setSelectedProduct(null);
      setPageProductLoading(true);
      const localMatch = findStoreProductByQuery(dataService.getStoreProducts(), cleanId);
      if (localMatch) {
        const sid = String((localMatch as any).seller_id || (localMatch as any).sellerId || '').trim();
        if (sid && sid !== 'admin_store' && !getCachedShopRisk(sid)) prefetchShopRisk(sid);
        setPageProduct(localMatch);
        setPageProductLoading(false);
        return;
      }
      prefetchShopRisk('', cleanId);
      const remoteProd = await fetchPublicProductById(cleanId);
      if (remoteProd) {
        const sid = String((remoteProd as any).seller_id || (remoteProd as any).sellerId || '').trim();
        if (sid && sid !== 'admin_store' && !getCachedShopRisk(sid)) prefetchShopRisk(sid);
        setPageProduct(remoteProd);
      } else {
        setPageProduct(null);
      }
      setPageProductLoading(false);
    },
    [setCurrentTab, setMallSubView, setPageProduct, setPageProductLoading, setSelectedProduct]
  );

  const handleNavigateToProductPage = useCallback(
    (prod: StoreProduct) => {
      popStateSeqRef.current += 1;
      const targetUrl = buildProductSalesPagePath(prod.id, language);
      const sid = String((prod as any).seller_id || (prod as any).sellerId || '').trim();
      if (sid && sid !== 'admin_store' && !getCachedShopRisk(sid)) prefetchShopRisk(sid);
      setSelectedProduct(null);
      setSimilarSourceProduct(null);
      setPageProduct(prod);
      setPageProductLoading(false);
      setCurrentTab('mall');
      setMallSubView('product-detail');
      if (typeof window !== 'undefined') {
        if (window.location.pathname !== targetUrl) {
          window.history.pushState(null, '', targetUrl);
        }
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    },
    [language, popStateSeqRef, setCurrentTab, setMallSubView, setPageProduct, setPageProductLoading, setSelectedProduct, setSimilarSourceProduct]
  );

  return { loadProductForPage, handleNavigateToProductPage };
}
