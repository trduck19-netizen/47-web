import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
import {
  ShoppingCart,
  X,
  Trash2,
  Store,
  CreditCard,
  QrCode,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ChevronRight,
  RefreshCw,
  Clock,
  ExternalLink,
  ShieldCheck,
  Truck,
  Wallet,
  Ticket,
  Zap,
  Smartphone,
  MapPin,
  User,
  Phone,
  BookOpen,
  MessageCircle,
  Coins,
  Globe,
} from 'lucide-react';
import { useBrand } from '../../context/BrandContext';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';
import { dispatchOpenChatIntent } from '../../hooks/useAdaptiveMessaging';
import {
  cartService,
  type CartItem,
  type CartSnapshotWithVersion,
  type StoreCartGroup,
} from '../../services/cartService';
import { dataService } from '../../services/dataService';
import { voucherService, type VoucherItem } from '../../services/voucherService';
import {
  shippingService,
  CARRIERS,
  type CarrierCode,
  type ShippingOrderRecord,
} from '../../services/shippingService';
import { addressService, type UserAddress } from '../../services/addressService';
import { ShippingTrackingModal } from '../shipping/ShippingTrackingModal';
import type { UserProfile } from '../../types/game';
import { useLanguage } from '../../context/LanguageContext';
import { PHYSICAL_DEFAULT_IMAGE_URL, sanitizeImageUrl } from '../../utils/safeImageUrl';
import QRCode from 'qrcode';
import { UniversalQrPaymentBox, type UniversalQrSessionData } from '../checkout/UniversalQrPaymentBox';
import { X402TxVerifyBox } from '../checkout/X402TxVerifyBox';
import { CountryFlagSvg } from '../common/CountryFlagSvg';
import {
  pickPreferredCheckoutMethod,
  resolveActiveBuyerPaymentCountry,
  tWithFallback,
} from '../../utils/paymentCountryClient';
import { ShopRiskBanner, ShopRiskRetry } from '../ShopRiskBanner';
import { prefetchShopRisk, useShopRiskCheck } from '../../hooks/useShopRiskCheck';
import { getActiveSponsoredAttributions } from '../../services/sponsoredService';
import { resolveCartStoreTrustBadge } from '../../utils/productCardPresenter';

interface CartDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onOpenLogin: () => void;
  onOpenWallet: () => void;
  onOpenReceivedCodes: (initialTab?: 'giveaways' | 'orders' | 'privates' | 'missions') => void;
  onNavigateStore?: (slug: string) => void;
}

export const CartDrawerModal: React.FC<CartDrawerModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenLogin,
  onOpenWallet,
  onOpenReceivedCodes,
  onNavigateStore,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const [renderedCart, setRenderedCart] = useState<CartSnapshotWithVersion>(() =>
    cartService.getCartSnapshot(currentUser?.id, currentUser?.session_token)
  );
  const cartItems = renderedCart.items;
  const unmergedLocalCount = renderedCart.unmergedLocalItems.length;
  const legacyUnscopedMerge = renderedCart.legacyUnscopedPendingMerge;
  const rejectedOpNotices = renderedCart.rejectedOpNotices;
  const [isSyncingCart, setIsSyncingCart] = useState(false);
  const [isHandlingLegacyMerge, setIsHandlingLegacyMerge] = useState(false);

  const totalItemCount = useMemo(
    () => cartItems.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0),
    [cartItems]
  );

  const groupedSellerKey = useMemo(
    () => [...new Set(cartItems.map((item) => String(item.sellerId || '').trim()).filter((id) => id && id !== 'unknown'))].sort().join(','),
    [cartItems]
  );
  const groupedProductKey = useMemo(
    () => [...new Set(cartItems.map((item) => item.productId).filter(Boolean))].sort().join(','),
    [cartItems]
  );

  const { risks: shopRisks, productSellers, checking, failed: riskCheckFailed, retry: retryRiskCheck } =
    useShopRiskCheck(isOpen ? groupedSellerKey : '', isOpen ? groupedProductKey : '');

  // B12 Fix: Prefetch shop risk in background when cart has items so drawer opens immediately without spinner lag
  useEffect(() => {
    if (!isOpen && (groupedSellerKey || groupedProductKey)) {
      prefetchShopRisk(groupedSellerKey, groupedProductKey);
    }
  }, [isOpen, groupedSellerKey, groupedProductKey]);
  const isLoadingRisks = checking || riskCheckFailed;
  const getSellerId = useCallback(
    (item: CartItem) => productSellers[item.productId] || String(item.sellerId || '').trim() || 'unknown',
    [productSellers]
  );

  const groupedStores = useMemo<StoreCartGroup[]>(() => {
    const map = new Map<string, StoreCartGroup>();
    for (const item of cartItems) {
      const sId = getSellerId(item);
      if (!map.has(sId)) {
        map.set(sId, {
          sellerId: sId,
          sellerName: item.sellerName || t('cart.defaultStoreName'),
          sellerSlug: item.sellerSlug,
          sellerAvatar: item.sellerAvatar,
          items: [],
          subtotal: 0,
        });
      }
      const group = map.get(sId)!;
      group.items.push(item);
      group.subtotal += (Number(item.priceCore) || 0) * Math.max(1, Number(item.quantity) || 1);
    }
    return Array.from(map.values());
  }, [cartItems, getSellerId, t]);

  // Checkout states
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string>('');
  const [shippingName, setShippingName] = useState<string>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_shipping_info') : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.name) return String(parsed.name);
      }
    } catch {}
    return currentUser?.full_name || (currentUser as any)?.display_name || currentUser?.displayName || '';
  });
  const [shippingPhone, setShippingPhone] = useState<string>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_shipping_info') : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.phone) return String(parsed.phone);
      }
    } catch {}
    return currentUser?.phone || '';
  });
  const [shippingAddress, setShippingAddress] = useState<string>(() => {
    try {
      const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_shipping_info') : null;
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed?.address) return String(parsed.address);
      }
    } catch {}
    return '';
  });
  const [shippingNote, setShippingNote] = useState<string>('');
  const [selectedCarrier, setSelectedCarrier] = useState<CarrierCode>(() => {
    return shippingService.getConfig().defaultCarrier || 'GHTK';
  });
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [showAddressPicker, setShowAddressPicker] = useState<boolean>(false);
  const [shippingFieldError, setShippingFieldError] = useState<string>('');
  const [cartWaybillsByOrderId, setCartWaybillsByOrderId] = useState<
    Record<string, { trackingCode: string; state: string; record: ShippingOrderRecord | null; primaryOrderId?: string }>
  >({});
  const [trackingModalOrderId, setTrackingModalOrderId] = useState<string>('');
  const [trackingModalInitialOrder, setTrackingModalInitialOrder] = useState<ShippingOrderRecord | null>(null);
  const waybillRequestedIdsRef = useRef<Set<string>>(new Set());
  const userEditedShippingRef = useRef<{ name: boolean; phone: boolean; address: boolean }>({
    name: false,
    phone: false,
    address: false,
  });
  const getChildOrderId = (co: any): string => String(co?.id || co?.child_order_id || '').trim();
  const isChildOrderPaid = (status: unknown): boolean => {
    const st = String(status || '').toUpperCase().trim();
    return st === 'PAID' || st === 'COMPLETED' || st === 'PROCESSING' || st === 'SHIPPING' || st === 'DELIVERED';
  };
  const shippingNameInputRef = useRef<HTMLInputElement | null>(null);
  const shippingPhoneInputRef = useRef<HTMLInputElement | null>(null);
  const shippingAddressInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [showClearConfirm, setShowClearConfirm] = useState(false);
  const [clearConfirmSnapshot, setClearConfirmSnapshot] = useState<{
    ownerId: string | null;
    items: CartItem[];
    itemsDigest: string;
    serverVersion: number | null;
    clearOpId?: string;
  } | null>(null);
  const [isPreparingClear, setIsPreparingClear] = useState(false);
  const [isClearingCart, setIsClearingCart] = useState(false);
  const [isReconcilingCart, setIsReconcilingCart] = useState(false);
  const [clearFeedback, setClearFeedback] = useState<
    | {
        kind: 'unverified' | 'rejected' | 'conflict' | 'reload_required' | 'status';
        reconcileStatus?: string;
        message: string;
        retryClearOpId?: string;
        retryBaseVersion?: number | null;
      }
    | null
  >(null);
  const clearTriggerBtnRef = useRef<HTMLButtonElement | null>(null);
  const clearCancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const clearLockRef = useRef(false);
  const recheckLockRef = useRef(false);
  const drawerSessionSeqRef = useRef(0);
  const clearIntentNonceRef = useRef(0);
  const showClearConfirmRef = useRef(showClearConfirm);
  showClearConfirmRef.current = showClearConfirm;
  const clearConfirmSnapshotRef = useRef(clearConfirmSnapshot);
  clearConfirmSnapshotRef.current = clearConfirmSnapshot;
  const [riskAckBySeller, setRiskAckBySeller] = useState<Record<string, boolean>>({});
  const [activeParentOrder, setActiveParentOrder] = useState<any | null>(null);
  const [activeChildOrders, setActiveChildOrders] = useState<any[]>([]);
  const [activeShopGroups, setActiveShopGroups] = useState<any[]>([]);
  const [paymentMode, setPaymentMode] = useState<'CORE' | 'QR'>(() => (platformWalletEnabled ? 'CORE' : 'QR'));
  const [isPayingCore, setIsPayingCore] = useState(false);
  const [corePayError, setCorePayError] = useState<string>('');
  const [isVerifyingSepay, setIsVerifyingSepay] = useState(false);
  const [verifySepayMsg, setVerifySepayMsg] = useState<string>('');
  const [qrImages, setQrImages] = useState<Record<string, string>>({});
  const [momoSessions, setMomoSessions] = useState<Record<string, { payUrl: string; qrCodeUrl?: string | null; orderRef: string; amount: number; fallbackMethods?: string[] }>>({});
  const [initingMomoSellerId, setInitingMomoSellerId] = useState<string | null>(null);
  const [cryptoSessions, setCryptoSessions] = useState<
    Record<
      string,
      {
        provider: string;
        payUrl?: string | null;
        qrCodeUrl?: string | null;
        localQrDataUrl?: string | null;
        payAddress?: string | null;
        payAmountCrypto?: string | number | null;
        payCurrency?: string | null;
        amountVnd: number;
        amountForeign?: string | number | null;
        currencyForeign?: string | null;
        fxRate?: number | null;
        fallbackMethods: string[];
      }
    >
  >({});
  const [alipaySessions, setAlipaySessions] = useState<
    Record<
      string,
      {
        provider: string;
        payUrl?: string | null;
        qrCodeUrl?: string | null;
        localQrDataUrl?: string | null;
        deeplink?: string | null;
        amountVnd: number;
        amountForeign?: string | number | null;
        currencyForeign?: string | null;
        fxRate?: number | null;
        fallbackMethods: string[];
      }
    >
  >({});
  const [initingGatewayBySeller, setInitingGatewayBySeller] = useState<Record<string, 'CRYPTO' | 'ALIPAY' | null>>({});
  const [selectedCryptoCoinBySeller, setSelectedCryptoCoinBySeller] = useState<Record<string, string>>({});
  const [universalQrSessions, setUniversalQrSessions] = useState<Record<string, UniversalQrSessionData>>({});
  const [selectedUniversalQrBySeller, setSelectedUniversalQrBySeller] = useState<Record<string, string>>({});
  const [initingUniversalQrBySeller, setInitingUniversalQrBySeller] = useState<Record<string, boolean>>({});
  const [storeGatewayMeta, setStoreGatewayMeta] = useState<
    Record<
      string,
      {
        sepay: boolean;
        momo: boolean;
        crypto: boolean;
        alipay: boolean;
        universal_qr?: boolean;
        universal_qr_gateways?: any[];
        fx_rates?: { vnd_per_usd: number; vnd_per_cny: number; fx_spread_pct: number };
        crypto_min_usd?: number;
        crypto_min_vnd?: number;
        alipay_min_vnd?: number;
        alipay_settlement_currency?: 'CNY' | 'USD';
        crypto_accepted_currencies?: string[];
      }
    >
  >({});
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(900);

  // Two-Tier Cart Voucher & Channel State
  const [checkoutChannel, setCheckoutChannel] = useState<'CORE' | 'QR' | 'CRYPTO' | 'ALIPAY'>(() =>
    platformWalletEnabled ? 'CORE' : 'QR'
  );
  const userManuallyPickedChannelRef = useRef<boolean>(false);
  const [autoPreselectedCartCountry, setAutoPreselectedCartCountry] = useState<string | null>(null);
  const [selectedShopVouchers, setSelectedShopVouchers] = useState<Record<string, string>>({});
  const [selectedPlatformCode, setSelectedPlatformCode] = useState<string>('');
  const [platformVouchersList, setPlatformVouchersList] = useState<VoucherItem[]>([]);
  const [shopVouchersBySeller, setShopVouchersBySeller] = useState<Record<string, VoucherItem[]>>({});
  const [allowPlatformShopStacking, setAllowPlatformShopStacking] = useState<boolean>(true);

  const pollingTimerRef = useRef<any>(null);

  const tRef = useRef(t);
  tRef.current = t;

  useEffect(() => {
    if (!platformWalletEnabled) {
      if (checkoutChannel === 'CORE') setCheckoutChannel('QR');
      if (paymentMode === 'CORE') setPaymentMode('QR');
      if (selectedPlatformCode) setSelectedPlatformCode('');
    }
  }, [platformWalletEnabled, checkoutChannel, paymentMode, selectedPlatformCode]);

  useEffect(() => {
    if (isOpen) {
      userManuallyPickedChannelRef.current = false;
      setAutoPreselectedCartCountry(null);
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || groupedStores.length === 0 || userManuallyPickedChannelRef.current) return;
    const activeCountry = resolveActiveBuyerPaymentCountry();
    if (!activeCountry) return;

    const hasSepay = groupedStores.some((s) => Boolean(storeGatewayMeta[s.sellerId]?.sepay));
    const hasMomo = groupedStores.some((s) => Boolean(storeGatewayMeta[s.sellerId]?.momo));
    const hasAlipay = groupedStores.some((s) => Boolean(storeGatewayMeta[s.sellerId]?.alipay));
    const hasCrypto = groupedStores.some((s) => Boolean(storeGatewayMeta[s.sellerId]?.crypto));
    const allUqrGateways = groupedStores.flatMap(
      (s) => storeGatewayMeta[s.sellerId]?.universal_qr_gateways || []
    );

    const preferred = pickPreferredCheckoutMethod(activeCountry, {
      sepay: hasSepay,
      vietqr: hasSepay,
      momo: hasMomo,
      alipay: hasAlipay,
      crypto: hasCrypto,
      universalQrGateways: allUqrGateways,
    });
    if (!preferred) return;

    const nextChannel: 'QR' | 'CRYPTO' | 'ALIPAY' =
      preferred.method === 'alipay'
        ? 'ALIPAY'
        : preferred.method === 'crypto'
          ? 'CRYPTO'
          : 'QR';
    setCheckoutChannel(nextChannel);
    setAutoPreselectedCartCountry(activeCountry);

    const nextUqrBySeller: Record<string, string> = {};
    for (const store of groupedStores) {
      const storeUqr = storeGatewayMeta[store.sellerId]?.universal_qr_gateways;
      if (Array.isArray(storeUqr) && storeUqr.length > 0) {
        const storePref = pickPreferredCheckoutMethod(activeCountry, {
          universalQrGateways: storeUqr,
        });
        if (storePref?.universalQrGatewayId) {
          nextUqrBySeller[store.sellerId] = storePref.universalQrGatewayId;
        }
      }
    }
    if (Object.keys(nextUqrBySeller).length > 0) {
      setSelectedUniversalQrBySeller((prev) => {
        let changed = false;
        const merged = { ...prev };
        for (const [sid, gwId] of Object.entries(nextUqrBySeller)) {
          if (!merged[sid]) {
            merged[sid] = gwId;
            changed = true;
          }
        }
        return changed ? merged : prev;
      });
    }
  }, [isOpen, groupedStores, storeGatewayMeta]);

  // Sync atomic cart snapshot from service & events (items, version, digest, ownerId never diverge)
  const syncCartState = useCallback(() => {
    const snap = cartService.getCartSnapshot(currentUser?.id, currentUser?.session_token);
    setRenderedCart(snap);

    // If Clear Confirmation dialog is currently open and another tab/session mutated the cart underneath it,
    // invalidate the stale confirmation immediately so user sees the latest list and never deletes unseen items!
    const bound = clearConfirmSnapshotRef.current;
    if (showClearConfirmRef.current && bound && !clearLockRef.current) {
      const ownerChanged = bound.ownerId !== snap.ownerId;
      const digestChanged = bound.itemsDigest !== snap.itemsDigest;
      const versionChanged =
        bound.serverVersion !== null &&
        snap.serverVersion !== null &&
        bound.serverVersion !== snap.serverVersion;
      if (ownerChanged || digestChanged || versionChanged) {
        clearIntentNonceRef.current += 1;
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'conflict',
          message: ownerChanged
            ? tRef.current('cart.clearOwnerChangedBanner')
            : bound.ownerId === null
              ? tRef.current('cart.clearGuestChangedBanner')
              : tRef.current('cart.clearStaleListUpdatedNotice'),
        });
      }
    }
  }, [currentUser?.id, currentUser?.session_token]);

  useEffect(() => {
    drawerSessionSeqRef.current += 1;
    clearIntentNonceRef.current += 1;
    setIsPreparingClear(false);
    let cancelled = false;

    const bootstrapDrawer = async () => {
      await cartService.ready();
      if (cancelled) return;
      await cartService.setActiveAccountDurable(currentUser?.id ?? null, currentUser?.session_token);
      if (cancelled) return;
      syncCartState();

      const pendingClear = currentUser
        ? cartService.getPendingClearOperation(currentUser.id, currentUser.session_token)
        : null;

      if (isOpen && pendingClear) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback((prev) =>
          prev?.kind === 'rejected' && prev.retryClearOpId === pendingClear.clearOpId
            ? prev
            : { kind: 'unverified', message: tRef.current('cart.clearUnverifiedBanner') }
        );
        setIsSyncingCart(false);
      } else if (isOpen && currentUser) {
        const snap = cartService.getCartSnapshot(currentUser.id, currentUser.session_token);
        const activeOwner = cartService.resolveLiveActiveOwnerId() || cartService.resolveStableOwnerId(currentUser.id, currentUser.session_token);
        const shouldHydrateOrMerge =
          snap.items.length === 0 ||
          snap.serverVersion === null ||
          snap.hasPendingGuestMerge ||
          snap.hasPendingItemOps ||
          snap.ownerId === null ||
          snap.ownerId === 'legacy_unproven' ||
          (activeOwner !== null && snap.ownerId !== activeOwner);

        if (shouldHydrateOrMerge) {
          setIsSyncingCart(true);
          try {
            await cartService.syncWithServer({ memberId: currentUser.id, token: currentUser.session_token });
            if (!cancelled) syncCartState();
          } catch {
            // Keep current local projection visible
          } finally {
            if (!cancelled) setIsSyncingCart(false);
          }
        } else {
          setIsSyncingCart(false);
        }
      } else {
        setIsSyncingCart(false);
      }
    };

    void bootstrapDrawer();

    const handleCartUpdated = () => {
      if (!cancelled) syncCartState();
    };
    window.addEventListener('pine_cart_updated', handleCartUpdated);
    return () => {
      cancelled = true;
      window.removeEventListener('pine_cart_updated', handleCartUpdated);
    };
  }, [isOpen, currentUser?.id, currentUser?.session_token, syncCartState]);

  // Cross-sell digital items from the same shop when cart contains physical goods (§4)
  const [crossSellMap, setCrossSellMap] = useState<Record<string, any[]>>({});

  useEffect(() => {
    if (!isOpen || cartItems.length === 0) return;
    voucherService
      .fetchVouchersFromApi({ activeOnly: true, includeShop: true })
      .then((platList) => {
        setPlatformVouchersList(platList.filter((v) => v.isActive));
        const bySeller: Record<string, VoucherItem[]> = {};
        voucherService.getAllShopVouchers().forEach((sv) => {
          if (!sv.sellerId) return;
          if (!bySeller[sv.sellerId]) bySeller[sv.sellerId] = [];
          bySeller[sv.sellerId].push(sv);
        });
        setShopVouchersBySeller(bySeller);
        setAllowPlatformShopStacking(voucherService.getPolicy().allow_platform_shop_stacking);
      })
      .catch(() => {});

    const storesWithPhysical = groupedStores.filter((s) =>
      s.items.some((i) => i.productType === 'physical') && s.sellerSlug
    );

    groupedStores.forEach(async (store) => {
      if (!store.sellerSlug || storeGatewayMeta[store.sellerId]) return;
      try {
        const res = await fetch(`/api/stores/${encodeURIComponent(store.sellerSlug)}`, {
          signal: AbortSignal.timeout(8000),
        });
        if (!res.ok) return;
        const d: any = await res.json().catch(() => null);
        if (!d?.store) return;
        setStoreGatewayMeta((prev) => ({
          ...prev,
          [store.sellerId]: {
            sepay: Boolean(d.store.sepay_qr_available || d.store.available_gateways?.sepay),
            momo: Boolean(d.store.momo_available || d.store.available_gateways?.momo),
            crypto: Boolean(d.store.crypto_available || d.store.available_gateways?.crypto),
            alipay: Boolean(d.store.alipay_available || d.store.available_gateways?.alipay),
            universal_qr: Boolean(d.store.available_gateways?.universal_qr || (Array.isArray(d.store.universal_qr_gateways) && d.store.universal_qr_gateways.length > 0)),
            universal_qr_gateways: Array.isArray(d.store.universal_qr_gateways) ? d.store.universal_qr_gateways : [],
            fx_rates: d.store.fx_rates || undefined,
            crypto_min_usd: Number(d.store.crypto_min_usd || 2),
            crypto_min_vnd: Number(d.store.crypto_min_vnd || 0),
            alipay_min_vnd: Number(d.store.alipay_min_vnd || 0),
            alipay_settlement_currency: d.store.alipay_settlement_currency === 'USD' ? 'USD' : 'CNY',
            crypto_accepted_currencies: Array.isArray(d.store.crypto_accepted_currencies)
              ? d.store.crypto_accepted_currencies
              : undefined,
          },
        }));
      } catch {}
    });

    storesWithPhysical.forEach(async (store) => {
      if (!store.sellerSlug || crossSellMap[store.sellerId]) return;
      try {
        const res = await fetch(`/api/stores/${store.sellerSlug}/products`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.success && Array.isArray(data.products)) {
          const inCartIds = new Set(cartItems.map((i) => i.productId));
          const digitalItems = data.products
            .filter((p: any) => (p.product_type || 'digital') === 'digital' && !inCartIds.has(p.id))
            .slice(0, 3);
          if (digitalItems.length > 0) {
            setCrossSellMap((prev) => ({ ...prev, [store.sellerId]: digitalItems }));
          }
        }
      } catch {}
    });
  }, [isOpen, cartItems, groupedStores]);

  const handleAddCrossSell = (prod: any, store: StoreCartGroup) => {
    void cartService.addToCartDurable({
      productId: prod.id,
      productName: prod.name,
      priceCore: prod.price_core,
      sellerId: store.sellerId,
      sellerName: store.sellerName,
      sellerSlug: store.sellerSlug,
      gameSlug: prod.game_slug,
      gameName: prod.game_name,
      coverUrl: prod.cover_url,
      productType: 'digital',
    }).then(() => syncCartState());
  };

  // Generate QR code data URLs for shop groups & child orders
  useEffect(() => {
    const entries: Array<{ key: string; payload: string }> = [];
    (activeShopGroups || []).forEach((grp) => {
      const groupPayeeKey = String(grp?.payee_seller_id || grp?.seller_id || '').trim();
      if (grp?.qr_payload && groupPayeeKey) {
        entries.push({ key: `shop_${groupPayeeKey}`, payload: grp.qr_payload });
      }
    });
    (activeChildOrders || []).forEach((co) => {
      if (co?.qr_payload && co?.id) {
        entries.push({ key: co.id, payload: co.qr_payload });
      }
    });
    if (entries.length === 0) return;

    entries.forEach(async ({ key, payload }) => {
      if (!qrImages[key]) {
        try {
          const url = await QRCode.toDataURL(payload, {
            errorCorrectionLevel: 'M',
            margin: 1.5,
            width: 220,
            color: { dark: '#0b0d19', light: '#ffffff' },
          });
          setQrImages((prev) => ({ ...prev, [key]: url }));
        } catch (err) {
          console.error('[QR generation error]', err);
        }
      }
    });
  }, [activeShopGroups, activeChildOrders]);

  // Resume active order when returning from MoMo / Crypto / Alipay / Universal QR (?gateway_return=...&order_id=...)
  useEffect(() => {
    if (!isOpen || !currentUser || activeParentOrder || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const retGw = String(params.get('gateway_return') || '').toLowerCase();
    if (!['momo', 'crypto', 'alipay', 'universal_qr'].includes(retGw)) return;
    const retOrderId = params.get('order_id');
    if (!retOrderId) return;
    // Strip handled return query parameters immediately so closing/reopening cart or F5 never loops
    params.delete('gateway_return');
    params.delete('order_id');
    params.delete('seller_id');
    const qs = params.toString();
    const cleanUrl = `${window.location.pathname}${qs ? `?${qs}` : ''}${window.location.hash || ''}`;
    try {
      window.history.replaceState(null, '', cleanUrl);
    } catch {}
    fetch(`/api/seller-orders/multi/${encodeURIComponent(retOrderId)}`, { headers: getHeaders() })
      .then((r) => r.json())
      .then((data) => {
        if (data?.success && data?.parent_order) {
          setActiveParentOrder(data.parent_order);
          setActiveChildOrders(data.child_orders || []);
          setActiveShopGroups(Array.isArray(data.shop_groups) ? data.shop_groups : []);
          setPaymentMode('QR');
          setSecondsLeft(data.parent_order.seconds_left || 900);
        }
      })
      .catch(() => {});
  }, [isOpen, currentUser?.id, activeParentOrder]);

  // Polling for Parent Order status updates (halts immediately on terminal statuses or 401/403/404)
  const activeParentOrderId = activeParentOrder?.id || '';
  const activeParentStatusUpper = String(activeParentOrder?.status || '').toUpperCase();
  const isTerminalParentStatus = ['COMPLETED', 'PAID', 'EXPIRED', 'CANCELLED', 'CANCELED', 'FAILED', 'REFUNDED'].includes(activeParentStatusUpper);

  useEffect(() => {
    if (!isOpen || !activeParentOrderId || isTerminalParentStatus) {
      if (pollingTimerRef.current) clearInterval(pollingTimerRef.current);
      return;
    }

    let cancelled = false;
    const pollStatus = async () => {
      if (cancelled) return;
      try {
        const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentOrderId)}`, {
          headers: getHeaders(),
        });
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          if (pollingTimerRef.current) {
            clearInterval(pollingTimerRef.current);
            pollingTimerRef.current = null;
          }
          return;
        }
        if (!res.ok) return;
        const data = await res.json();
        if (cancelled) return;
        if (data.success && data.parent_order) {
          setActiveParentOrder(data.parent_order);
          setActiveChildOrders(data.child_orders || []);
          if (Array.isArray(data.shop_groups)) {
            setActiveShopGroups(data.shop_groups);
          }
          if (typeof data.parent_order.seconds_left === 'number') {
            setSecondsLeft(data.parent_order.seconds_left);
          }
          const nextStatus = String(data.parent_order.status || '').toUpperCase();
          if (nextStatus === 'PAID' || nextStatus === 'COMPLETED') {
            dataService.refreshCurrentUserBalance().catch(() => {});
          }
          if (['PAID', 'COMPLETED', 'EXPIRED', 'CANCELLED', 'CANCELED', 'FAILED', 'REFUNDED'].includes(nextStatus)) {
            if (pollingTimerRef.current) {
              clearInterval(pollingTimerRef.current);
              pollingTimerRef.current = null;
            }
          }
        }
      } catch {}
    };

    pollingTimerRef.current = setInterval(pollStatus, 3500);
    return () => {
      cancelled = true;
      if (pollingTimerRef.current) clearInterval(pollingTimerRef.current);
    };
  }, [isOpen, activeParentOrderId, isTerminalParentStatus]);

  // Countdown timer (stable interval — does not recreate every second)
  const isCountdownActive = Boolean(activeParentOrderId) && !isTerminalParentStatus && secondsLeft > 0;
  useEffect(() => {
    if (!isCountdownActive) return;
    const t = setInterval(() => {
      setSecondsLeft((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(t);
  }, [activeParentOrderId, isCountdownActive]);

  const handleRemoveItem = (prodId: string, variantId?: string) => {
    void cartService.removeFromCartDurable(prodId, variantId).then(() => syncCartState());
  };

  const handleRemoveStoreItems = (sellerId: string) => {
    const grp = groupedStores.find((g) => g.sellerId === sellerId);
    if (!grp) return;
    void (async () => {
      for (const item of grp.items) {
        await cartService.removeFromCartDurable(item.productId, item.variantId);
      }
      syncCartState();
    })();
  };

  // Keep pendingClearOp persisted across close/reopen (§1); invalidate any pending clear-prepare nonce when drawer closes
  useEffect(() => {
    if (!isOpen) {
      clearIntentNonceRef.current += 1;
      setIsPreparingClear(false);
      setShowClearConfirm(false);
      setClearConfirmSnapshot(null);
      setClearFeedback((prev) => (prev?.kind === 'unverified' ? prev : null));
    } else if (cartItems.length === 0) {
      setShowClearConfirm(false);
      setClearConfirmSnapshot(null);
    }
  }, [isOpen, cartItems.length]);

  useEffect(() => {
    if (!showClearConfirm) return;
    const raf = window.requestAnimationFrame(() => {
      clearCancelBtnRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [showClearConfirm]);

  const handleRequestClearCart = async () => {
    if (isClearingCart || isReconcilingCart || isPreparingClear) return;

    const displayed = renderedCart;
    const myDrawerSeq = drawerSessionSeqRef.current;
    const myIntentNonce = ++clearIntentNonceRef.current;
    const liveOwner = cartService.resolveLiveActiveOwnerId();

    const isStillActiveIntent = () =>
      drawerSessionSeqRef.current === myDrawerSeq && clearIntentNonceRef.current === myIntentNonce;

    if (liveOwner !== displayed.ownerId) {
      syncCartState();
      setClearFeedback({ kind: 'conflict', message: t('cart.clearOwnerChangedBanner') });
      return;
    }

    if (liveOwner !== null) {
      const pending = cartService.getPendingClearOperation(currentUser?.id, currentUser?.session_token);
      if (pending) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({ kind: 'unverified', message: t('cart.clearUnverifiedBanner') });
        return;
      }

      // Check latest storage BEFORE opening confirm: if another tab already updated storage underneath our rendered list,
      // refresh the displayed list and CANCEL clear intent (`0` DELETE) even when item counts are identical!
      const latestSnap = cartService.getCartSnapshot(currentUser?.id, currentUser?.session_token);
      if (latestSnap.ownerId !== liveOwner) {
        setRenderedCart(latestSnap);
        setClearFeedback({ kind: 'conflict', message: t('cart.clearOwnerChangedBanner') });
        return;
      }
      if (
        latestSnap.itemsDigest !== displayed.itemsDigest ||
        (displayed.serverVersion !== null && latestSnap.serverVersion !== displayed.serverVersion)
      ) {
        setRenderedCart(latestSnap);
        setClearFeedback({ kind: 'conflict', message: t('cart.clearStaleListUpdatedNotice') });
        return;
      }

      // If there are pending local ops/merge OR displayed.serverVersion === null, sync/fetch first and verify EXACT digest match
      if (displayed.hasPendingGuestMerge || displayed.hasPendingItemOps || displayed.serverVersion === null) {
        setIsPreparingClear(true);
        setClearFeedback(null);
        try {
          if (displayed.hasPendingGuestMerge || displayed.hasPendingItemOps) {
            await cartService.syncWithServer({ memberId: currentUser?.id, token: currentUser?.session_token });
          } else {
            await cartService.refreshFromServer({ memberId: currentUser?.id, token: currentUser?.session_token });
          }
          if (!isStillActiveIntent()) return;

          const currentLiveOwner = cartService.resolveLiveActiveOwnerId();
          if (currentLiveOwner !== liveOwner) {
            syncCartState();
            setClearFeedback({ kind: 'conflict', message: t('cart.clearOwnerChangedBanner') });
            return;
          }

          const freshSnap = cartService.getCartSnapshot(currentUser?.id, currentUser?.session_token);
          if (freshSnap.hasPendingGuestMerge || freshSnap.hasPendingItemOps) {
            setRenderedCart(freshSnap);
            setClearFeedback({ kind: 'unverified', message: t('cart.clearPendingOpsSyncingNotice') });
            return;
          }
          if (freshSnap.serverVersion === null) {
            setRenderedCart(freshSnap);
            setClearFeedback({ kind: 'unverified', message: t('cart.clearLoadVersionFailed') });
            return;
          }
          if (freshSnap.items.length === 0) {
            setRenderedCart(freshSnap);
            setClearFeedback({
              kind: 'status',
              reconcileStatus: 'cart_currently_empty',
              message: t('cart.cartCurrentlyEmptyNotice'),
            });
            return;
          }
          // Verify same owner + valid version + exact same items, variants, quantities, and prices
          if (freshSnap.ownerId !== liveOwner || freshSnap.itemsDigest !== displayed.itemsDigest) {
            setRenderedCart(freshSnap);
            setClearFeedback({ kind: 'conflict', message: t('cart.clearStaleListUpdatedNotice') });
            return;
          }

          setRenderedCart(freshSnap);
          setClearConfirmSnapshot({
            ownerId: liveOwner,
            items: [...freshSnap.items],
            itemsDigest: freshSnap.itemsDigest,
            serverVersion: freshSnap.serverVersion,
          });
          setShowClearConfirm(true);
        } finally {
          if (isStillActiveIntent()) {
            setIsPreparingClear(false);
          }
        }
        return;
      }

      setClearFeedback(null);
      setClearConfirmSnapshot({
        ownerId: liveOwner,
        items: [...displayed.items],
        itemsDigest: displayed.itemsDigest,
        serverVersion: displayed.serverVersion,
      });
      setShowClearConfirm(true);
      return;
    }

    // Guest cart flow: check latest IDB snapshot first so Tab B edits are never silently overwritten
    const latestGuestSnap = cartService.getCartSnapshot();
    if (latestGuestSnap.ownerId !== null) {
      setRenderedCart(latestGuestSnap);
      setClearFeedback({ kind: 'conflict', message: t('cart.clearOwnerChangedBanner') });
      return;
    }
    if (latestGuestSnap.itemsDigest !== displayed.itemsDigest) {
      setRenderedCart(latestGuestSnap);
      setClearFeedback({ kind: 'conflict', message: t('cart.clearGuestChangedBanner') });
      return;
    }

    setClearFeedback(null);
    setClearConfirmSnapshot({
      ownerId: null,
      items: [...displayed.items],
      itemsDigest: displayed.itemsDigest,
      serverVersion: null,
    });
    setShowClearConfirm(true);
  };

  const handleCancelClearCart = () => {
    if (isClearingCart) return;
    clearIntentNonceRef.current += 1;
    setShowClearConfirm(false);
    setClearConfirmSnapshot(null);
    setClearFeedback((prev) => (prev?.kind === 'unverified' ? prev : null));
    window.requestAnimationFrame(() => {
      clearTriggerBtnRef.current?.focus();
    });
  };

  const executeClearAttempt = async (override?: {
    expectedVersion?: number | null;
    clearOpId?: string;
    snapshotItems?: CartItem[];
  }) => {
    if (clearLockRef.current || isClearingCart || isReconcilingCart) return;
    clearLockRef.current = true;
    setIsClearingCart(true);
    try {
      const boundSnapshot = clearConfirmSnapshot;
      const liveOwner = cartService.resolveLiveActiveOwnerId();

      // Verify owner at final Confirm click (blocks cross-account clear even when items & version match!)
      if (boundSnapshot && boundSnapshot.ownerId !== liveOwner) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({ kind: 'conflict', message: t('cart.clearOwnerChangedBanner') });
        syncCartState();
        return;
      }

      // Guest atomic compare-and-clear inside 1 IDB transaction (`0` network DELETEs!)
      if (liveOwner === null) {
        const expectedDigest = boundSnapshot?.itemsDigest || renderedCart.itemsDigest;
        const guestResult = await cartService.clearGuestCartIfMatching(expectedDigest);
        if (guestResult.ok) {
          setShowClearConfirm(false);
          setClearConfirmSnapshot(null);
          setClearFeedback(null);
          setSelectedShopVouchers({});
          setSelectedPlatformCode('');
          syncCartState();
        } else {
          setShowClearConfirm(false);
          setClearConfirmSnapshot(null);
          setClearFeedback({
            kind: 'conflict',
            message:
              guestResult.errorCode === 'CART_OWNER_CHANGED'
                ? t('cart.clearOwnerChangedBanner')
                : t('cart.clearGuestChangedBanner'),
          });
          syncCartState();
        }
        return;
      }

      const expectedVersion =
        override?.expectedVersion !== undefined
          ? override.expectedVersion
          : boundSnapshot
            ? boundSnapshot.serverVersion
            : renderedCart.serverVersion;
      const snapshotItems = override?.snapshotItems || boundSnapshot?.items || renderedCart.items;
      const expectedItemsDigest = override ? undefined : boundSnapshot?.itemsDigest;

      const result = await cartService.clearCartVerified({
        token: currentUser?.session_token,
        memberId: currentUser?.id,
        expectedOwnerId: boundSnapshot ? boundSnapshot.ownerId : liveOwner,
        expectedVersion,
        expectedItemsDigest,
        clearOpId: override?.clearOpId || boundSnapshot?.clearOpId,
        snapshotItems,
      });

      if (result.ok) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback(null);
        setSelectedShopVouchers({});
        setSelectedPlatformCode('');
        syncCartState();
      } else if (result.outcome === 'unverified' || result.pendingReconcile) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'unverified',
          message: t('cart.clearUnverifiedBanner'),
        });
        syncCartState();
      } else if (result.outcome === 'conflict') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        const isClearedThenChanged = Boolean(result.idempotentReplay || result.cartChangedSinceClear);
        setClearFeedback({
          kind: 'conflict',
          reconcileStatus: isClearedThenChanged ? 'cleared_then_changed' : undefined,
          message: isClearedThenChanged
            ? t('cart.clearRecheckClearedThenChanged')
            : t('cart.clearConflictChangedBanner'),
        });
        syncCartState();
      } else if (result.outcome === 'precondition_required' || result.reloadRequired) {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'reload_required',
          message: t('cart.clearReloadRequiredBanner'),
        });
        syncCartState();
      } else if (result.outcome === 'version_required') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'unverified',
          message: t('cart.clearLoadVersionFailed'),
        });
        syncCartState();
      } else if (result.errorCode === 'CART_OWNER_CHANGED') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'conflict',
          message: t('cart.clearOwnerChangedBanner'),
        });
        syncCartState();
      } else {
        setClearFeedback({
          kind: 'rejected',
          message: result.error || t('cart.clearFailedError'),
          retryBaseVersion: result.baseVersion ?? expectedVersion,
        });
        syncCartState();
      }
    } finally {
      clearLockRef.current = false;
      setIsClearingCart(false);
    }
  };

  const handleConfirmClearCart = async () => {
    await executeClearAttempt();
  };

  const handleRetryRejectedClear = async () => {
    if (clearFeedback?.kind !== 'rejected') return;
    await executeClearAttempt({
      expectedVersion: clearFeedback.retryBaseVersion,
      clearOpId: clearFeedback.retryClearOpId,
    });
  };

  const handleRecheckCartFromServer = async () => {
    if (recheckLockRef.current || isReconcilingCart || isClearingCart) return;
    recheckLockRef.current = true;
    setIsReconcilingCart(true);
    try {
      const res = await cartService.reconcilePendingClear({
        memberId: currentUser?.id,
        token: currentUser?.session_token,
      });
      syncCartState();
      if (!res.ok || res.status === 'still_unverified') {
        setClearFeedback({
          kind: 'unverified',
          reconcileStatus: 'still_unverified',
          message: t('cart.clearUnverifiedBanner'),
        });
      } else if (res.status === 'confirmed_op_cleared') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setSelectedShopVouchers({});
        setSelectedPlatformCode('');
        setClearFeedback({
          kind: 'status',
          reconcileStatus: 'confirmed_op_cleared',
          message: t('cart.clearRecheckConfirmedEmpty'),
        });
      } else if (res.status === 'cart_currently_empty') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setSelectedShopVouchers({});
        setSelectedPlatformCode('');
        setClearFeedback({
          kind: 'status',
          reconcileStatus: 'cart_currently_empty',
          message: t('cart.cartCurrentlyEmptyNotice'),
        });
      } else if (res.status === 'cleared_then_changed') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'conflict',
          reconcileStatus: 'cleared_then_changed',
          message: t('cart.clearRecheckClearedThenChanged'),
        });
      } else if (res.status === 'cart_changed_review_required') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'conflict',
          reconcileStatus: 'cart_changed_review_required',
          message: t('cart.clearConflictChangedBanner'),
        });
      } else if (res.status === 'unchanged_at_base_version') {
        setShowClearConfirm(false);
        setClearConfirmSnapshot(null);
        setClearFeedback({
          kind: 'rejected',
          reconcileStatus: 'unchanged_at_base_version',
          message: t('cart.clearRecheckUnchangedCanRetry'),
          retryClearOpId: res.retryClearOpId,
          retryBaseVersion: res.retryBaseVersion,
        });
      } else {
        setClearFeedback(null);
      }
    } finally {
      recheckLockRef.current = false;
      setIsReconcilingCart(false);
    }
  };

  const handleConfirmLegacyMerge = async () => {
    if (isHandlingLegacyMerge) return;
    setIsHandlingLegacyMerge(true);
    try {
      await cartService.confirmLegacyMergeIntoCurrentAccount();
      syncCartState();
    } finally {
      setIsHandlingLegacyMerge(false);
    }
  };

  const handleDismissLegacyMerge = async () => {
    if (isHandlingLegacyMerge) return;
    setIsHandlingLegacyMerge(true);
    try {
      await cartService.dismissLegacyMerge();
      syncCartState();
    } finally {
      setIsHandlingLegacyMerge(false);
    }
  };

  const handleCopy = (text: string, key: string) => {
    if (!text) return;
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  // Helper auth headers
  const getHeaders = () => {
    const token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      currentUser?.session_token ||
      '';
    const h: Record<string, string> = { 'Content-Type': 'application/json' };
    if (token) {
      h['Authorization'] = `Bearer ${token}`;
    }
    return h;
  };

  useEffect(() => {
    if (isLoadingRisks) setRiskAckBySeller({});
  }, [isLoadingRisks]);

  useEffect(() => {
    if (!isOpen || !groupedProductKey) return;
    const onReturnToCart = () => {
      if (document.visibilityState === 'visible') retryRiskCheck();
    };
    window.addEventListener('focus', onReturnToCart);
    return () => window.removeEventListener('focus', onReturnToCart);
  }, [isOpen, groupedProductKey, retryRiskCheck]);

  const blockedSellerIdSet = useMemo(() => {
    const s = new Set<string>();
    for (const st of groupedStores) {
      const r = shopRisks[st.sellerId];
      if (r && (r.hard_blocked || r.risk_tier === 'BLOCKED')) {
        s.add(st.sellerId);
      }
    }
    return s;
  }, [groupedStores, shopRisks]);

  const eligibleStores = useMemo(
    () => groupedStores.filter((st) => !blockedSellerIdSet.has(st.sellerId)),
    [groupedStores, blockedSellerIdSet]
  );

  const eligibleItems = useMemo(
    () => cartItems.filter((item) => !blockedSellerIdSet.has(getSellerId(item))),
    [cartItems, blockedSellerIdSet, getSellerId]
  );

  const eligibleItemCount = useMemo(
    () => eligibleItems.reduce((sum, item) => sum + Math.max(1, Number(item.quantity) || 1), 0),
    [eligibleItems]
  );

  const eligibleTotalCore = useMemo(
    () =>
      eligibleItems.reduce(
        (sum, item) => sum + (Number(item.priceCore) || 0) * Math.max(1, Number(item.quantity) || 1),
        0
      ),
    [eligibleItems]
  );

  const eligiblePhysicalStores = useMemo(
    () => eligibleStores.filter((st) => st.items.some((i) => i.productType === 'physical')),
    [eligibleStores]
  );
  const hasEligiblePhysicalItems = eligiblePhysicalStores.length > 0;
  const perShopShippingFee = useMemo(
    () => (hasEligiblePhysicalItems ? shippingService.calculateFee(selectedCarrier, shippingAddress) : 0),
    [hasEligiblePhysicalItems, selectedCarrier, shippingAddress]
  );
  const shippingTotalCore = eligiblePhysicalStores.length * perShopShippingFee;

  useEffect(() => {
    if (!isOpen || !currentUser || !hasEligiblePhysicalItems) return;
    let cancelled = false;
    const fallbackDisplayName = currentUser.full_name || (currentUser as any)?.display_name || currentUser.displayName || '';
    if (!userEditedShippingRef.current.name && fallbackDisplayName) {
      setShippingName((prev) => (prev.trim() ? prev : String(fallbackDisplayName)));
    }
    if (!userEditedShippingRef.current.phone && currentUser.phone) {
      setShippingPhone((prev) => (prev.trim() ? prev : String(currentUser.phone)));
    }
    addressService
      .getAddresses()
      .then((addrs) => {
        if (cancelled) return;
        setSavedAddresses(addrs);
        if (addrs.length > 0) {
          const def = addrs.find((a) => a.is_default === 1) || addrs[0];
          if (def) {
            if (!userEditedShippingRef.current.name && def.recipient_name) {
              setShippingName((prev) => (prev.trim() ? prev : def.recipient_name));
            }
            if (!userEditedShippingRef.current.phone && def.phone_number) {
              setShippingPhone((prev) => (prev.trim() ? prev : def.phone_number));
            }
            const defAddr = def.full_address || def.detail_address;
            if (!userEditedShippingRef.current.address && defAddr) {
              setShippingAddress((prev) => (prev.trim() ? prev : defAddr));
            }
          }
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isOpen, currentUser?.id, hasEligiblePhysicalItems]);

  const voucherSummary = useMemo(() => {
    const shopDiscountBySeller: Record<string, number> = {};
    let totalShopDiscount = 0;

    for (const store of eligibleStores) {
      const codeUpper = String(selectedShopVouchers[store.sellerId] || '').toUpperCase().trim();
      if (!codeUpper) continue;
      const list = shopVouchersBySeller[store.sellerId] || [];
      const matched = list.find((v) => v.code.toUpperCase() === codeUpper);
      if (!matched) continue;
      const storeQty = store.items.reduce((s, it) => s + Math.max(1, Number(it.quantity) || 1), 0);
      if (store.subtotal < Number(matched.minOrderValue || 0)) continue;
      if (Number(matched.minQty || 1) > storeQty) continue;

      let d = 0;
      if (matched.discountType === 'percent') {
        d = Math.floor((store.subtotal * Number(matched.discountValue || 0)) / 100);
        if (matched.maxDiscount && matched.maxDiscount > 0) d = Math.min(d, matched.maxDiscount);
      } else {
        d = Number(matched.discountValue || 0);
      }
      d = Math.max(0, Math.min(d, Math.max(0, store.subtotal - store.items.length)));
      shopDiscountBySeller[store.sellerId] = d;
      totalShopDiscount += d;
    }

    let platformDiscount = 0;
    const platUpper = selectedPlatformCode.trim().toUpperCase();
    const hasAnyShopCode = eligibleStores.some((st) => String(selectedShopVouchers[st.sellerId] || '').trim().length > 0);
    if (platformWalletEnabled && checkoutChannel === 'CORE' && platUpper && (!hasAnyShopCode || allowPlatformShopStacking)) {
      const matchedPlat = platformVouchersList.find((v) => v.code.toUpperCase() === platUpper);
      if (matchedPlat && eligibleTotalCore >= Number(matchedPlat.minOrderValue || 0)) {
        let pd = 0;
        if (matchedPlat.discountType === 'percent') {
          pd = Math.round((eligibleTotalCore * Number(matchedPlat.discountValue || 0)) / 100);
          if (matchedPlat.maxDiscount && matchedPlat.maxDiscount > 0) pd = Math.min(pd, matchedPlat.maxDiscount);
        } else {
          pd = Number(matchedPlat.discountValue || 0);
        }
        const remainingAfterShop = Math.max(1, eligibleTotalCore - totalShopDiscount);
        platformDiscount = Math.max(0, Math.min(pd, Math.max(0, remainingAfterShop - 1)));
      }
    }

    const netItemsTotal = eligibleItems.length > 0 ? Math.max(1, eligibleTotalCore - totalShopDiscount - platformDiscount) : 0;
    const netTotal = eligibleItems.length > 0 ? netItemsTotal + shippingTotalCore : 0;
    return { shopDiscountBySeller, totalShopDiscount, platformDiscount, shippingTotalCore, netTotal };
  }, [
    eligibleStores,
    selectedShopVouchers,
    shopVouchersBySeller,
    checkoutChannel,
    platformWalletEnabled,
    selectedPlatformCode,
    allowPlatformShopStacking,
    platformVouchersList,
    eligibleTotalCore,
    eligibleItems.length,
    shippingTotalCore,
  ]);

  const hasBlockedShopInCart = blockedSellerIdSet.size > 0;

  const hasUnackedHighShopInCart = useMemo(
    () =>
      eligibleStores.some((st) => {
        const r = shopRisks[st.sellerId];
        return Boolean(r && r.risk_tier === 'HIGH' && !riskAckBySeller[st.sellerId]);
      }),
    [eligibleStores, shopRisks, riskAckBySeller]
  );

  // 1. Submit Multi-Order to create parent + child orders (strictly excluding BLOCKED shops)
  const handleCreateOrder = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }

    if (cartItems.length === 0 || isLoadingRisks) return;
    if (eligibleItems.length === 0) {
      setCheckoutError(t('cart.noEligibleItemsLeft'));
      return;
    }
    if (hasUnackedHighShopInCart) {
      setCheckoutError(t('shopRisk.highAckRequiredHint'));
      return;
    }

    const cleanShipName = shippingName.trim();
    const cleanShipPhone = shippingPhone.trim().replace(/\s+/g, '');
    const cleanShipAddress = shippingAddress.trim();
    const cleanShipNote = shippingNote.trim();

    if (hasEligiblePhysicalItems) {
      if (cleanShipName.length < 2) {
        const msg = t('cart.errors.missingShippingName');
        setShippingFieldError(msg);
        setCheckoutError(msg);
        shippingNameInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        shippingNameInputRef.current?.focus();
        return;
      }
      if (!/^(0|\+84)[35789][0-9]{8}$/.test(cleanShipPhone)) {
        const msg = t('cart.errors.invalidShippingPhone');
        setShippingFieldError(msg);
        setCheckoutError(msg);
        shippingPhoneInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        shippingPhoneInputRef.current?.focus();
        return;
      }
      if (cleanShipAddress.length < 6) {
        const msg = t('cart.errors.missingShippingAddress');
        setShippingFieldError(msg);
        setCheckoutError(msg);
        shippingAddressInputRef.current?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        shippingAddressInputRef.current?.focus();
        return;
      }
      setShippingFieldError('');
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(
            'pine_shipping_info',
            JSON.stringify({ name: cleanShipName, phone: cleanShipPhone, address: cleanShipAddress })
          );
        }
      } catch {}
    }

    setIsSubmitting(true);
    setCheckoutError('');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const itemsPayload = eligibleItems.map((i) => ({
        product_id: i.productId,
        quantity: Math.max(1, Number(i.quantity) || 1),
        variant_id: i.variantId || undefined,
        variant_name: i.variantName || undefined,
      }));
      const shopVouchersPayload: Record<string, string> = {};
      for (const store of eligibleStores) {
        const c = String(selectedShopVouchers[store.sellerId] || '').toUpperCase().trim();
        if (c) shopVouchersPayload[store.sellerId] = c;
      }

      const res = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          items: itemsPayload,
          shop_vouchers: Object.keys(shopVouchersPayload).length > 0 ? shopVouchersPayload : undefined,
          platform_voucher_code:
            platformWalletEnabled && checkoutChannel === 'CORE' && selectedPlatformCode.trim()
              ? selectedPlatformCode.trim().toUpperCase()
              : undefined,
          payment_preference: !platformWalletEnabled && checkoutChannel === 'CORE' ? 'QR' : checkoutChannel,
          sponsored_attributions: getActiveSponsoredAttributions(),
          risk_acknowledged_seller_ids: Object.keys(riskAckBySeller).filter(
            (sid) => riskAckBySeller[sid] && !blockedSellerIdSet.has(sid)
          ),
          ...(hasEligiblePhysicalItems
            ? {
                shipping_name: cleanShipName,
                shipping_phone: cleanShipPhone,
                shipping_address: cleanShipAddress,
                shipping_note: cleanShipNote || undefined,
                shipping_carrier: selectedCarrier,
                shipping_fee: perShopShippingFee,
              }
            : {}),
        }),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      let data: any = {};
      try {
        data = await res.json();
      } catch {
        throw new Error(t('cart.errors.invalidServerResponse'));
      }

      if (!res.ok || !data.success) {
        // A seller can be blocked after the drawer's last check; refresh the split without resubmitting.
        if (res.status === 400 || res.status === 403) retryRiskCheck();
        setCheckoutError(
          mapPlatformWalletErrorCode(
            data.code || data.error,
            t,
            data.error || t('cart.errors.createMultiOrderFailed')
          )
        );
        return;
      }

      // Success: active parent order created!
      setActiveParentOrder(data.parent_order);
      setActiveChildOrders(data.child_orders || []);
      setActiveShopGroups(Array.isArray(data.shop_groups) ? data.shop_groups : []);
      setVerifySepayMsg('');
      const hasAnyQrGroup = Array.isArray(data.shop_groups)
        ? data.shop_groups.some(
            (g: any) =>
              g.qr_allowed ||
              g.momo_allowed ||
              g.crypto_allowed ||
              g.alipay_allowed ||
              g.available_gateways?.crypto ||
              g.available_gateways?.alipay
          )
        : (data.child_orders || []).some(
            (c: any) => c.qr_allowed || c.momo_allowed || c.crypto_allowed || c.alipay_allowed
          );
      setMomoSessions({});
      setCryptoSessions({});
      setAlipaySessions({});
      setPaymentMode(!platformWalletEnabled ? 'QR' : (checkoutChannel !== 'CORE' && hasAnyQrGroup ? 'QR' : 'CORE'));
      setSecondsLeft(data.parent_order.seconds_left || (checkoutChannel === 'CRYPTO' ? 1800 : 900));
      // Remove only checked-out eligible items (keeping any excluded blocked items unless user deletes them)
      for (const item of eligibleItems) {
        cartService.removeFromCart(item.productId, item.variantId);
      }
      syncCartState();
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setCheckoutError(t('cart.errors.createOrderTimeout'));
      } else {
        setCheckoutError(err?.message || t('cart.errors.createOrderConnection'));
      }
    } finally {
      clearTimeout(timeoutId);
      setIsSubmitting(false);
    }
  };

  // 2. Pay Multi-Order with Core Wallet
  const handlePayWithCore = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!activeParentOrder) return;

    setIsPayingCore(true);
    setCorePayError('');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);

    try {
      const res = await fetch(`/api/seller-orders/multi/${activeParentOrder.id}/pay-core`, {
        method: 'POST',
        headers: getHeaders(),
        signal: controller.signal,
      });

      clearTimeout(timeoutId);

      let data: any = {};
      try {
        data = await res.json();
      } catch {
        throw new Error(t('cart.errors.invalidCorePayResponse'));
      }

      if (!res.ok || !data.success) {
        setCorePayError(
          mapPlatformWalletErrorCode(data.code || data.error, t, data.error || t('cart.errors.corePayFailed'))
        );
        return;
      }

      // Successful payment!
      setActiveParentOrder((prev: any) => ({ ...prev, status: 'PAID' }));
      if (Array.isArray(data.child_orders)) {
        setActiveChildOrders((prevChildren) => {
          const prevMap = new Map<string, any>();
          for (const prevCo of Array.isArray(prevChildren) ? prevChildren : []) {
            const prevId = getChildOrderId(prevCo);
            if (prevId) prevMap.set(prevId, prevCo);
          }
          return data.child_orders.map((rawCo: any) => {
            const cid = getChildOrderId(rawCo);
            const existing = cid ? prevMap.get(cid) : null;
            return {
              ...(existing || {}),
              ...rawCo,
              id: cid || existing?.id || '',
              child_order_id: cid || existing?.child_order_id || '',
              seller_name: rawCo?.seller_name || existing?.seller_name || '',
              shipping_carrier: rawCo?.shipping_carrier || existing?.shipping_carrier || null,
              shipping_address: rawCo?.shipping_address || existing?.shipping_address || null,
              shipping_fee:
                typeof rawCo?.shipping_fee === 'number'
                  ? rawCo.shipping_fee
                  : Number(existing?.shipping_fee || 0),
              tracking_code: rawCo?.tracking_code || existing?.tracking_code || null,
            };
          });
        });
      }

      // Update local wallet balance immediately
      if (typeof data.new_balance === 'number') {
        const u = dataService.getCurrentUser();
        if (u) {
          u.wallet_balance = data.new_balance;
          dataService.saveCurrentUser(u);
        }
      }
      dataService.refreshCurrentUserBalance().catch(() => {});
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setCorePayError(t('cart.errors.corePayTimeout'));
      } else {
        setCorePayError(err?.message || t('cart.errors.corePayConnection'));
      }
    } finally {
      clearTimeout(timeoutId);
      setIsPayingCore(false);
    }
  };

  // 3. On-demand SePay API Token check for Seller Direct QR orders
  const handleVerifyDirectSepay = async () => {
    if (!activeParentOrder) return;
    setIsVerifyingSepay(true);
    setVerifySepayMsg('');
    try {
      const res = await fetch(`/api/seller-orders/multi/${activeParentOrder.id}/verify-sepay`, {
        method: 'POST',
        headers: getHeaders(),
      });
      const data = await res.json().catch(() => ({}));
      if (data.matched) {
        const pollRes = await fetch(`/api/seller-orders/multi/${activeParentOrder.id}`, { headers: getHeaders() });
        const pollData = await pollRes.json().catch(() => ({}));
        if (pollData.success && pollData.parent_order) {
          setActiveParentOrder(pollData.parent_order);
          setActiveChildOrders(pollData.child_orders || []);
          if (Array.isArray(pollData.shop_groups)) setActiveShopGroups(pollData.shop_groups);
        }
        setVerifySepayMsg(t('cart.verifySepayMatched'));
      } else {
        setVerifySepayMsg(data.message || t('cart.verifySepayPending'));
      }
    } catch {
      setVerifySepayMsg(t('cart.errors.createOrderConnection'));
    } finally {
      setIsVerifyingSepay(false);
    }
  };

  // 3b. Initialize MoMo Direct Payment Session for a specific Shop Group
  const handleInitMomoForShop = async (sellerId: string) => {
    if (!activeParentOrder?.id) return;
    setInitingMomoSellerId(sellerId);
    setCorePayError('');
    try {
      const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentOrder.id)}/gateway-init`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          gateway: 'MOMO',
          seller_id: sellerId,
          redirect_url: `${window.location.origin}/?gateway_return=momo&order_id=${encodeURIComponent(activeParentOrder.id)}&seller_id=${encodeURIComponent(sellerId)}`,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.pay_url) {
        setCorePayError(
          mapPlatformWalletErrorCode(data.code || data.error, t, data.error || t('sellerMomo.momoFallbackHint'))
        );
        return;
      }
      setMomoSessions((prev) => ({
        ...prev,
        [sellerId]: {
          payUrl: data.pay_url,
          qrCodeUrl: data.qr_code_url || null,
          orderRef: data.order_ref,
          amount: Number(data.amount_vnd || 0),
          fallbackMethods: Array.isArray(data.fallback_methods)
            ? data.fallback_methods
            : (platformWalletEnabled ? ['CORE'] : []),
        },
      }));
    } catch {
      setCorePayError(t('sellerMomo.connectionError'));
    } finally {
      setInitingMomoSellerId(null);
    }
  };

  const handleInitUniversalQrForShop = async (sellerId: string, gatewayId?: string) => {
    if (!activeParentOrder?.id) return;
    setInitingUniversalQrBySeller((prev) => ({ ...prev, [sellerId]: true }));
    setCorePayError('');
    try {
      const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentOrder.id)}/gateway-init`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          gateway: 'UNIVERSAL_QR',
          seller_id: sellerId,
          gateway_id: gatewayId || selectedUniversalQrBySeller[sellerId] || undefined,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || !data.intent_id) {
        setCorePayError(data.error || t('universalQrCheckout.connectionError'));
        return;
      }
      setUniversalQrSessions((prev) => ({ ...prev, [sellerId]: data as UniversalQrSessionData }));
    } catch {
      setCorePayError(t('universalQrCheckout.connectionError'));
    } finally {
      setInitingUniversalQrBySeller((prev) => ({ ...prev, [sellerId]: false }));
    }
  };

  // 3c. Initialize Crypto / Alipay Direct Payment Session for a specific Shop Group
  const handleInitDirectGatewayForShop = async (sellerId: string, gateway: 'CRYPTO' | 'ALIPAY') => {
    if (!activeParentOrder?.id) return;
    setInitingGatewayBySeller((prev) => ({ ...prev, [sellerId]: gateway }));
    setCorePayError('');
    try {
      const returnParam = gateway === 'CRYPTO' ? 'crypto' : 'alipay';
      const activeGroupCoins = activeShopGroups.find(
        (g) => String(g?.payee_seller_id || g?.seller_id || '').trim() === sellerId
      )?.crypto_accepted_currencies;
      const fallbackCoins = activeGroupCoins || storeGatewayMeta[sellerId]?.crypto_accepted_currencies;
      const coin = selectedCryptoCoinBySeller[sellerId] || (fallbackCoins && fallbackCoins[0]) || 'USDTTRC20';
      const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentOrder.id)}/gateway-init`, {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          gateway,
          seller_id: sellerId,
          pay_currency: gateway === 'CRYPTO' ? coin : undefined,
          redirect_url: `${window.location.origin}/?gateway_return=${returnParam}&order_id=${encodeURIComponent(activeParentOrder.id)}&seller_id=${encodeURIComponent(sellerId)}`,
        }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (!res.ok || !data.success || (!data.pay_url && !data.qr_code_url && !data.pay_address)) {
        setCorePayError(
          mapPlatformWalletErrorCode(
            data.code || data.error,
            t,
            data.error || (gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'))
          )
        );
        return;
      }
      const rawQrUrl = String(data.qr_code_url || '').trim();
      const isQrImg = /^data:image\//i.test(rawQrUrl) || /\.(png|svg|webp|jpg|jpeg)(\?|$)/i.test(rawQrUrl);
      const qrSource = String(data.pay_address || (!isQrImg && rawQrUrl) || data.pay_url || '').trim();
      let localQr: string | null = null;
      if (qrSource) {
        try {
          localQr = await QRCode.toDataURL(qrSource, {
            width: 200,
            margin: 1,
            color: { dark: '#0b0d19', light: '#ffffff' },
          });
        } catch {}
      }
      if (data.expires_at) {
        const nextSecs = Math.max(0, Math.floor((new Date(data.expires_at).getTime() - Date.now()) / 1000));
        if (nextSecs > secondsLeft) setSecondsLeft(nextSecs);
      }
      const fallbackMethods = Array.isArray(data.fallback_methods)
        ? data.fallback_methods
        : platformWalletEnabled
          ? ['CORE']
          : [];
      if (gateway === 'CRYPTO') {
        setCryptoSessions((prev) => ({
          ...prev,
          [sellerId]: {
            provider: String(data.provider || 'CRYPTO'),
            payUrl: data.pay_url || null,
            qrCodeUrl: isQrImg ? rawQrUrl : null,
            localQrDataUrl: localQr,
            payAddress: data.pay_address || null,
            payAmountCrypto: data.pay_amount_crypto ?? null,
            payCurrency: data.pay_currency || coin,
            amountVnd: Number(data.amount_vnd || 0),
            amountForeign: data.amount_foreign ?? null,
            currencyForeign: data.currency_foreign || 'USD',
            fxRate: data.fx_rate ? Number(data.fx_rate) : null,
            fallbackMethods,
          },
        }));
      } else {
        setAlipaySessions((prev) => ({
          ...prev,
          [sellerId]: {
            provider: String(data.provider || 'ALIPAY'),
            payUrl: data.pay_url || null,
            qrCodeUrl: isQrImg ? rawQrUrl : null,
            localQrDataUrl: localQr,
            deeplink: data.deeplink || null,
            amountVnd: Number(data.amount_vnd || 0),
            amountForeign: data.amount_foreign ?? null,
            currencyForeign: data.currency_foreign || 'CNY',
            fxRate: data.fx_rate ? Number(data.fx_rate) : null,
            fallbackMethods,
          },
        }));
      }
    } catch {
      setCorePayError(gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'));
    } finally {
      setInitingGatewayBySeller((prev) => ({ ...prev, [sellerId]: null }));
    }
  };

  const userBalance = Number(currentUser?.wallet_balance || 0);
  const isPaid = activeParentOrder?.status === 'PAID' || activeParentOrder?.status === 'COMPLETED';
  const isAllPhysicalOrder =
    activeChildOrders.length > 0 && activeChildOrders.every((co) => co.product_type === 'physical');

  const primaryPhysicalOrderIdBySeller = useMemo(() => {
    const map = new Map<string, string>();
    const grouped = new Map<string, any[]>();
    for (const co of Array.isArray(activeChildOrders) ? activeChildOrders : []) {
      if (co?.product_type !== 'physical') continue;
      const cid = getChildOrderId(co);
      if (!cid) continue;
      const sellerKey = String(co.seller_id || cid);
      const list = grouped.get(sellerKey) || [];
      list.push(co);
      grouped.set(sellerKey, list);
    }
    grouped.forEach((shopChildren, sellerKey) => {
      const primary = shopChildren.find((c) => Number(c?.shipping_fee || 0) > 0) || shopChildren[0];
      const primaryId = getChildOrderId(primary);
      if (primaryId) map.set(sellerKey, primaryId);
    });
    return map;
  }, [activeChildOrders]);

  // Auto-request authoritative server waybill once per PAID physical shop (1 waybill / shop / shipping fee, 0 fake client codes)
  useEffect(() => {
    if (!Array.isArray(activeChildOrders) || activeChildOrders.length === 0) return;
    const paidPhysicalChildren = activeChildOrders.filter((co) => {
      if (co?.product_type !== 'physical') return false;
      const cid = getChildOrderId(co);
      if (!cid) return false;
      if (isPaid) return true;
      return isChildOrderPaid(co?.status);
    });
    if (paidPhysicalChildren.length === 0) return;

    // Group paid physical child orders by seller_id so multi-unit same-shop carts dispatch 1 waybill per paid shipping fee
    const bySeller = new Map<string, any[]>();
    for (const co of paidPhysicalChildren) {
      const sellerKey = String(co.seller_id || getChildOrderId(co));
      const list = bySeller.get(sellerKey) || [];
      list.push(co);
      bySeller.set(sellerKey, list);
    }

    bySeller.forEach((shopChildren, sellerKey) => {
      const primaryChild =
        shopChildren.find((c) => Number(c?.shipping_fee || 0) > 0) || shopChildren[0];
      const primaryCid = getChildOrderId(primaryChild);
      if (!primaryCid) return;
      const siblingIds = shopChildren.map((c) => getChildOrderId(c)).filter(Boolean);
      const requestKey = `seller:${sellerKey}:${primaryCid}`;
      if (waybillRequestedIdsRef.current.has(requestKey)) return;
      waybillRequestedIdsRef.current.add(requestKey);

      const carrier = (['GHTK', 'GHN', 'VTP'].includes(String(primaryChild.shipping_carrier || '').toUpperCase())
        ? String(primaryChild.shipping_carrier).toUpperCase()
        : selectedCarrier) as CarrierCode;

      void shippingService
        .requestServerWaybill(primaryCid, {
          carrierCode: carrier,
          shipmentOpId: `shipop_cart_${primaryCid}`,
        })
        .then((shipRes) => {
          const entry = {
            trackingCode: shipRes.waybillCreated && shipRes.record?.trackingCode ? shipRes.record.trackingCode : '',
            state:
              shipRes.waybillCreated && shipRes.record?.trackingCode
                ? 'CONFIRMED'
                : shipRes.code === 'CARRIER_TIMEOUT'
                  ? 'TIMEOUT_UNVERIFIED'
                  : 'AWAITING_WAYBILL',
            record: shipRes.record || null,
            primaryOrderId: primaryCid,
          };
          setCartWaybillsByOrderId((prev) => {
            const next = { ...prev };
            for (const sid of siblingIds) {
              next[sid] = entry;
            }
            return next;
          });
        })
        .catch(() => {});
    });
  }, [isPaid, activeChildOrders, selectedCarrier]);
  const formatTime = (secs: number) => {
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  if (!isOpen) return null;

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="cart-drawer-title"
      backdropTone="subtle"
      containerClassName="items-end sm:items-stretch sm:justify-end p-0 animate-fade-in"
      panelClassName="bg-white dark:bg-slate-900 border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-none sm:rounded-l-2xl w-full sm:max-w-lg max-h-[92dvh] sm:max-h-[100dvh] sm:h-[100dvh] flex flex-col shadow-2xl overflow-hidden animate-in fade-in duration-200"
    >
        {/* Modal Header (Shopee Style) */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-white dark:bg-slate-900 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/20 flex items-center justify-center shrink-0">
              <ShoppingCart className="w-5 h-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h1 id="cart-drawer-title" className="text-base font-bold text-slate-900 dark:text-slate-100 truncate">
                  {t('cart.multiStoreTitle')}
                </h1>
                {totalItemCount > 0 && !activeParentOrder && (
                  <span className="px-2 py-0.5 rounded-full text-[11px] font-bold bg-[#ee4d2d] text-white shrink-0">
                    {totalItemCount === 1
                      ? t('cart.itemCountSingular', { count: 1 })
                      : t('cart.itemCountPlural', { count: totalItemCount })}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {!activeParentOrder
                  ? t('cart.subtitleCombine')
                  : t('cart.masterOrderPrefix', { code: activeParentOrder.parent_order_code || activeParentOrder.id })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {!activeParentOrder && cartItems.length > 0 && (
              <button
                ref={clearTriggerBtnRef}
                type="button"
                data-testid="cart-clear-all-btn"
                disabled={isClearingCart || isReconcilingCart || isPreparingClear || clearFeedback?.kind === 'unverified'}
                aria-expanded={showClearConfirm}
                onClick={handleRequestClearCart}
                className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-[#d0011b] px-2 py-1 rounded-lg hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                title={t('cart.clearAllTitle')}
              >
                {isPreparingClear ? t('cart.preparingClearBtn') : t('cart.clearAll')}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] touch-target-44 flex items-center justify-center p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label={t('common.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-5 space-y-4 bg-[#f5f5f5] dark:bg-slate-950/60">
          {!activeParentOrder && cartItems.length > 0 && showClearConfirm && (
            <div
              data-testid="cart-clear-confirm-panel"
              role="region"
              aria-label={t('cart.clearConfirmTitle')}
              className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 space-y-2.5"
            >
              <div className="flex items-start gap-2.5">
                <Trash2 className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-bold text-rose-800 dark:text-rose-200">
                    {t('cart.clearConfirmTitle')}
                  </div>
                  <p className="text-[11px] text-rose-700 dark:text-rose-300 mt-0.5">
                    {(() => {
                      const clearCount = clearConfirmSnapshot
                        ? clearConfirmSnapshot.items.reduce(
                            (sum, item) => sum + Math.max(1, Number(item.quantity) || 1),
                            0
                          )
                        : totalItemCount;
                      return clearCount === 1
                        ? t('cart.clearConfirmDescSingular')
                        : t('cart.clearConfirmDesc', { count: clearCount });
                    })()}
                  </p>
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  ref={clearCancelBtnRef}
                  type="button"
                  data-testid="cart-clear-cancel-btn"
                  disabled={isClearingCart}
                  onClick={handleCancelClearCart}
                  className="px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {t('cart.clearCancelBtn')}
                </button>
                <button
                  type="button"
                  data-testid="cart-clear-confirm-btn"
                  disabled={isClearingCart}
                  onClick={handleConfirmClearCart}
                  className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isClearingCart ? t('cart.clearingBtn') : t('cart.clearConfirmBtn')}
                </button>
              </div>
            </div>
          )}

          {!activeParentOrder && clearFeedback && (
            <div
              data-testid={
                clearFeedback.kind === 'status' ? 'cart-clear-status-banner' : 'cart-clear-error-banner'
              }
              data-clear-outcome={clearFeedback.kind}
              data-reconcile-status={clearFeedback.reconcileStatus || ''}
              role={clearFeedback.kind === 'status' ? 'status' : 'alert'}
              className={`flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl border text-xs ${
                clearFeedback.kind === 'status'
                  ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                  : clearFeedback.kind === 'unverified' || clearFeedback.kind === 'conflict' || clearFeedback.kind === 'reload_required'
                    ? 'bg-amber-50 dark:bg-amber-950/40 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200'
                    : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300'
              }`}
            >
              <div className="flex items-start gap-2 min-w-0 flex-1">
                {clearFeedback.kind === 'status' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                )}
                <span className="break-words">{clearFeedback.message}</span>
              </div>
              {clearFeedback.kind === 'unverified' && (
                <button
                  type="button"
                  data-testid="cart-clear-recheck-btn"
                  disabled={isReconcilingCart || isClearingCart}
                  onClick={handleRecheckCartFromServer}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {isReconcilingCart ? t('cart.recheckingCartBtn') : t('cart.recheckCartBtn')}
                </button>
              )}
              {clearFeedback.kind === 'rejected' && (
                <button
                  type="button"
                  data-testid="cart-clear-retry-btn"
                  disabled={isClearingCart || isReconcilingCart}
                  onClick={handleRetryRejectedClear}
                  className="px-2.5 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-bold cursor-pointer shrink-0 disabled:opacity-50"
                >
                  {t('cart.retryClearBtn')}
                </button>
              )}
              {clearFeedback.kind === 'reload_required' && (
                <button
                  type="button"
                  data-testid="cart-clear-reload-btn"
                  onClick={() => window.location.reload()}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer shrink-0"
                >
                  {t('cart.reloadPageBtn')}
                </button>
              )}
            </div>
          )}

          {!activeParentOrder && legacyUnscopedMerge && (
            <div
              data-testid="cart-legacy-merge-review-banner"
              role="region"
              aria-label={t('cart.legacyMergeBannerTitle', { count: legacyUnscopedMerge.items.length })}
              className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-300 dark:border-amber-700 text-xs text-amber-900 dark:text-amber-200 space-y-2"
            >
              <div className="font-bold">
                {t('cart.legacyMergeBannerTitle', { count: legacyUnscopedMerge.items.length })}
              </div>
              <p className="text-[11px] leading-relaxed">
                {t('cart.legacyMergeBannerDesc')}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  data-testid="cart-legacy-merge-dismiss-btn"
                  disabled={isHandlingLegacyMerge}
                  onClick={handleDismissLegacyMerge}
                  className="px-2.5 py-1 rounded-lg border border-amber-300 dark:border-amber-700 bg-white dark:bg-slate-900 text-amber-900 dark:text-amber-200 font-semibold cursor-pointer disabled:opacity-50"
                >
                  {t('cart.legacyMergeDismissBtn')}
                </button>
                <button
                  type="button"
                  data-testid="cart-legacy-merge-confirm-btn"
                  disabled={isHandlingLegacyMerge}
                  onClick={handleConfirmLegacyMerge}
                  className="px-2.5 py-1 rounded-lg bg-amber-600 hover:bg-amber-700 text-white font-bold cursor-pointer disabled:opacity-50"
                >
                  {t('cart.legacyMergeConfirmBtn')}
                </button>
              </div>
            </div>
          )}

          {!activeParentOrder && rejectedOpNotices.length > 0 && (
            <div
              data-testid="cart-rejected-ops-banner"
              role="alert"
              className="p-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold">{t('cart.rejectedOpBannerTitle')}</span>
                <button
                  type="button"
                  data-testid="cart-rejected-ops-dismiss-btn"
                  onClick={() => {
                    void cartService.dismissRejectedOpNotices().then(() => syncCartState());
                  }}
                  className="px-2 py-0.5 rounded-md border border-rose-300 dark:border-rose-700 bg-white dark:bg-slate-900 text-[11px] font-semibold cursor-pointer shrink-0"
                >
                  {t('cart.dismissNoticeBtn')}
                </button>
              </div>
              <ul className="space-y-1 text-[11px] list-disc pl-4">
                {rejectedOpNotices.map((n) => (
                  <li key={n.opId} data-rejected-reason={n.reason}>
                    {n.reason === 'reconcile_required'
                      ? t('cart.rejectedOpReconcileRequired', { product: n.productName })
                      : t('cart.rejectedOpServerDenied', { product: n.productName })}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!activeParentOrder && unmergedLocalCount > 0 && (
            <div
              data-testid="cart-unmerged-local-banner"
              role="status"
              className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 text-[11px] text-slate-700 dark:text-slate-300"
            >
              <span className="break-words flex-1 min-w-0">
                {t('cart.unmergedLocalNotice', { count: unmergedLocalCount })}
              </span>
              <button
                type="button"
                onClick={() => {
                  cartService.clearUnmergedLocalItems();
                  syncCartState();
                }}
                className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-600 bg-white dark:bg-slate-900 font-semibold cursor-pointer shrink-0"
              >
                {t('cart.dismissNoticeBtn')}
              </button>
            </div>
          )}
          {/* SCENARIO A: Viewing Active Order (Payment or Delivery Screen) */}
          {activeParentOrder ? (
            <div className="space-y-4">
              {/* Status Header Banner */}
              {isPaid ? (
                <div className="p-4 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0">
                    <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="font-bold text-sm text-slate-900 dark:text-foreground flex items-center gap-1.5">
                      {isAllPhysicalOrder ? t('cart.paidSuccessPhysicalTitle') : t('cart.paidSuccessTitle')}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-muted-foreground mt-0.5">
                      {isAllPhysicalOrder ? t('cart.paidSuccessPhysicalDesc') : t('cart.paidSuccessDesc')}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-amber-100 dark:bg-amber-500/20 text-amber-700 dark:text-amber-400 flex items-center justify-center shrink-0">
                      <Clock className="w-5 h-5 animate-spin" aria-hidden="true" />
                    </div>
                    <div>
                      <div className="font-bold text-sm text-slate-900 dark:text-foreground">
                        {t('cart.awaitingPaymentTitle')}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-muted-foreground">
                        {t('cart.masterOrderLabel')} <span className="font-mono font-semibold text-slate-900 dark:text-foreground">{activeParentOrder.parent_order_code}</span>
                      </div>
                    </div>
                  </div>

                  <div className="text-right shrink-0">
                    <div className="text-[10px] text-slate-600 dark:text-muted-foreground font-semibold uppercase">
                      {t('cart.expiresIn')}
                    </div>
                    <div className="font-mono text-base font-black text-[#ee4d2d]">
                      {formatTime(secondsLeft)}
                    </div>
                  </div>
                </div>
              )}

              {/* PAYMENT SECTION (If Not Paid) */}
              {!isPaid && (
                <div className="space-y-3">
                  {/* Mode Selector Tabs */}
                  {platformWalletEnabled && (
                    <div className="grid grid-cols-2 gap-2 p-1 bg-slate-200/70 dark:bg-muted/60 rounded-xl border border-slate-200 dark:border-border">
                      <button
                        type="button"
                        onClick={() => setPaymentMode('CORE')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          paymentMode === 'CORE'
                            ? 'bg-white dark:bg-card text-[#ee4d2d] shadow-xs border border-[#ee4d2d]/40'
                            : 'text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
                        }`}
                      >
                        <Wallet className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                        <span className="truncate">{t('cart.coreWalletTab', { balance: userBalance.toLocaleString() })}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPaymentMode('QR')}
                        className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-2 cursor-pointer ${
                          paymentMode === 'QR'
                            ? 'bg-white dark:bg-card text-[#ee4d2d] shadow-xs border border-[#ee4d2d]/40'
                            : 'text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
                        }`}
                      >
                        <QrCode className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="truncate">{t('cart.vietqrTab')}</span>
                      </button>
                    </div>
                  )}

                  {corePayError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-destructive/10 border border-rose-200 dark:border-destructive/20 text-rose-700 dark:text-destructive text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{corePayError}</span>
                    </div>
                  )}

                  {/* Mode 1: Core Wallet Payment */}
                  {platformWalletEnabled && paymentMode === 'CORE' && (
                    <div className="p-4 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-muted-foreground">{t('cart.orderTotalLabel')}</span>
                        <span className="font-bold text-[#ee4d2d] text-sm">
                          {Number(activeParentOrder.total_amount).toLocaleString()} Core
                        </span>
                      </div>
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-slate-600 dark:text-muted-foreground">{t('cart.yourWalletBalanceLabel')}</span>
                        <span
                          className={`font-bold text-sm ${
                            userBalance >= Number(activeParentOrder.total_amount)
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-rose-600 dark:text-destructive'
                          }`}
                        >
                          {userBalance.toLocaleString()} Core
                        </span>
                      </div>

                      {userBalance >= Number(activeParentOrder.total_amount) ? (
                        <button
                          type="button"
                          disabled={isPayingCore}
                          onClick={handlePayWithCore}
                          className="w-full py-2.5 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                        >
                          {isPayingCore ? (
                            <>
                              <RefreshCw className="w-4 h-4 animate-spin" /> {t('cart.deductingWallet')}
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-4 h-4" /> {t('cart.confirmCorePayment', { amount: Number(activeParentOrder.total_amount).toLocaleString() })}
                            </>
                          )}
                        </button>
                      ) : (
                        <div className="space-y-2">
                          <p className="text-[11px] text-rose-600 dark:text-destructive text-center">
                            {t('cart.insufficientWalletShort', { shortage: (Number(activeParentOrder.total_amount) - userBalance).toLocaleString() })}
                          </p>
                          <button
                            type="button"
                            onClick={onOpenWallet}
                            className="w-full py-2.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-slate-950 text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Wallet className="w-4 h-4" /> {t('cart.topUpCoreWallet')}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Mode 2: VietQR Direct Seller Banking Payment (Grouped per Shop) */}
                  {(paymentMode === 'QR' || !platformWalletEnabled) && (
                    <div className="space-y-3">
                      <div className="p-3 rounded-xl bg-white dark:bg-muted/60 border border-slate-200 dark:border-border text-[11px] text-slate-600 dark:text-muted-foreground leading-relaxed">
                        {t('cart.qrTransferHint')}
                      </div>

                      {verifySepayMsg && (
                        <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-[11px] text-emerald-800 dark:text-emerald-300 font-medium">
                          {verifySepayMsg}
                        </div>
                      )}

                      <div className="space-y-3">
                        {activeShopGroups.length > 0
                          ? activeShopGroups.map((grp) => {
                              const groupSellerId = String(grp.seller_id || '').trim();
                              const payeeSellerId = String(grp.payee_seller_id || groupSellerId).trim();
                              const hasDistinctPayee = Boolean(
                                grp.payee_seller_id && groupSellerId && grp.payee_seller_id !== groupSellerId
                              );
                              const displayShopName = String(
                                grp.display_seller_name || grp.seller_name || payeeSellerId || ''
                              );
                              const payeeShopName = String(
                                grp.payee_seller_name || grp.seller_name || grp.payee_seller_id || ''
                              );
                              const groupOrderIds = Array.isArray(grp.order_ids)
                                ? grp.order_ids.map((id: any) => String(id))
                                : [];
                              const grpChildren = activeChildOrders.filter((c) => {
                                if (groupOrderIds.length > 0) {
                                  return groupOrderIds.includes(getChildOrderId(c));
                                }
                                const childPayee = String(c.gateway_payee_seller_id || c.seller_id || '').trim();
                                return (payeeSellerId && childPayee === payeeSellerId) || c.seller_id === groupSellerId;
                              });
                              const grpAllPaid =
                                grpChildren.length > 0 &&
                                grpChildren.every((c) => isChildOrderPaid(c.status));
                              const qrKey = `shop_${payeeSellerId}`;
                              return (
                                <div
                                  key={`${payeeSellerId}_${groupSellerId}`}
                                  className="p-4 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border space-y-3"
                                >
                                  <div className="flex items-center justify-between border-b border-slate-200 dark:border-border/60 pb-2 gap-2">
                                    <div className="min-w-0">
                                      <div className="text-xs font-bold text-slate-900 dark:text-foreground truncate">
                                        {t('cart.shopPrefix')} {displayShopName} ({grpChildren.length})
                                      </div>
                                      {hasDistinctPayee && (
                                        <div className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 max-w-full">
                                          <ShieldCheck className="w-3 h-3 shrink-0" />
                                          <span className="truncate">
                                            {t('checkout.direct_supplier_payee', {
                                              payee_seller_name: payeeShopName,
                                            })}
                                          </span>
                                        </div>
                                      )}
                                      <div className="text-[10px] text-slate-500 dark:text-muted-foreground truncate">
                                        {grpChildren.map((c) => c.product_name).join(' • ')}
                                      </div>
                                    </div>
                                    <span
                                      className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                        grpAllPaid
                                          ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                                          : 'bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-400'
                                      }`}
                                    >
                                      {grpAllPaid ? t('cart.statusPaid') : t('cart.statusAwaitingTransfer')}
                                    </span>
                                  </div>

                                  {!grpAllPaid ? (
                                    (() => {
                                      const gwMeta = storeGatewayMeta[payeeSellerId] || storeGatewayMeta[groupSellerId];
                                      const canUseMomo =
                                        Boolean(grp.momo_allowed || grp.available_gateways?.momo) && !activeParentOrder?.platform_voucher_code;
                                      const canUseCrypto =
                                        Boolean(grp.crypto_allowed || grp.available_gateways?.crypto) && !activeParentOrder?.platform_voucher_code;
                                      const canUseAlipay =
                                        Boolean(grp.alipay_allowed || grp.available_gateways?.alipay) && !activeParentOrder?.platform_voucher_code;
                                      const canUseUniversalQr =
                                        Boolean(
                                          grp.universal_qr_allowed ||
                                            grp.available_gateways?.universal_qr ||
                                            (Array.isArray(grp.universal_qr_gateways) && grp.universal_qr_gateways.length > 0) ||
                                            gwMeta?.universal_qr
                                        ) && !activeParentOrder?.platform_voucher_code;
                                      const hasSepayQr = Boolean(grp.qr_allowed && grp.qr_payload);
                                      const groupAmountVnd = Math.round(Number(grp.total_amount || 0));
                                      const isBelowMomoMin = groupAmountVnd < 1000;
                                      const grpFx = grp.fx_rates || activeParentOrder?.fx_rates || gwMeta?.fx_rates || {
                                        vnd_per_usd: 25500,
                                        vnd_per_cny: 3550,
                                        fx_spread_pct: 0.5,
                                      };
                                      const grpSpreadBps = Math.round(Math.max(0, Number(grpFx.fx_spread_pct || 0)) * 100);
                                      const grpUsdBase = Math.max(1, Math.round(Number(grpFx.vnd_per_usd || 25500)));
                                      const grpCnyBase = Math.max(1, Math.round(Number(grpFx.vnd_per_cny || 3550)));
                                      const grpUsdRate = Math.max(1, Math.round(grpUsdBase / (1 + grpSpreadBps / 10000)));
                                      const grpCnyRate = Math.max(1, Math.round(grpCnyBase / (1 + grpSpreadBps / 10000)));
                                      const grpAlipayCurr: 'CNY' | 'USD' =
                                        (grp.alipay_settlement_currency || gwMeta?.alipay_settlement_currency) === 'USD'
                                          ? 'USD'
                                          : 'CNY';
                                      const grpAlipayBase = grpAlipayCurr === 'USD' ? grpUsdBase : grpCnyBase;
                                      const grpAlipayRate = grpAlipayCurr === 'USD' ? grpUsdRate : grpCnyRate;
                                      const grpAlipaySym = grpAlipayCurr === 'USD' ? '$' : '¥';
                                      const calcGrpFx = (vndAmt: number, baseRate: number) =>
                                        (Math.ceil((Math.max(0, Math.round(vndAmt)) * 100 * (10000 + grpSpreadBps)) / (baseRate * 10000)) / 100).toFixed(2);
                                      const grpCryptoMinUsd = Number(grp.crypto_min_usd || gwMeta?.crypto_min_usd || 2);
                                      const grpCryptoMinVnd = Number(grp.crypto_min_vnd || activeParentOrder?.crypto_min_vnd || Math.ceil(grpCryptoMinUsd * grpUsdBase));
                                      const grpAlipayMinVnd = Number(grp.alipay_min_vnd || activeParentOrder?.alipay_min_vnd || Math.ceil(1 * grpAlipayBase));
                                      const isBelowCryptoMin = groupAmountVnd < grpCryptoMinVnd;
                                      const isBelowAlipayMin = groupAmountVnd < grpAlipayMinVnd;
                                      const estCryptoUsd = `$${calcGrpFx(groupAmountVnd, grpUsdBase)}`;
                                      const estAlipayCny = `${grpAlipaySym}${calcGrpFx(groupAmountVnd, grpAlipayBase)}`;
                                      const momoSession = momoSessions[payeeSellerId];
                                      const cryptoSession = cryptoSessions[payeeSellerId];
                                      const alipaySession = alipaySessions[payeeSellerId];
                                      const coinList: string[] =
                                        Array.isArray(grp.crypto_accepted_currencies) && grp.crypto_accepted_currencies.length > 0
                                          ? grp.crypto_accepted_currencies
                                          : gwMeta?.crypto_accepted_currencies || ['USDTTRC20', 'USDTBEP20', 'USDTSOL', 'USDC', 'BTC'];
                                      const selectedCoin = selectedCryptoCoinBySeller[payeeSellerId] || coinList[0] || 'USDTTRC20';

                                      if (!hasSepayQr && !canUseMomo && !canUseCrypto && !canUseAlipay && !canUseUniversalQr) {
                                        if (isSubmitting || grp.momo_allowed === undefined) {
                                          return null;
                                        }
                                        return (
                                          <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-xs space-y-2">
                                            <div className="font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                                              <AlertCircle className="w-4 h-4 shrink-0" />
                                              {platformWalletEnabled ? t('cart.onlyCoreSupportedTitle') : t('pw.noGatewayTitle')}
                                            </div>
                                            <p className="text-[11px] text-slate-600 dark:text-muted-foreground leading-relaxed">
                                              {platformWalletEnabled
                                                ? t('cart.onlyCoreSupportedDesc', { shop: displayShopName })
                                                : t('pw.noGatewayDesc')}
                                            </p>
                                            {!platformWalletEnabled && (groupSellerId || payeeSellerId) && (
                                              <button
                                                type="button"
                                                onClick={() => {
                                                  dispatchOpenChatIntent({ sellerId: String(groupSellerId || payeeSellerId), openFullPage: true });
                                                  onClose();
                                                }}
                                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold cursor-pointer"
                                              >
                                                <MessageCircle className="w-3.5 h-3.5" />
                                                <span>{t('pw.chatShopBtn')}</span>
                                              </button>
                                            )}
                                          </div>
                                        );
                                      }

                                      return (
                                        <div className="space-y-3">
                                          {hasSepayQr && (
                                            <div className="space-y-3">
                                              <div className="flex flex-col sm:flex-row items-center gap-4">
                                                <div className="p-2 rounded-xl bg-white shadow-sm border border-slate-200 dark:border-border shrink-0">
                                                  {qrImages[qrKey] ? (
                                                    <img
                                                      src={qrImages[qrKey]}
                                                      alt="VietQR Code"
                                                      className="w-36 h-36 object-contain"
                                                    />
                                                  ) : (
                                                    <div className="w-36 h-36 flex items-center justify-center text-slate-500 dark:text-slate-400">
                                                      <RefreshCw className="w-6 h-6 animate-spin" />
                                                    </div>
                                                  )}
                                                </div>

                                                <div className="flex-1 space-y-2 text-xs w-full">
                                                  <div>
                                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.bankAndAccount')}</div>
                                                    <div className="font-bold text-slate-900 dark:text-foreground">
                                                      {grp.bank_name} • <span className="font-mono">{grp.account_number}</span>
                                                    </div>
                                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground uppercase">{grp.bank_account}</div>
                                                  </div>

                                                  <div>
                                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.transferAmount')}</div>
                                                    <div className="font-mono text-sm font-black text-[#ee4d2d]">
                                                      {formatCurrency(Number(grp.total_amount))}
                                                    </div>
                                                  </div>

                                                  <div>
                                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.transferMemoRequired')}</div>
                                                    <div className="flex items-center gap-2 mt-0.5">
                                                      <span className="font-mono font-black text-xs px-2.5 py-1 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/25 select-all">
                                                        {grp.qr_content}
                                                      </span>
                                                      <button
                                                        type="button"
                                                        onClick={() => handleCopy(grp.qr_content, `qr_${payeeSellerId}`)}
                                                        className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-foreground cursor-pointer"
                                                        title={t('cart.copyMemo')}
                                                        aria-label={t('cart.copyMemo')}
                                                      >
                                                        {copiedKey === `qr_${payeeSellerId}` ? (
                                                          <Check className="w-4 h-4 text-emerald-600" />
                                                        ) : (
                                                          <Copy className="w-4 h-4" />
                                                        )}
                                                      </button>
                                                    </div>
                                                  </div>
                                                </div>
                                              </div>

                                              {grp.has_api_token && (
                                                <button
                                                  type="button"
                                                  disabled={isVerifyingSepay}
                                                  onClick={handleVerifyDirectSepay}
                                                  className="w-full py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                                >
                                                  <RefreshCw className={`w-3.5 h-3.5 ${isVerifyingSepay ? 'animate-spin' : ''}`} />
                                                  {isVerifyingSepay ? t('cart.verifyingSepayBtn') : t('cart.verifySepayNowBtn')}
                                                </button>
                                              )}
                                            </div>
                                          )}

                                          {canUseMomo && (
                                            <div className="pt-2 border-t border-slate-200/80 dark:border-border/70 space-y-2">
                                              {momoSession ? (
                                                <div className="p-3 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-500/30 space-y-2 text-center">
                                                  <div className="text-xs font-extrabold text-fuchsia-800 dark:text-fuchsia-300 flex items-center justify-center gap-1.5">
                                                    <Smartphone className="w-4 h-4" />
                                                    <span>{t('sellerMomo.momoReadyTitle')}</span>
                                                  </div>
                                                  <a
                                                    href={momoSession.payUrl}
                                                    target="_blank"
                                                    rel="noopener noreferrer"
                                                    className="w-full py-2 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                                                  >
                                                    <ExternalLink className="w-3.5 h-3.5" />
                                                    <span>{t('sellerMomo.momoOpenPayBtn')}</span>
                                                  </a>
                                                  <div className="text-[11px] text-fuchsia-700 dark:text-fuchsia-300 font-semibold flex items-center justify-center gap-1.5">
                                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                    <span>{t('sellerMomo.momoWaitIpnHint')}</span>
                                                  </div>
                                                  {platformWalletEnabled && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setPaymentMode('CORE')}
                                                      className="px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-bold cursor-pointer"
                                                    >
                                                      {t('sellerMomo.fallbackCoreBtn')}
                                                    </button>
                                                  )}
                                                </div>
                                              ) : isBelowMomoMin ? (
                                                <div className="space-y-1.5">
                                                  <button
                                                    type="button"
                                                    disabled
                                                    className="w-full py-2.5 rounded-lg bg-slate-200 dark:bg-muted text-slate-500 dark:text-muted-foreground text-xs font-extrabold flex items-center justify-center gap-1.5 opacity-75 cursor-not-allowed"
                                                  >
                                                    <Smartphone className="w-4 h-4" />
                                                    <span>{t('sellerMomo.payWithShopMomoBtn')}</span>
                                                  </button>
                                                  <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium text-center">
                                                    {t('sellerMomo.momoMinAmountHint')}
                                                  </p>
                                                </div>
                                              ) : (
                                                <button
                                                  type="button"
                                                  disabled={initingMomoSellerId === payeeSellerId}
                                                  onClick={() => handleInitMomoForShop(payeeSellerId)}
                                                  className="w-full py-2.5 rounded-lg bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                                >
                                                  <Smartphone className="w-4 h-4" />
                                                  <span>
                                                    {initingMomoSellerId === payeeSellerId
                                                      ? t('sellerMomo.momoCreatingBtn')
                                                      : t('sellerMomo.payWithShopMomoBtn')}
                                                  </span>
                                                </button>
                                              )}
                                            </div>
                                          )}

                                          {canUseCrypto && (
                                            <div className="pt-2 border-t border-slate-200/80 dark:border-border/70 space-y-2">
                                              {cryptoSession ? (
                                                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2 text-center">
                                                  <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-1.5">
                                                    <Coins className="w-4 h-4" />
                                                    <span>{t('sellerCrypto.readyTitle')}</span>
                                                  </div>
                                                  {(cryptoSession.qrCodeUrl || cryptoSession.localQrDataUrl) && (
                                                    <div className="inline-block p-1.5 rounded-lg bg-white border border-slate-200">
                                                      <img
                                                        src={cryptoSession.qrCodeUrl || cryptoSession.localQrDataUrl || ''}
                                                        alt={cryptoSession.provider}
                                                        className="w-32 h-32 object-contain"
                                                        onError={(e) => {
                                                          const img = e.currentTarget;
                                                          if (cryptoSession.localQrDataUrl && img.src !== cryptoSession.localQrDataUrl) {
                                                            img.src = cryptoSession.localQrDataUrl;
                                                          }
                                                        }}
                                                      />
                                                    </div>
                                                  )}
                                                  {cryptoSession.payAmountCrypto && (
                                                    <div className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                                                      {cryptoSession.payAmountCrypto} {cryptoSession.payCurrency}
                                                    </div>
                                                  )}
                                                  {cryptoSession.payAddress && (
                                                    <div className="flex items-center gap-1.5 bg-white dark:bg-slate-900 p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-left">
                                                      <code className="flex-1 text-[10px] font-mono truncate select-all">
                                                        {cryptoSession.payAddress}
                                                      </code>
                                                      <button
                                                        type="button"
                                                        onClick={() => handleCopy(cryptoSession.payAddress || '', `crypto_${payeeSellerId}`)}
                                                        className="p-1 text-slate-600 dark:text-slate-300 cursor-pointer shrink-0"
                                                      >
                                                        {copiedKey === `crypto_${payeeSellerId}` ? (
                                                          <Check className="w-3.5 h-3.5 text-emerald-600" />
                                                        ) : (
                                                          <Copy className="w-3.5 h-3.5" />
                                                        )}
                                                      </button>
                                                    </div>
                                                  )}
                                                  {cryptoSession.payUrl && (
                                                    <a
                                                      href={cryptoSession.payUrl}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="w-full py-2 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                                                    >
                                                      <ExternalLink className="w-3.5 h-3.5" />
                                                      <span>{t('sellerCrypto.openPayBtn')}</span>
                                                    </a>
                                                  )}
                                                  {cryptoSession.provider === 'X402_DIRECT' && activeParentOrder?.id && (
                                                    <X402TxVerifyBox
                                                      parentOrderId={activeParentOrder.id}
                                                      sellerId={payeeSellerId}
                                                      payCurrency={cryptoSession.payCurrency}
                                                      getHeaders={getHeaders}
                                                      onVerified={() => {
                                                        fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentOrder.id)}`, {
                                                          headers: getHeaders(),
                                                        })
                                                          .then((r) => r.json())
                                                          .then((d) => {
                                                            if (d?.success && d?.parent_order) {
                                                              setActiveParentOrder(d.parent_order);
                                                              setActiveChildOrders(d.child_orders || []);
                                                              setActiveShopGroups(Array.isArray(d.shop_groups) ? d.shop_groups : []);
                                                            }
                                                          })
                                                          .catch(() => {});
                                                      }}
                                                    />
                                                  )}
                                                  <div className="text-[11px] text-amber-800 dark:text-amber-300 font-semibold flex items-center justify-center gap-1.5">
                                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                    <span>{t('sellerCrypto.waitIpnHint')}</span>
                                                  </div>
                                                  {platformWalletEnabled && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setPaymentMode('CORE')}
                                                      className="px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-bold cursor-pointer"
                                                    >
                                                      {t('sellerMomo.fallbackCoreBtn')}
                                                    </button>
                                                  )}
                                                </div>
                                              ) : isBelowCryptoMin ? (
                                                <div className="space-y-1.5">
                                                  <button
                                                    type="button"
                                                    disabled
                                                    className="w-full py-2.5 rounded-lg bg-slate-200 dark:bg-muted text-slate-500 dark:text-muted-foreground text-xs font-extrabold flex items-center justify-center gap-1.5 opacity-75 cursor-not-allowed"
                                                  >
                                                    <Coins className="w-4 h-4" />
                                                    <span>{t('sellerCrypto.payBtn')}</span>
                                                  </button>
                                                  <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium text-center">
                                                    {t('sellerCrypto.minHint', {
                                                      minVnd: formatCurrency(grpCryptoMinVnd),
                                                      minUsd: grpCryptoMinUsd,
                                                    })}
                                                  </p>
                                                </div>
                                              ) : (
                                                <div className="space-y-1.5">
                                                  <div className="flex items-center justify-between gap-2 text-[11px]">
                                                    <span className="text-muted-foreground">
                                                      {t('sellerCrypto.fxEstimate', {
                                                        foreign: estCryptoUsd,
                                                        rate: grpUsdRate.toLocaleString(),
                                                      })}
                                                    </span>
                                                    <select
                                                      value={selectedCoin}
                                                      onChange={(e) =>
                                                        setSelectedCryptoCoinBySeller((prev) => ({
                                                          ...prev,
                                                          [payeeSellerId]: e.target.value,
                                                        }))
                                                      }
                                                      className="px-2 py-0.5 rounded border border-border bg-background text-[11px] font-bold"
                                                    >
                                                      {coinList.slice(0, 6).map((c) => (
                                                        <option key={c} value={c}>{c}</option>
                                                      ))}
                                                    </select>
                                                  </div>
                                                  <button
                                                    type="button"
                                                    disabled={initingGatewayBySeller[payeeSellerId] === 'CRYPTO'}
                                                    onClick={() => handleInitDirectGatewayForShop(payeeSellerId, 'CRYPTO')}
                                                    className="w-full py-2.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                                  >
                                                    <Coins className="w-4 h-4" />
                                                    <span>
                                                      {initingGatewayBySeller[payeeSellerId] === 'CRYPTO'
                                                        ? t('sellerCrypto.creatingBtn')
                                                        : `${t('sellerCrypto.payBtn')} (${estCryptoUsd})`}
                                                    </span>
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          )}

                                          {canUseAlipay && (
                                            <div className="pt-2 border-t border-slate-200/80 dark:border-border/70 space-y-2">
                                              {alipaySession ? (
                                                <div className="p-3 rounded-xl bg-sky-50 dark:bg-sky-500/10 border border-sky-200 dark:border-sky-500/30 space-y-2 text-center">
                                                  <div className="text-xs font-extrabold text-sky-800 dark:text-sky-300 flex items-center justify-center gap-1.5">
                                                    <Globe className="w-4 h-4" />
                                                    <span>{t('sellerAlipay.readyTitle')}</span>
                                                  </div>
                                                  {(alipaySession.qrCodeUrl || alipaySession.localQrDataUrl) && (
                                                    <div className="inline-block p-1.5 rounded-lg bg-white border border-slate-200">
                                                      <img
                                                        src={alipaySession.qrCodeUrl || alipaySession.localQrDataUrl || ''}
                                                        alt={alipaySession.provider}
                                                        className="w-32 h-32 object-contain"
                                                        onError={(e) => {
                                                          const img = e.currentTarget;
                                                          if (alipaySession.localQrDataUrl && img.src !== alipaySession.localQrDataUrl) {
                                                            img.src = alipaySession.localQrDataUrl;
                                                          }
                                                        }}
                                                      />
                                                    </div>
                                                  )}
                                                  {alipaySession.amountForeign && (
                                                    <div className="text-xs font-mono font-bold text-sky-700 dark:text-sky-300">
                                                      {alipaySession.currencyForeign === 'USD' ? '$' : '¥'}
                                                      {alipaySession.amountForeign} {alipaySession.currencyForeign}
                                                    </div>
                                                  )}
                                                  {alipaySession.payUrl && (
                                                    <a
                                                      href={alipaySession.payUrl}
                                                      target="_blank"
                                                      rel="noopener noreferrer"
                                                      className="w-full py-2 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                                                    >
                                                      <ExternalLink className="w-3.5 h-3.5" />
                                                      <span>{t('sellerAlipay.openPayBtn')}</span>
                                                    </a>
                                                  )}
                                                  <div className="text-[11px] text-sky-800 dark:text-sky-300 font-semibold flex items-center justify-center gap-1.5">
                                                    <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                                                    <span>{t('sellerAlipay.waitIpnHint')}</span>
                                                  </div>
                                                  {platformWalletEnabled && (
                                                    <button
                                                      type="button"
                                                      onClick={() => setPaymentMode('CORE')}
                                                      className="px-2.5 py-1 rounded-lg border border-border bg-background text-[11px] font-bold cursor-pointer"
                                                    >
                                                      {t('sellerMomo.fallbackCoreBtn')}
                                                    </button>
                                                  )}
                                                </div>
                                              ) : isBelowAlipayMin ? (
                                                <div className="space-y-1.5">
                                                  <button
                                                    type="button"
                                                    disabled
                                                    className="w-full py-2.5 rounded-lg bg-slate-200 dark:bg-muted text-slate-500 dark:text-muted-foreground text-xs font-extrabold flex items-center justify-center gap-1.5 opacity-75 cursor-not-allowed"
                                                  >
                                                    <Globe className="w-4 h-4" />
                                                    <span>{t('sellerAlipay.payBtn')}</span>
                                                  </button>
                                                  <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium text-center">
                                                    {t('sellerAlipay.minHint', { minVnd: formatCurrency(grpAlipayMinVnd) })}
                                                  </p>
                                                </div>
                                              ) : (
                                                <div className="space-y-1.5">
                                                  <div className="text-[11px] text-muted-foreground">
                                                    {t('sellerAlipay.fxEstimate', {
                                                      foreign: estAlipayCny,
                                                      rate: grpAlipayRate.toLocaleString(),
                                                    })}
                                                  </div>
                                                  <button
                                                    type="button"
                                                    disabled={initingGatewayBySeller[payeeSellerId] === 'ALIPAY'}
                                                    onClick={() => handleInitDirectGatewayForShop(payeeSellerId, 'ALIPAY')}
                                                    className="w-full py-2.5 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                                  >
                                                    <Globe className="w-4 h-4" />
                                                    <span>
                                                      {initingGatewayBySeller[payeeSellerId] === 'ALIPAY'
                                                        ? t('sellerAlipay.creatingBtn')
                                                        : `${t('sellerAlipay.payBtn')} (${estAlipayCny})`}
                                                    </span>
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          )}

                                          {(() => {
                                            const uqrList: any[] =
                                              (Array.isArray(grp.universal_qr_gateways) && grp.universal_qr_gateways.length > 0
                                                ? grp.universal_qr_gateways
                                                : gwMeta?.universal_qr_gateways) || [];
                                            if (uqrList.length === 0 || activeParentOrder?.platform_voucher_code) return null;
                                            const uqrSess = universalQrSessions[payeeSellerId];
                                            const activeGwId = selectedUniversalQrBySeller[payeeSellerId] || String(uqrList[0]?.id || '');
                                            return (
                                              <div className="p-2.5 rounded-xl bg-indigo-50/70 dark:bg-indigo-500/10 border border-indigo-200 dark:border-indigo-500/30 space-y-2">
                                                <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-indigo-800 dark:text-indigo-300">
                                                  <span className="inline-flex items-center gap-1.5">
                                                    <QrCode className="w-3.5 h-3.5" />
                                                    <span>{t('universalQrCheckout.methodLabel')}</span>
                                                  </span>
                                                </div>
                                                {uqrSess ? (
                                                  <UniversalQrPaymentBox
                                                    session={uqrSess}
                                                    getHeaders={getHeaders}
                                                    onPaid={() => {
                                                      setCorePayError('');
                                                    }}
                                                  />
                                                ) : (
                                                  <div className="space-y-1.5">
                                                    {uqrList.length > 1 && (
                                                      <select
                                                        value={activeGwId}
                                                        onChange={(e) =>
                                                          setSelectedUniversalQrBySeller((prev) => ({
                                                            ...prev,
                                                            [payeeSellerId]: e.target.value,
                                                          }))
                                                        }
                                                        className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-background text-[11px] font-semibold"
                                                      >
                                                        {uqrList.map((g: any) => (
                                                          <option key={g.id} value={g.id}>
                                                            {g.display_label} ({g.settlement_currency})
                                                          </option>
                                                        ))}
                                                      </select>
                                                    )}
                                                    <button
                                                      type="button"
                                                      disabled={Boolean(initingUniversalQrBySeller[payeeSellerId])}
                                                      onClick={() => handleInitUniversalQrForShop(payeeSellerId, activeGwId)}
                                                      className="w-full py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                                                    >
                                                      <QrCode className="w-3.5 h-3.5" />
                                                      <span>
                                                        {initingUniversalQrBySeller[payeeSellerId]
                                                          ? t('universalQrCheckout.creatingBtn')
                                                          : t('universalQrCheckout.payBtn')}
                                                      </span>
                                                    </button>
                                                  </div>
                                                )}
                                              </div>
                                            );
                                          })()}
                                        </div>
                                      );
                                    })()
                                  ) : (
                                    <div className="space-y-2">
                                      {grpChildren.map((co) => {
                                        const cid = getChildOrderId(co);
                                        if (co.product_type === 'physical') {
                                          const wb = cid ? cartWaybillsByOrderId[cid] : undefined;
                                          const shopPrimaryId = primaryPhysicalOrderIdBySeller.get(String(co.seller_id || cid)) || cid;
                                          const targetTrackId = wb?.primaryOrderId || shopPrimaryId;
                                          const liveTracking = wb?.trackingCode || co.tracking_code || '';
                                          return (
                                            <div key={cid || co.order_code} className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 space-y-1.5">
                                              <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-400 uppercase flex items-center gap-1.5">
                                                <Truck className="w-3.5 h-3.5" />
                                                <span>{co.product_name}</span>
                                              </div>
                                              <div className="flex items-center justify-between gap-2 flex-wrap">
                                                <div className="text-xs font-bold text-slate-900 dark:text-foreground">
                                                  {liveTracking || t('shopeePhysical.awaitingWaybillBadge')}
                                                </div>
                                                {targetTrackId && (
                                                  <button
                                                    type="button"
                                                    data-testid={`cart-partial-track-shipment-${targetTrackId}`}
                                                    onClick={() => {
                                                      setTrackingModalOrderId(targetTrackId);
                                                      setTrackingModalInitialOrder(wb?.record || null);
                                                    }}
                                                    className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                                                  >
                                                    <MapPin className="w-3.5 h-3.5 text-[#ee4d2d]" />
                                                    <span>{t('cart.trackShipmentBtn')}</span>
                                                  </button>
                                                )}
                                              </div>
                                            </div>
                                          );
                                        }
                                        return (
                                          <div key={cid || co.order_code} className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 space-y-1">
                                            <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase">
                                              {co.product_name}
                                            </div>
                                            <div className="flex items-center justify-between gap-2">
                                              <span className="font-mono font-bold text-sm text-slate-900 dark:text-foreground select-all">
                                                {co.delivered_code || t('cart.codeReadyFallback')}
                                              </span>
                                              {co.delivered_code && (
                                                <button
                                                  type="button"
                                                  onClick={() => handleCopy(co.delivered_code, `code_${cid}`)}
                                                  className="px-2 py-1 rounded bg-white dark:bg-card text-[11px] font-semibold border border-slate-200 dark:border-border flex items-center gap-1 cursor-pointer"
                                                >
                                                  {copiedKey === `code_${cid}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                                  {copiedKey === `code_${cid}` ? t('cart.copiedShort') : t('cart.copyShort')}
                                                </button>
                                              )}
                                            </div>
                                          </div>
                                        );
                                      })}
                                    </div>
                                  )}
                                </div>
                              );
                            })
                          : activeChildOrders.map((co) => (
                          <div
                            key={co.id}
                            className="p-4 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border space-y-3"
                          >
                            <div className="flex items-center justify-between border-b border-slate-200 dark:border-border/60 pb-2 gap-2">
                              <div className="min-w-0">
                                <div className="text-xs font-bold text-slate-900 dark:text-foreground truncate">{co.product_name}</div>
                                <div className="text-[10px] text-slate-500 dark:text-muted-foreground">
                                  {t('cart.shopPrefix')} <span className="font-semibold text-slate-900 dark:text-foreground">{co.seller_name}</span> • {t('cart.subOrderPrefix')}{' '}
                                  <span className="font-mono text-[#ee4d2d] font-bold">{co.order_code}</span>
                                </div>
                              </div>
                              <span
                                className={`px-2 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                  isChildOrderPaid(co.status)
                                    ? 'bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400'
                                    : 'bg-amber-50 dark:bg-amber-500/20 text-amber-800 dark:text-amber-400'
                                }`}
                              >
                                {isChildOrderPaid(co.status)
                                  ? t('cart.statusPaid')
                                  : t('cart.statusAwaitingTransfer')}
                              </span>
                            </div>

                            {!isChildOrderPaid(co.status) ? (
                              co.qr_allowed === false || (!co.qr_payload && !co.qr_content) ? (
                                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-xs space-y-2">
                                  <div className="font-bold text-amber-800 dark:text-amber-400 flex items-center gap-1.5">
                                    <AlertCircle className="w-4 h-4 shrink-0" />
                                    {platformWalletEnabled ? t('cart.onlyCoreSupportedTitle') : t('pw.noGatewayTitle')}
                                  </div>
                                  <p className="text-[11px] text-slate-600 dark:text-muted-foreground leading-relaxed">
                                    {platformWalletEnabled
                                      ? t('cart.onlyCoreSupportedDesc', { shop: co.seller_name })
                                      : t('pw.noGatewayDesc')}
                                  </p>
                                  {!platformWalletEnabled && co.seller_id && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        dispatchOpenChatIntent({
                                          sellerId: String(co.seller_id),
                                          orderId: getChildOrderId(co) || undefined,
                                          openFullPage: true,
                                        });
                                        onClose();
                                      }}
                                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-[11px] font-bold cursor-pointer"
                                    >
                                      <MessageCircle className="w-3.5 h-3.5" />
                                      <span>{t('pw.chatShopBtn')}</span>
                                    </button>
                                  )}
                                </div>
                              ) : (
                              <div className="flex flex-col sm:flex-row items-center gap-4">
                                <div className="p-2 rounded-xl bg-white shadow-sm border border-slate-200 dark:border-border shrink-0">
                                  {qrImages[co.id] ? (
                                    <img
                                      src={qrImages[co.id]}
                                      alt="VietQR Code"
                                      className="w-36 h-36 object-contain"
                                    />
                                  ) : (
                                    <div className="w-36 h-36 flex items-center justify-center text-slate-500 dark:text-slate-400">
                                      <RefreshCw className="w-6 h-6 animate-spin" />
                                    </div>
                                  )}
                                </div>

                                <div className="flex-1 space-y-2 text-xs w-full">
                                  <div>
                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.bankAndAccount')}</div>
                                    <div className="font-bold text-slate-900 dark:text-foreground">
                                      {co.bank_name} •{' '}
                                      <span className="font-mono">{co.account_number}</span>
                                    </div>
                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground uppercase">{co.bank_account}</div>
                                  </div>

                                  <div>
                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.transferAmount')}</div>
                                    <div className="font-mono text-sm font-black text-[#ee4d2d]">
                                      {formatCurrency(Number(co.price_core))}
                                    </div>
                                  </div>

                                  <div>
                                    <div className="text-[10px] text-slate-500 dark:text-muted-foreground">{t('cart.transferMemoRequired')}</div>
                                    <div className="flex items-center gap-2 mt-0.5">
                                      <span className="font-mono font-black text-xs px-2.5 py-1 rounded-lg bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/25 select-all">
                                        {co.qr_content}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(co.qr_content, `qr_${co.id}`)}
                                        className="p-1.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-foreground cursor-pointer"
                                        title={t('cart.copyMemo')}
                                        aria-label={t('cart.copyMemo')}
                                      >
                                        {copiedKey === `qr_${co.id}` ? (
                                          <Check className="w-4 h-4 text-emerald-600" />
                                        ) : (
                                          <Copy className="w-4 h-4" />
                                        )}
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              </div>
                            )
                          ) : (
                              /* Sub-order completed */
                              co.product_type === 'physical' ? (
                                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 space-y-1">
                                  <div className="text-[10px] font-semibold text-amber-800 dark:text-amber-400 uppercase flex items-center gap-1.5">
                                    <Truck className="w-3.5 h-3.5" />
                                    <span>{t('cart.physicalOrderStatus')}</span>
                                  </div>
                                  <div className="text-xs font-bold text-slate-900 dark:text-foreground">
                                    {t('cart.awaitingPickupEscrow')}
                                  </div>
                                </div>
                              ) : (
                                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 space-y-1">
                                  <div className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 uppercase">
                                    {t('cart.deliveredGiftcodeLabel')}
                                  </div>
                                  <div className="flex items-center justify-between gap-2">
                                    <span className="font-mono font-bold text-sm text-slate-900 dark:text-foreground select-all">
                                      {co.delivered_code || t('cart.codeReadyFallback')}
                                    </span>
                                    {co.delivered_code && (
                                      <button
                                        type="button"
                                        onClick={() => handleCopy(co.delivered_code, `code_${co.id}`)}
                                        className="px-2 py-1 rounded bg-white dark:bg-card text-[11px] font-semibold border border-slate-200 dark:border-border flex items-center gap-1 cursor-pointer"
                                      >
                                        {copiedKey === `code_${co.id}` ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                                        {copiedKey === `code_${co.id}` ? t('cart.copiedShort') : t('cart.copyShort')}
                                      </button>
                                    )}
                                  </div>
                                </div>
                              )
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* DELIVERED CODES LIST (When Paid or Partially Paid) */}
              {isPaid && (
                <div className="space-y-3">
                  <h4 className="text-xs font-bold text-slate-600 dark:text-muted-foreground uppercase tracking-wider">
                    {activeChildOrders.length === 1
                      ? t('cart.deliveredItemsSingular', { count: 1 })
                      : t('cart.deliveredItemsPlural', { count: activeChildOrders.length })}
                  </h4>
                  <div className="space-y-2.5">
                    {activeChildOrders.map((co, idx) => {
                      const cid = getChildOrderId(co);
                      return (
                      <div
                        key={cid || co.order_code || `child_${idx}`}
                        className="p-3.5 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div>
                          <div className="text-xs font-bold text-slate-900 dark:text-foreground">{co.product_name}</div>
                          <div className="text-[10px] text-slate-500 dark:text-muted-foreground">
                            {t('cart.shopPrefix')} <span className="font-semibold text-slate-900 dark:text-foreground">{co.seller_name}</span> • {t('cart.subOrderPrefix')}{' '}
                            <span className="font-mono text-[#ee4d2d] font-bold">{co.order_code}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 flex-wrap">
                          {co.product_type === 'physical' ? (
                            (() => {
                              const wb = cid ? cartWaybillsByOrderId[cid] : undefined;
                              const shopPrimaryId = primaryPhysicalOrderIdBySeller.get(String(co.seller_id || cid)) || cid;
                              const targetTrackId = wb?.primaryOrderId || shopPrimaryId;
                              const liveTracking = wb?.trackingCode || co.tracking_code || '';
                              return (
                                <>
                                  <div className="px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 text-amber-800 dark:text-amber-400 text-xs font-bold flex items-center gap-1.5">
                                    <Truck className="w-4 h-4 shrink-0" />
                                    <span>{liveTracking ? liveTracking : t('shopeePhysical.awaitingWaybillBadge')}</span>
                                  </div>
                                  {targetTrackId && (
                                    <button
                                      type="button"
                                      data-testid={`cart-track-shipment-${targetTrackId}`}
                                      onClick={() => {
                                        setTrackingModalOrderId(targetTrackId);
                                        setTrackingModalInitialOrder(wb?.record || null);
                                      }}
                                      className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-800 dark:text-slate-100 text-[11px] font-bold cursor-pointer inline-flex items-center gap-1"
                                    >
                                      <MapPin className="w-3.5 h-3.5 text-[#ee4d2d]" />
                                      <span>{t('cart.trackShipmentBtn')}</span>
                                    </button>
                                  )}
                                </>
                              );
                            })()
                          ) : (
                            <>
                              <div className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-muted border border-slate-200 dark:border-border font-mono text-xs font-black text-[#ee4d2d] select-all">
                                {co.delivered_code || t('cart.unlockingCodeFallback')}
                              </div>
                              {co.delivered_code && (
                                <button
                                  type="button"
                                  onClick={() => handleCopy(co.delivered_code, `code_del_${cid}`)}
                                  className="p-1.5 rounded-lg bg-white dark:bg-card hover:bg-slate-50 dark:hover:bg-card-hover border border-slate-200 dark:border-border text-xs flex items-center gap-1 shadow-xs cursor-pointer"
                                  title={t('cart.copyCodeAria')}
                                  aria-label={t('cart.copyCodeAria')}
                                >
                                  {copiedKey === `code_del_${cid}` ? (
                                    <Check className="w-4 h-4 text-emerald-600" />
                                  ) : (
                                    <Copy className="w-4 h-4" />
                                  )}
                                </button>
                              )}
                            </>
                          )}
                        </div>
                      </div>
                      );
                    })}
                  </div>

                  <div className="pt-2 flex flex-col sm:flex-row items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenReceivedCodes('orders');
                      }}
                      className="w-full sm:flex-1 py-2.5 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold shadow-sm transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <ExternalLink className="w-4 h-4" /> {t('cart.openMyVault')}
                    </button>
                    <button
                      type="button"
                      onClick={onClose}
                      className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-white dark:bg-card border border-slate-200 dark:border-border text-slate-700 dark:text-foreground text-xs font-bold hover:bg-slate-50 dark:hover:bg-card-hover transition-all cursor-pointer"
                    >
                      {t('common.close')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            /* SCENARIO B: Shopping Cart Overview (Viewing items before order creation) */
            <>
              {cartItems.length === 0 ? (
                <div className="py-12 text-center space-y-3 bg-white dark:bg-slate-900 rounded-xl border border-slate-200 dark:border-slate-800 p-6">
                  <div className="w-14 h-14 rounded-2xl bg-orange-50 dark:bg-slate-800 text-[#ee4d2d] flex items-center justify-center mx-auto border border-orange-200/70 dark:border-slate-700">
                    <ShoppingCart className="w-7 h-7" aria-hidden="true" />
                  </div>
                  <div>
                    <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                      {t('cart.empty')}
                    </h4>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 max-w-sm mx-auto">
                      {t('cart.emptyDesc')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onClose}
                    className="mt-2 px-5 py-2.5 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold shadow-xs transition-colors cursor-pointer"
                  >
                    {t('cart.continueShopping')}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {checkoutError && (
                    <div className="p-3 rounded-xl bg-rose-50 dark:bg-destructive/10 border border-rose-200 dark:border-destructive/20 text-rose-700 dark:text-destructive text-xs flex items-center gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span>{checkoutError}</span>
                    </div>
                  )}

                  {/* Grouped by Seller (Shopee Mall Store Card Style) */}
                  {groupedStores.map((store) => {
                    const storeRisk = shopRisks[store.sellerId];
                    const isStoreBlocked = blockedSellerIdSet.has(store.sellerId);
                    return (
                    <div
                      key={store.sellerId}
                      data-testid={`cart-store-card-${store.sellerId}`}
                      data-store-blocked={isStoreBlocked ? 'true' : 'false'}
                      className={`rounded-xl bg-white dark:bg-slate-900 border overflow-hidden shadow-xs ${
                        isStoreBlocked
                          ? 'border-rose-300 dark:border-rose-500/40 bg-rose-50/20 dark:bg-rose-950/15'
                          : 'border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {/* Store Header */}
                      <div className="px-3.5 py-2.5 bg-slate-50/90 dark:bg-slate-800/70 border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 min-w-0">
                          {(() => {
                            const storeTrustBadge = resolveCartStoreTrustBadge(
                              store.items,
                              dataService.getStoreProducts() as any[],
                              language
                            );
                            if (!storeTrustBadge) return null;
                            return (
                              <span
                                data-testid={`cart-store-trust-badge-${store.sellerId}`}
                                data-trust-tone={storeTrustBadge.tone}
                                className={`text-white text-[9px] font-bold px-1.5 py-0.5 rounded-xs shrink-0 leading-none ${
                                  storeTrustBadge.tone === 'mall' ? 'bg-[#d0011b]' : 'bg-[#ee4d2d]'
                                }`}
                              >
                                {storeTrustBadge.label}
                              </span>
                            );
                          })()}
                          <Store className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                          <span className="font-bold text-xs text-slate-900 dark:text-slate-100 truncate">{store.sellerName}</span>
                          {isStoreBlocked && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-600 text-white text-[9px] font-bold shrink-0">
                              {t('cart.excludedFromCheckoutBadge')}
                            </span>
                          )}
                          {store.sellerSlug && onNavigateStore && (
                            <button
                              type="button"
                              onClick={() => {
                                onClose();
                                onNavigateStore(store.sellerSlug!);
                              }}
                              className="text-[10px] text-[#ee4d2d] hover:underline flex items-center gap-0.5 shrink-0 cursor-pointer font-semibold"
                            >
                              {t('cart.visitShop')} <ChevronRight className="w-3 h-3" aria-hidden="true" />
                            </button>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {isStoreBlocked && (
                            <button
                              type="button"
                              data-testid={`remove-blocked-shop-${store.sellerId}`}
                              onClick={() => handleRemoveStoreItems(store.sellerId)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              <Trash2 className="w-3 h-3" aria-hidden="true" />
                              <span>{t('cart.removeBlockedShopBtn')}</span>
                            </button>
                          )}
                          <span className={`text-xs font-bold shrink-0 ${isStoreBlocked ? 'text-slate-400 line-through' : 'text-[#ee4d2d]'}`}>
                            {store.subtotal.toLocaleString()} Core
                          </span>
                        </div>
                      </div>

                      {storeRisk && (isStoreBlocked || storeRisk.risk_tier !== 'SAFE') && (
                        <div className="px-3 pt-2.5">
                          <ShopRiskBanner
                            risk={storeRisk}
                            shopName={store.sellerName}
                            checked={Boolean(riskAckBySeller[store.sellerId])}
                            onToggleChecked={(checked) =>
                              setRiskAckBySeller((prev) => ({ ...prev, [store.sellerId]: checked }))
                            }
                            compact
                          />
                        </div>
                      )}

                      {/* Items List */}
                      <div className={`divide-y divide-slate-100 dark:divide-slate-800 ${isStoreBlocked ? 'opacity-55' : ''}`}>
                        {store.items.map((item) => {
                          const cleanCover = sanitizeImageUrl(item.coverUrl);
                          const safeItemImg = cleanCover && !cleanCover.includes('test-game.webp')
                            ? cleanCover
                            : (item.productType === 'physical' ? PHYSICAL_DEFAULT_IMAGE_URL : '/package-placeholder.svg');
                          const isItemPlaceholder = safeItemImg.includes('package-placeholder.svg');

                          return (
                            <div
                              key={`${item.productId}_${item.variantId || 'default'}`}
                              className="p-3 sm:p-3.5 flex items-center justify-between gap-3 hover:bg-orange-50/25 dark:hover:bg-slate-800/40 transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-14 h-14 rounded-lg bg-slate-50 dark:bg-slate-800 overflow-hidden shrink-0 border border-slate-200 dark:border-slate-700">
                                  <img
                                    src={safeItemImg}
                                    alt={item.productName}
                                    referrerPolicy="no-referrer"
                                    onError={(e) => {
                                      const target = e.currentTarget;
                                      if (item.productType === 'physical' && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                                        target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                        return;
                                      }
                                      target.onerror = null;
                                      target.className = 'w-full h-full object-contain p-1.5';
                                      target.src = '/package-placeholder.svg';
                                    }}
                                    className={`w-full h-full ${isItemPlaceholder ? 'object-contain p-1.5' : 'object-cover'}`}
                                  />
                                </div>

                                <div className="min-w-0">
                                  {item.gameName && (
                                    <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400 uppercase block truncate">
                                      {item.gameName}
                                    </span>
                                  )}
                                  <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100 line-clamp-1" title={item.productName}>
                                    {item.productName}
                                  </h4>
                                  {item.variantName && (
                                    <div className="text-[10px] font-semibold text-[#ee4d2d] bg-[#ee4d2d]/10 px-1.5 py-0.5 rounded-xs inline-block mt-0.5">
                                      {item.variantName}
                                    </div>
                                  )}
                                  <div className="flex items-center gap-1.5 mt-1 flex-wrap">
                                    <span className={`px-1.5 py-0.5 rounded-xs text-[9px] font-bold shrink-0 leading-none ${
                                      item.productType === 'physical'
                                        ? 'bg-[#00bfa5]/15 text-[#00897b] dark:text-[#00bfa5] border border-[#00bfa5]/30'
                                        : 'bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 border border-violet-200 dark:border-violet-500/30'
                                    }`}>
                                      {item.productType === 'physical' ? t('cart.badgePhysicalShort') : t('cart.badgeDigitalShort')}
                                    </span>
                                    <span className="text-xs font-extrabold text-[#ee4d2d]">
                                      {item.priceCore.toLocaleString()} Core
                                    </span>
                                  </div>
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <div className="inline-flex items-center border border-slate-300 dark:border-slate-700 rounded-md overflow-hidden bg-white dark:bg-slate-800">
                                  <button
                                    type="button"
                                    disabled={isStoreBlocked}
                                    onClick={() => {
                                      const newQty = (item.quantity || 1) - 1;
                                      void cartService.updateQuantityDurable(item.productId, newQty, item.variantId).then(() => syncCartState());
                                    }}
                                    className="w-6 h-6 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={t('checkoutModal.decreaseQtyAria')}
                                    aria-label={t('checkoutModal.decreaseQtyAria')}
                                  >
                                    -
                                  </button>
                                  <span className="w-7 text-center text-xs font-bold text-slate-900 dark:text-slate-100 border-x border-slate-200 dark:border-slate-700 leading-6">
                                    {item.quantity || 1}
                                  </span>
                                  <button
                                    type="button"
                                    disabled={isStoreBlocked}
                                    onClick={() => {
                                      const newQty = (item.quantity || 1) + 1;
                                      void cartService.updateQuantityDurable(item.productId, newQty, item.variantId).then(() => syncCartState());
                                    }}
                                    className="w-6 h-6 flex items-center justify-center hover:bg-slate-100 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                                    title={t('checkoutModal.increaseQtyAria')}
                                    aria-label={t('checkoutModal.increaseQtyAria')}
                                  >
                                    +
                                  </button>
                                </div>

                                <button
                                  type="button"
                                  onClick={() => handleRemoveItem(item.productId, item.variantId)}
                                  className="p-1.5 rounded-lg text-slate-500 dark:text-slate-400 hover:text-[#d0011b] hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors shrink-0 cursor-pointer"
                                  title={t('cart.remove')}
                                  aria-label={t('cart.remove')}
                                >
                                  <Trash2 className="w-4 h-4" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Same-Shop Digital Add-On Suggestions (Cross-sell) */}
                      {!isStoreBlocked && crossSellMap[store.sellerId] && crossSellMap[store.sellerId].length > 0 && (
                        <div className="p-3 bg-orange-50/50 dark:bg-slate-800/40 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                            <span aria-hidden="true">✨</span>
                            <span>{t('cart.recommendedAddons', { shop: store.sellerName })}</span>
                          </div>
                          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                            {crossSellMap[store.sellerId].map((cs) => (
                              <div key={cs.id} className="p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-2">
                                <div className="min-w-0 truncate">
                                  <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate" title={cs.name}>{cs.name}</div>
                                  <div className="text-[10px] font-bold text-[#ee4d2d]">{Number(cs.price_core).toLocaleString()} Core</div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAddCrossSell(cs, store)}
                                  className="px-2 py-1 rounded bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] text-[10px] font-bold shrink-0 cursor-pointer"
                                >
                                  + {t('cart.addAddonBtn')}
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      {/* Shop-Specific Voucher Picker inside Store Group */}
                      {!isStoreBlocked && (
                      <div className="p-3 bg-indigo-50/40 dark:bg-indigo-950/20 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5 text-[11px]">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                            <Ticket className="w-3.5 h-3.5 text-indigo-500" />
                            <span>{t('cart.shopVoucherLabel', { shop: store.sellerName })}</span>
                          </span>
                          {voucherSummary.shopDiscountBySeller[store.sellerId] > 0 && (
                            <span className="font-extrabold text-emerald-600 dark:text-emerald-400">
                              {t('cart.shopVoucherApplied', {
                                code: selectedShopVouchers[store.sellerId],
                                amount: `${voucherSummary.shopDiscountBySeller[store.sellerId].toLocaleString()} Core`,
                              })}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {(shopVouchersBySeller[store.sellerId] || []).length > 0 && (
                            <select
                              value={selectedShopVouchers[store.sellerId] || ''}
                              onChange={(e) =>
                                setSelectedShopVouchers((prev) => ({
                                  ...prev,
                                  [store.sellerId]: e.target.value,
                                }))
                              }
                              className="flex-1 min-w-[160px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 text-[11px]"
                            >
                              <option value="">{t('cart.shopVoucherSelectPlaceholder')}</option>
                              {(shopVouchersBySeller[store.sellerId] || []).map((sv) => (
                                <option key={sv.id} value={sv.code}>
                                  {sv.code} — {sv.title}
                                </option>
                              ))}
                            </select>
                          )}
                          <input
                            type="text"
                            value={selectedShopVouchers[store.sellerId] || ''}
                            onChange={(e) =>
                              setSelectedShopVouchers((prev) => ({
                                ...prev,
                                [store.sellerId]: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
                              }))
                            }
                            placeholder={t('cart.shopVoucherCodePlaceholder')}
                            className="w-40 px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono uppercase text-[11px]"
                          />
                          {selectedShopVouchers[store.sellerId] && (
                            <button
                              type="button"
                              onClick={() =>
                                setSelectedShopVouchers((prev) => {
                                  const next = { ...prev };
                                  delete next[store.sellerId];
                                  return next;
                                })
                              }
                              className="px-2 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 text-[10px] font-semibold cursor-pointer"
                            >
                              {t('cart.removeVoucherBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                      )}
                    </div>
                    );
                  })}

                  {/* Physical Recipient Shipping & Courier Form (Required when eligible physical items exist) */}
                  {hasEligiblePhysicalItems && (
                    <div
                      data-testid="cart-physical-shipping-section"
                      className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden shadow-xs"
                    >
                      <div
                        aria-hidden="true"
                        className="h-1 w-full"
                        style={{
                          backgroundImage:
                            'repeating-linear-gradient(45deg, #6fa6d6, #6fa6d6 24px, transparent 0, transparent 32px, #f18d9b 0, #f18d9b 56px, transparent 0, transparent 64px)',
                        }}
                      />
                      <div className="p-3.5 space-y-2.5">
                        <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200 dark:border-slate-800 flex-wrap">
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-4 h-4 text-[#ee4d2d] shrink-0" />
                            <span className="text-xs font-extrabold text-[#ee4d2d] uppercase tracking-wider">
                              {t('shopeePhysical.addressHeader')}
                            </span>
                          </div>
                          {currentUser && savedAddresses.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setShowAddressPicker((prev) => !prev)}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] text-[10px] font-bold border border-[#ee4d2d]/30 cursor-pointer"
                            >
                              <BookOpen className="w-3 h-3" />
                              <span>{t('shopeePhysical.addressBookBtn', { count: savedAddresses.length })}</span>
                            </button>
                          )}
                        </div>

                        {showAddressPicker && savedAddresses.length > 0 && (
                          <div className="p-2.5 rounded-lg bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700 space-y-1.5">
                            <div className="flex items-center justify-between text-[11px] font-bold text-slate-800 dark:text-slate-100">
                              <span>{t('shopeePhysical.addressSelectPrompt')}</span>
                              <button
                                type="button"
                                onClick={() => setShowAddressPicker(false)}
                                className="text-[10px] text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                              >
                                {t('shopeePhysical.closeBtn')}
                              </button>
                            </div>
                            <div className="space-y-1 max-h-36 overflow-y-auto">
                              {savedAddresses.map((addr) => (
                                <button
                                  key={addr.id}
                                  type="button"
                                  onClick={() => {
                                    userEditedShippingRef.current = { name: true, phone: true, address: true };
                                    setShippingName(addr.recipient_name);
                                    setShippingPhone(addr.phone_number);
                                    setShippingAddress(addr.full_address || addr.detail_address);
                                    setShippingFieldError('');
                                    setShowAddressPicker(false);
                                  }}
                                  className="w-full p-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-[#ee4d2d] text-left flex items-center justify-between gap-2 cursor-pointer"
                                >
                                  <div className="min-w-0 truncate">
                                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                      {addr.recipient_name} ({addr.phone_number})
                                    </div>
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {addr.full_address || addr.detail_address}
                                    </div>
                                  </div>
                                  <span className="text-[10px] font-bold text-[#ee4d2d] shrink-0">
                                    {t('shopeePhysical.addressSelectAction')}
                                  </span>
                                </button>
                              ))}
                            </div>
                          </div>
                        )}

                        {shippingFieldError && (
                          <div
                            data-testid="cart-shipping-field-error"
                            role="alert"
                            className="p-2 rounded-lg bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-[11px] font-semibold flex items-center gap-1.5"
                          >
                            <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                            <span>{shippingFieldError}</span>
                          </div>
                        )}

                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <div>
                            <label htmlFor="cart-shipping-name" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                              {t('checkout.fullName')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                            </label>
                            <div className="relative">
                              <input
                                ref={shippingNameInputRef}
                                id="cart-shipping-name"
                                data-testid="cart-shipping-name"
                                name="full_name"
                                type="text"
                                autoComplete="name"
                                required
                                value={shippingName}
                                onChange={(e) => {
                                  userEditedShippingRef.current.name = true;
                                  setShippingName(e.target.value);
                                  if (shippingFieldError) setShippingFieldError('');
                                }}
                                placeholder={t('checkout.fullNamePlaceholder')}
                                className="w-full min-h-[38px] px-3 py-1.5 pl-8 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d]"
                              />
                              <User className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            </div>
                          </div>

                          <div>
                            <label htmlFor="cart-shipping-phone" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                              {t('checkout.phone')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                            </label>
                            <div className="relative">
                              <input
                                ref={shippingPhoneInputRef}
                                id="cart-shipping-phone"
                                data-testid="cart-shipping-phone"
                                name="phone"
                                type="tel"
                                inputMode="tel"
                                autoComplete="tel"
                                required
                                value={shippingPhone}
                                onChange={(e) => {
                                  userEditedShippingRef.current.phone = true;
                                  setShippingPhone(e.target.value);
                                  if (shippingFieldError) setShippingFieldError('');
                                }}
                                placeholder={t('checkout.phonePlaceholder')}
                                className="w-full min-h-[38px] px-3 py-1.5 pl-8 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d]"
                              />
                              <Phone className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            </div>
                          </div>
                        </div>

                        <div>
                          <label htmlFor="cart-shipping-address" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                            {t('checkout.address')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                          </label>
                          <div className="relative">
                            <textarea
                              ref={shippingAddressInputRef}
                              id="cart-shipping-address"
                              data-testid="cart-shipping-address"
                              name="street_address"
                              rows={2}
                              autoComplete="street-address"
                              required
                              value={shippingAddress}
                              onChange={(e) => {
                                userEditedShippingRef.current.address = true;
                                setShippingAddress(e.target.value);
                                if (shippingFieldError) setShippingFieldError('');
                              }}
                              placeholder={t('checkout.addressPlaceholder')}
                              className="w-full px-3 py-1.5 pl-8 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d] resize-y"
                            />
                            <MapPin className="w-3.5 h-3.5 text-[#ee4d2d] absolute left-2.5 top-2.5 pointer-events-none" />
                          </div>
                        </div>

                        <div>
                          <label htmlFor="cart-shipping-note" className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 block mb-1">
                            {t('shopeePhysical.sellerMessageLabel')}
                          </label>
                          <input
                            id="cart-shipping-note"
                            data-testid="cart-shipping-note"
                            name="delivery_note"
                            type="text"
                            value={shippingNote}
                            onChange={(e) => setShippingNote(e.target.value)}
                            placeholder={t('shopeePhysical.sellerMessagePlaceholder')}
                            className="w-full min-h-[36px] px-3 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs text-slate-900 dark:text-white focus:outline-none focus:border-[#ee4d2d]"
                          />
                        </div>

                        <div className="space-y-1.5 pt-1">
                          <div className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                            <span>{t('cart.shippingCarrierLabel')}</span>
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              {t('cart.shippingPerShopHint', { count: eligiblePhysicalStores.length })}
                            </span>
                          </div>
                          <div className="grid grid-cols-3 gap-1.5">
                            {(['GHTK', 'GHN', 'VTP'] as CarrierCode[]).map((code) => {
                              const fee = shippingService.calculateFee(code, shippingAddress);
                              const active = selectedCarrier === code;
                              return (
                                <button
                                  key={code}
                                  type="button"
                                  data-testid={`cart-shipping-carrier-${code}`}
                                  onClick={() => setSelectedCarrier(code)}
                                  className={`px-2 py-1.5 rounded-lg border text-center transition cursor-pointer ${
                                    active
                                      ? 'bg-[#ee4d2d]/10 border-[#ee4d2d] text-[#ee4d2d]'
                                      : 'bg-slate-50 dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  <div className="text-[11px] font-extrabold">{CARRIERS[code].shortName}</div>
                                  <div className="text-[10px] font-mono font-semibold">{fee.toLocaleString()} Core</div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Shopee Checkout Footer (When in Cart Overview) */}
        {!activeParentOrder && cartItems.length > 0 && (
          <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-[0_-4px_16px_rgba(0,0,0,0.06)] space-y-3 shrink-0">
            {checkoutError && (
              <div className="p-3 rounded-xl bg-rose-50 dark:bg-destructive/10 border border-rose-200 dark:border-destructive/30 text-rose-700 dark:text-destructive text-xs flex items-start gap-2.5 animate-in fade-in">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                <div className="flex-1 min-w-0">
                  <div className="font-bold">{checkoutError}</div>
                  <div className="text-[11px] text-rose-600/90 dark:text-destructive/80 mt-0.5">
                    {t('cart.errorSafeRetryHint')}
                  </div>
                </div>
              </div>
            )}

            {/* COD payment eligibility notice by product type */}
            {cartItems.every((i) => (i.productType || 'digital') === 'digital') ? (
              <div className="p-2.5 rounded-lg bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-700 dark:text-blue-400 text-[11px] flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('cart.digitalNoCodNotice')}</span>
              </div>
            ) : (
              <div className="p-2.5 rounded-lg bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-emerald-700 dark:text-emerald-400 text-[11px] flex items-center gap-2">
                <Truck className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{t('cart.physicalCourierNotice')}</span>
              </div>
            )}

            {/* Payment channels & platform vouchers (Core: Platform + Shop stack | Direct: QR / Crypto / Alipay) */}
            {(() => {
              const anyStoreCrypto = eligibleStores.some((s) => storeGatewayMeta[s.sellerId]?.crypto);
              const anyStoreAlipay = eligibleStores.some((s) => storeGatewayMeta[s.sellerId]?.alipay);
              const firstFx = eligibleStores.map((s) => storeGatewayMeta[s.sellerId]?.fx_rates).find(Boolean) || {
                vnd_per_usd: 25500,
                vnd_per_cny: 3550,
                fx_spread_pct: 0.5,
              };
              const cartSpreadBps = Math.round(Math.max(0, Number(firstFx.fx_spread_pct || 0)) * 100);
              const cartUsdBase = Math.max(1, Math.round(Number(firstFx.vnd_per_usd || 25500)));
              const cartCnyBase = Math.max(1, Math.round(Number(firstFx.vnd_per_cny || 3550)));
              const firstAlipayCurr =
                eligibleStores.map((s) => storeGatewayMeta[s.sellerId]?.alipay_settlement_currency).find((c) => c === 'USD' || c === 'CNY') ||
                'CNY';
              const cartAlipayBase = firstAlipayCurr === 'USD' ? cartUsdBase : cartCnyBase;
              const cartAlipaySym = firstAlipayCurr === 'USD' ? '$' : '¥';
              const cleanCartVnd = Math.max(0, Math.round(voucherSummary.netTotal));
              const estCartUsd = `$${(Math.ceil((cleanCartVnd * 100 * (10000 + cartSpreadBps)) / (cartUsdBase * 10000)) / 100).toFixed(2)}`;
              const estCartCny = `${cartAlipaySym}${(Math.ceil((cleanCartVnd * 100 * (10000 + cartSpreadBps)) / (cartAlipayBase * 10000)) / 100).toFixed(2)}`;

              if (!platformWalletEnabled && !anyStoreCrypto && !anyStoreAlipay) {
                return (
                  <div className="p-2.5 rounded-xl bg-emerald-50/70 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-center gap-2 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300">
                    <QrCode className="w-3.5 h-3.5 shrink-0" />
                    <span>{t('pw.directOnlyNote')}</span>
                  </div>
                );
              }

              return (
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700 space-y-2 text-[11px]">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="font-bold text-slate-700 dark:text-slate-200">{t('cart.checkoutChannelLabel')}</div>
                    {autoPreselectedCartCountry && (
                      <span
                        data-testid="cart-auto-preselected-hint"
                        className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-orange-50 dark:bg-orange-500/15 text-[#c53719] dark:text-orange-300 border border-orange-200/80 dark:border-orange-500/30 text-[10px] font-semibold"
                      >
                        <CountryFlagSvg code={autoPreselectedCartCountry} size="xs" decorative />
                        <span>
                          {tWithFallback(
                            t,
                            'paymentCountry.autoPreselectedHint',
                            'Auto-selected for your payment country'
                          )}
                        </span>
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {platformWalletEnabled && (
                      <button
                        type="button"
                        onClick={() => {
                          userManuallyPickedChannelRef.current = true;
                          setAutoPreselectedCartCountry(null);
                          setCheckoutChannel('CORE');
                        }}
                        className={`py-1.5 px-2.5 rounded-lg border text-left font-bold transition cursor-pointer ${
                          checkoutChannel === 'CORE'
                            ? 'bg-orange-500/10 border-[#ee4d2d] text-[#ee4d2d]'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center gap-1">
                          <Wallet className="w-3.5 h-3.5 shrink-0" />
                          <span className="truncate">{t('cart.channelCoreBtn')}</span>
                        </div>
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        userManuallyPickedChannelRef.current = true;
                        setAutoPreselectedCartCountry(null);
                        setCheckoutChannel('QR');
                      }}
                      className={`py-1.5 px-2.5 rounded-lg border text-left font-bold transition cursor-pointer ${
                        checkoutChannel === 'QR'
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-600 dark:text-emerald-400'
                          : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-1">
                        <QrCode className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate">{t('cart.channelQrBtn')}</span>
                      </div>
                    </button>
                    {anyStoreCrypto && (
                      <button
                        type="button"
                        onClick={() => {
                          userManuallyPickedChannelRef.current = true;
                          setAutoPreselectedCartCountry(null);
                          setCheckoutChannel('CRYPTO');
                        }}
                        className={`py-1.5 px-2.5 rounded-lg border text-left font-bold transition cursor-pointer ${
                          checkoutChannel === 'CRYPTO'
                            ? 'bg-amber-500/10 border-amber-500 text-amber-700 dark:text-amber-300'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Coins className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t('cart.channelCryptoBtn')}</span>
                          </span>
                          <span className="font-mono text-[10px] shrink-0">{estCartUsd}</span>
                        </div>
                      </button>
                    )}
                    {anyStoreAlipay && (
                      <button
                        type="button"
                        onClick={() => {
                          userManuallyPickedChannelRef.current = true;
                          setAutoPreselectedCartCountry(null);
                          setCheckoutChannel('ALIPAY');
                        }}
                        className={`py-1.5 px-2.5 rounded-lg border text-left font-bold transition cursor-pointer ${
                          checkoutChannel === 'ALIPAY'
                            ? 'bg-sky-500/10 border-sky-500 text-sky-700 dark:text-sky-300'
                            : 'bg-white dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Globe className="w-3.5 h-3.5 shrink-0" />
                            <span className="truncate">{t('cart.channelAlipayBtn')}</span>
                          </span>
                          <span className="font-mono text-[10px] shrink-0">{estCartCny}</span>
                        </div>
                      </button>
                    )}
                  </div>

                  {platformWalletEnabled && checkoutChannel === 'CORE' ? (
                    <div className="space-y-1.5 pt-1 border-t border-slate-200/70 dark:border-slate-700">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1">
                          <Zap className="w-3.5 h-3.5 text-[#ee4d2d]" />
                          <span>{t('cart.platformVoucherLabel')}</span>
                        </span>
                        {voucherSummary.platformDiscount > 0 && (
                          <span className="font-extrabold text-[#ee4d2d]">
                            {t('cart.platformVoucherApplied', {
                              code: selectedPlatformCode,
                              amount: `${voucherSummary.platformDiscount.toLocaleString()} Core`,
                            })}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap sm:flex-nowrap items-center gap-1.5">
                        {platformVouchersList.length > 0 && (
                          <select
                            value={selectedPlatformCode}
                            onChange={(e) => setSelectedPlatformCode(e.target.value)}
                            className="flex-1 min-w-[140px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-[11px]"
                          >
                            <option value="">{t('cart.platformVoucherSelectPlaceholder')}</option>
                            {platformVouchersList.map((pv) => (
                              <option key={pv.id} value={pv.code}>
                                {pv.code} — {pv.title}
                              </option>
                            ))}
                          </select>
                        )}
                        <input
                          type="text"
                          value={selectedPlatformCode}
                          onChange={(e) => setSelectedPlatformCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
                          placeholder={t('cart.platformVoucherCodePlaceholder')}
                          className="flex-1 min-w-[175px] px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 font-mono uppercase text-[11px]"
                        />
                      </div>
                    </div>
                  ) : platformWalletEnabled ? (
                    <div className="text-[10px] text-amber-700 dark:text-amber-300 font-medium pt-0.5">
                      {t('cart.platformVoucherDisabledOnQr')}
                    </div>
                  ) : null}
                </div>
              );
            })()}

            <div className="space-y-1 text-xs">
              <div className="flex items-center justify-between text-slate-600 dark:text-slate-400">
                <span>
                  {eligibleItemCount === 1
                    ? t('cart.grossSubtotalLabelSingular')
                    : t('cart.grossSubtotalLabel', { count: eligibleItemCount })}
                </span>
                <span data-testid="cart-eligible-subtotal" className="font-mono font-semibold">{isLoadingRisks ? '—' : `${eligibleTotalCore.toLocaleString()} Core`}</span>
              </div>
              {voucherSummary.totalShopDiscount > 0 && (
                <div className="flex items-center justify-between text-emerald-600 dark:text-emerald-400 font-semibold">
                  <span>{t('cart.shopSavingsLabel')}</span>
                  <span className="font-mono">-{voucherSummary.totalShopDiscount.toLocaleString()} Core</span>
                </div>
              )}
              {voucherSummary.platformDiscount > 0 && (
                <div className="flex items-center justify-between text-[#ee4d2d] font-semibold">
                  <span>{t('cart.platformSavingsLabel')}</span>
                  <span className="font-mono">-{voucherSummary.platformDiscount.toLocaleString()} Core</span>
                </div>
              )}
              {hasEligiblePhysicalItems && shippingTotalCore > 0 && (
                <div className="flex items-center justify-between text-slate-700 dark:text-slate-300 font-semibold">
                  <span>{t('cart.shippingFeeSummary', { count: eligiblePhysicalStores.length })}</span>
                  <span data-testid="cart-shipping-fee-total" className="font-mono">
                    +{shippingTotalCore.toLocaleString()} Core
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                <span className="text-slate-700 dark:text-slate-200 font-bold">
                  {t('cart.netPayableLabel')}
                </span>
                <div className="text-right">
                  <span className="font-mono text-lg font-extrabold text-[#ee4d2d]">
                    {isLoadingRisks ? '—' : `${voucherSummary.netTotal.toLocaleString()} Core`}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 ml-1">
                    ({t('cart.coreRateHint')})
                  </span>
                </div>
              </div>
            </div>

            {platformWalletEnabled && currentUser && (
              <div className="flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-400">
                <span>{t('cart.walletBalanceFooter')}</span>
                <span className="font-bold text-slate-900 dark:text-slate-100">{userBalance.toLocaleString()} Core</span>
              </div>
            )}

            {hasBlockedShopInCart && (
              <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 space-y-0.5">
                <div>{t('shopRisk.cartBlockedNotice')}</div>
                <div>
                  {eligibleItemCount > 0
                    ? t('cart.checkoutEligibleOnlyHint', { count: eligibleItemCount })
                    : t('cart.noEligibleItemsLeft')}
                </div>
              </div>
            )}

            {riskCheckFailed && <ShopRiskRetry onRetry={retryRiskCheck} />}
            {hasUnackedHighShopInCart && eligibleItemCount > 0 && (
              <div className="text-[11px] font-semibold text-orange-600 dark:text-orange-400">
                {t('shopRisk.highAckRequiredHint')}
              </div>
            )}

            <button
              type="button"
              data-testid="cart-proceed-checkout"
              disabled={isSubmitting || isSyncingCart || isLoadingRisks || eligibleItemCount === 0 || hasUnackedHighShopInCart}
              onClick={handleCreateOrder}
              className="w-full py-3 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs sm:text-sm font-bold shadow-md shadow-orange-500/20 transition-all flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
            >
              {checking ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> {t('shopRisk.checkingRiskHint')}
                </>
              ) : riskCheckFailed ? t('shopRisk.riskCheckFailed') : isSyncingCart ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> {t('cart.syncingCart')}
                </>
              ) : isSubmitting ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin" /> {t('cart.creatingOrder')}
                </>
              ) : (
                <>
                  <CreditCard className="w-4 h-4" aria-hidden="true" /> {t('cart.proceedCheckoutWithTotal', { total: voucherSummary.netTotal.toLocaleString() })}
                </>
              )}
            </button>
          </div>
        )}

      <ShippingTrackingModal
        isOpen={Boolean(trackingModalOrderId)}
        onClose={() => {
          setTrackingModalOrderId('');
          setTrackingModalInitialOrder(null);
        }}
        orderId={trackingModalOrderId || undefined}
        initialShippingOrder={trackingModalInitialOrder}
      />
    </AccessibleModalShell>
  );
};
