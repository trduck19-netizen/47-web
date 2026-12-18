import React, { useState, useEffect, useLayoutEffect, useMemo, useRef, useCallback, Suspense } from 'react';
import { getClientTrustTier } from '../../utils/trustTier';
import {
  Store,
  ShieldCheck,
  Clock,
  Package,
  CheckCircle2,
  AlertCircle,
  Copy,
  Check,
  ShoppingBag,
  X,
  PauseCircle,
  ShoppingCart,
  Star,
  QrCode,
  RefreshCw,
  Search,
  Share2,
  Megaphone,
  Award,
  Zap,
  Truck,
  Calendar,
  FileCheck2,
  SlidersHorizontal,
  Ticket,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  Images,
  ListChecks,
  Layers,
  MessageSquare,
  Pause,
  Play,
  Smartphone,
  ExternalLink,
  MapPin,
  Coins,
  Globe,
} from 'lucide-react';
import { dispatchOpenChatIntent } from '../../hooks/useAdaptiveMessaging';
import QRCode from 'qrcode';
import { UniversalQrPaymentBox, type UniversalQrSessionData } from '../checkout/UniversalQrPaymentBox';
import { X402TxVerifyBox } from '../checkout/X402TxVerifyBox';
import { dataService } from '../../services/dataService';
import { cartService } from '../../services/cartService';
import { voucherService, VoucherItem } from '../../services/voucherService';
import { shippingService, CARRIERS, type CarrierCode, type ShippingOrderRecord } from '../../services/shippingService';
import { ShippingTrackingModal } from '../shipping/ShippingTrackingModal';
import { addressService } from '../../services/addressService';
import { useBrand } from '../../context/BrandContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  getStorefrontLangPrefix,
  getStorefrontLocaleTag,
} from '../../i18n/storefrontMultilangText';
import { formatCore } from '../../utils/textUtils';
import { resolveProductCoverImage, sanitizeImageUrl, PHYSICAL_DEFAULT_IMAGE_URL } from '../../utils/safeImageUrl';
import {
  parseSafeJsonArray,
  type ProductSpecItem,
  type ProductVariantItem,
} from '../../config/sellerIndustries';
import { getStorefrontBannerPreset, isHolidayPresetId } from './storefrontThemes';
import { HolidayEmblemSvg, HolidayParticlesLayer } from './StorefrontHolidayFx';
import {
  EXTERNAL_PLATFORMS,
  getExternalOutboundPath,
  getExternalPlatformMeta,
  isExternalLinkProduct,
  type ExternalPlatformCode,
} from '../../utils/externalLinkClassifier';
import {
  ExternalLinkConfirmDialog,
  type ExternalLinkConfirmTarget,
} from '../mall/ExternalLinkConfirmDialog';
import { ShopRiskBanner } from '../ShopRiskBanner';
import { PaymentCountryBadge } from '../common/PaymentCountryBadge';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
import type { StoreProduct } from '../../types/game';
import { extractTelegramMiniAppInitData } from '../../utils/telegramMiniApp';
import { mapPlatformWalletErrorCode } from '../../utils/brandRuntime';

const DealHunterWorkspace = React.lazy(() => import('../deal-hunter/DealHunterWorkspace'));

interface PublicStoreViewProps {
  slug: string;
  currentUser: any;
  onOpenLogin: () => void;
  onNavigateHome: () => void;
  onOpenProfile?: () => void;
  onOpenCart?: () => void;
  onFindSimilar?: (product: StoreProduct) => void;
}

type StoreTabId = 'all' | 'digital' | 'physical' | 'deal_hunter' | 'reviews' | 'about';
type StoreSortId = 'newest' | 'best_selling' | 'price_asc' | 'price_desc';

function extractProductGallery(p: any): string[] {
  const rawArr = Array.isArray(p?.images)
    ? p.images
    : parseSafeJsonArray<string>(p?.images_json);
  const cleaned = rawArr
    .map((u: unknown) => sanitizeImageUrl(typeof u === 'string' ? u : ''))
    .filter((u: unknown): u is string => typeof u === 'string' && u.length > 0 && !u.includes('test-game.webp'));
  if (cleaned.length > 0) {
    return cleaned.slice(0, 10);
  }
  const fallback = resolveProductCoverImage(p);
  return [fallback];
}

export const PublicStoreView: React.FC<PublicStoreViewProps> = ({
  slug,
  currentUser,
  onOpenLogin,
  onNavigateHome,
  onOpenProfile,
  onOpenCart,
  onFindSimilar,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { brand, platformWalletEnabled } = useBrand();
  const localeTag = getStorefrontLocaleTag(language);
  const formatStorePrice = useCallback(
    (amount: number) => (platformWalletEnabled ? formatCore(amount, language) : formatCurrency(amount)),
    [platformWalletEnabled, language, formatCurrency]
  );

  const [loading, setLoading] = useState<boolean>(true);
  const [store, setStore] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [isVacation, setIsVacation] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [cartToast, setCartToast] = useState<{ message: string; success: boolean } | null>(null);

  // Storefront Navigation, Search, Filters & Sort
  const [activeTab, setActiveTab] = useState<StoreTabId>('all');
  const [dealHunterEnabled, setDealHunterEnabled] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCollection, setSelectedCollection] = useState<string>('all');
  const [inStockOnly, setInStockOnly] = useState<boolean>(false);
  const [sortBy, setSortBy] = useState<StoreSortId>('newest');
  const [brokenImages, setBrokenImages] = useState<Record<string, boolean>>({});
  const [tgMiniAppSession, setTgMiniAppSession] = useState<{
    bot_username: string;
    tg_user_id: string;
    display_name: string;
    username: string | null;
    wallet_linked: boolean;
    miniapp_session_token: string;
  } | null>(null);
  const [tgAutoLinking, setTgAutoLinking] = useState<boolean>(false);
  const tabButtonRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  // Share Store & QR Modal
  const [copiedStoreUrl, setCopiedStoreUrl] = useState<boolean>(false);
  const [showShareQrModal, setShowShareQrModal] = useState<boolean>(false);
  const [shareQrDataUrl, setShareQrDataUrl] = useState<string>('');
  const [linkingTgBot, setLinkingTgBot] = useState<boolean>(false);

  // Ratings State
  const [ratingsData, setRatingsData] = useState<{ avg_stars: number | null; total_ratings: number; ratings: any[] }>({
    avg_stars: null,
    total_ratings: 0,
    ratings: [],
  });

  // Saved Shop Voucher Code & Holiday FX pause control
  const [savedVoucherCode, setSavedVoucherCode] = useState<string>('');
  const [holidayFxPaused, setHolidayFxPaused] = useState<boolean>(false);

  // Interactive 10-Image Product Detail & Checkout <dialog> Modal State
  const productDialogRef = useRef<HTMLDialogElement>(null);
  const deepLinkProductHandledRef = useRef<string>('');
  const [selectedProduct, setSelectedProduct] = useState<any>(null);
  const [activePhotoIdx, setActivePhotoIdx] = useState<number>(0);
  const [lightboxOpen, setLightboxOpen] = useState<boolean>(false);
  const [selectedVariantId, setSelectedVariantId] = useState<string>('');
  const [buyerNote, setBuyerNote] = useState<string>('');
  const [voucherInput, setVoucherInput] = useState<string>('');
  const [platformVoucherInput, setPlatformVoucherInput] = useState<string>('');
  const [platformVouchersList, setPlatformVouchersList] = useState<VoucherItem[]>([]);
  const [purchasing, setPurchasing] = useState<boolean>(false);
  const [purchasedOrder, setPurchasedOrder] = useState<any>(null);
  const [purchaseError, setPurchaseError] = useState<string>('');
  const [copiedCode, setCopiedCode] = useState<boolean>(false);
  const [directQrOrder, setDirectQrOrder] = useState<any>(null);
  const [directQrImg, setDirectQrImg] = useState<string>('');
  const [creatingQr, setCreatingQr] = useState<boolean>(false);
  const [directMomoSession, setDirectMomoSession] = useState<{
    parentId: string;
    orderRef: string;
    amount: number;
    payUrl: string;
    qrCodeUrl?: string | null;
    fallbackMethods?: string[];
  } | null>(null);
  const [creatingMomo, setCreatingMomo] = useState<boolean>(false);
  const [directUniversalQrSession, setDirectUniversalQrSession] = useState<UniversalQrSessionData | null>(null);
  const [creatingUniversalQr, setCreatingUniversalQr] = useState<boolean>(false);
  const [directGatewaySession, setDirectGatewaySession] = useState<{
    gateway: 'CRYPTO' | 'ALIPAY';
    parentId: string;
    provider: string;
    payUrl: string | null;
    qrCodeUrl: string | null;
    localQrDataUrl: string | null;
    payAddress: string | null;
    payAmountCrypto: string | number | null;
    payCurrency: string | null;
    amountVnd: number;
  } | null>(null);
  const [creatingDirectGateway, setCreatingDirectGateway] = useState<'CRYPTO' | 'ALIPAY' | null>(null);
  const [riskAckChecked, setRiskAckChecked] = useState<boolean>(false);
  const [storeShipName, setStoreShipName] = useState<string>('');
  const [storeShipPhone, setStoreShipPhone] = useState<string>('');
  const [storeShipAddress, setStoreShipAddress] = useState<string>('');
  const [storeShipCarrier, setStoreShipCarrier] = useState<CarrierCode>('GHTK');
  const [storePurchasedWaybill, setStorePurchasedWaybill] = useState<{
    orderId: string;
    trackingCode: string;
    record: ShippingOrderRecord | null;
  } | null>(null);
  const [storeTrackingModalOrderId, setStoreTrackingModalOrderId] = useState<string>('');
  const [storeTrackingModalInitialOrder, setStoreTrackingModalInitialOrder] = useState<ShippingOrderRecord | null>(null);
  const [selectedSourceFilter, setSelectedSourceFilter] = useState<'all' | 'internal' | ExternalPlatformCode>('all');
  const [externalLinkConfirmTarget, setExternalLinkConfirmTarget] = useState<ExternalLinkConfirmTarget | null>(null);
  const activeModalSessionRef = useRef<number>(0);

  const requestStorePhysicalWaybill = (orderIdRaw: string, carrierRaw?: string | null) => {
    const cleanId = String(orderIdRaw || '').trim();
    if (!cleanId) return;
    const sessionId = activeModalSessionRef.current;
    const normalizedCarrier = (['GHTK', 'GHN', 'VTP'].includes(String(carrierRaw || '').toUpperCase().trim())
      ? String(carrierRaw).toUpperCase().trim()
      : storeShipCarrier) as CarrierCode;
    setStorePurchasedWaybill({ orderId: cleanId, trackingCode: '', record: null });
    void shippingService
      .requestServerWaybill(cleanId, {
        carrierCode: normalizedCarrier,
        shipmentOpId: `shipop_store_${cleanId}`,
      })
      .then((shipRes) => {
        if (activeModalSessionRef.current !== sessionId) return;
        setStorePurchasedWaybill({
          orderId: cleanId,
          trackingCode: shipRes.waybillCreated && shipRes.record?.trackingCode ? shipRes.record.trackingCode : '',
          record: shipRes.record || null,
        });
      })
      .catch(() => {});
  };

  const getAuthToken = () => {
    try {
      return localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    } catch {
      return '';
    }
  };

  const getHeaders = () => {
    const token = getAuthToken();
    return {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
  };

  // Sync native <dialog> open/close state cleanly BEFORE paint/AccessibleModalShell useLayoutEffect (P2-3)
  useLayoutEffect(() => {
    const dialog = productDialogRef.current;
    if (!dialog) return;
    if (selectedProduct) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [selectedProduct]);

  const openProductModal = (p: any) => {
    const vars: ProductVariantItem[] = Array.isArray(p?.variants)
      ? p.variants
      : parseSafeJsonArray<ProductVariantItem>(p?.variants_json);
    const firstAvailableVar = vars.find((v) => Number(v.stock_quantity ?? 1) > 0) || vars[0];
    setSelectedProduct(p);
    setActivePhotoIdx(0);
    setLightboxOpen(false);
    setSelectedVariantId(firstAvailableVar?.id || '');
    setBuyerNote('');
    setVoucherInput(savedVoucherCode || '');
    setPlatformVoucherInput('');
    activeModalSessionRef.current += 1;
    const modalSessionId = activeModalSessionRef.current;
    setPurchasedOrder(null);
    setStorePurchasedWaybill(null);
    setPurchaseError('');
    setDirectQrOrder(null);
    setDirectQrImg('');
    setDirectMomoSession(null);
    setRiskAckChecked(false);
    if (p?.product_type === 'physical') {
      let initialName = '';
      let initialPhone = '';
      let initialAddress = '';
      try {
        const saved = typeof localStorage !== 'undefined' ? localStorage.getItem('pine_shipping_info') : null;
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed?.name) initialName = String(parsed.name);
          if (parsed?.phone) initialPhone = String(parsed.phone);
          if (parsed?.address) initialAddress = String(parsed.address);
        }
      } catch {}
      if (!initialName && (currentUser?.full_name || currentUser?.display_name)) {
        initialName = String(currentUser.full_name || currentUser.display_name || '');
      }
      if (!initialPhone && currentUser?.phone) {
        initialPhone = String(currentUser.phone);
      }
      setStoreShipName(initialName);
      setStoreShipPhone(initialPhone);
      setStoreShipAddress(initialAddress);
      if (currentUser) {
        addressService
          .getAddresses()
          .then((addrs) => {
            if (activeModalSessionRef.current !== modalSessionId) return;
            const def = addrs.find((a) => a.is_default === 1) || addrs[0];
            if (def) {
              setStoreShipName((prev) => prev.trim() ? prev : (def.recipient_name || ''));
              setStoreShipPhone((prev) => prev.trim() ? prev : (def.phone_number || ''));
              setStoreShipAddress((prev) => prev.trim() ? prev : (def.full_address || def.detail_address || ''));
            }
          })
          .catch(() => {});
      }
    }
    voucherService
      .fetchVouchersFromApi({ activeOnly: true })
      .then((list) => setPlatformVouchersList(list.filter((v) => v.isActive)))
      .catch(() => {});
  };

  // Wave 2.1: Automatically recognize Telegram Mini App buyer via signed initData (seller-scoped, read-only, zero JWT/Wallet takeover)
  useEffect(() => {
    // P2-1: Always clear prior store Mini App session on store switch or inactive bot
    setTgMiniAppSession(null);
    setTgAutoLinking(false);
    if (typeof window === 'undefined' || !store?.id || !store?.telegram_bot?.active) return;
    const rawInitData = extractTelegramMiniAppInitData(window);
    if (!rawInitData) return;

    let cancelled = false;
    fetch('/api/telegram/miniapp-auth', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ seller_id: store.id, init_data: rawInitData }),
      signal: AbortSignal.timeout(10000),
    })
      .then((res) => res.json())
      .then((data: any) => {
        if (!cancelled && data?.success && data.telegram_user) {
          setTgMiniAppSession({
            bot_username: String(data.bot_username || store.telegram_bot.bot_username || ''),
            tg_user_id: String(data.telegram_user.id || ''),
            display_name: String(data.telegram_user.display_name || ''),
            username: data.telegram_user.username || null,
            wallet_linked: Boolean(data.wallet_linked),
            miniapp_session_token: String(data.miniapp_session_token || ''),
          });
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [slug, store?.id, store?.telegram_bot?.active]);

  // Auto-open product modal when opened from Telegram Bot Mini App deep-link (?product=<id>&src=tg_bot)
  useEffect(() => {
    if (typeof window === 'undefined' || !products.length) return;
    const params = new URLSearchParams(window.location.search);
    const targetProdId = (params.get('product') || '').trim();
    if (!targetProdId || deepLinkProductHandledRef.current === `${slug}:${targetProdId}`) return;
    const match = products.find((item) => String(item.id) === targetProdId);
    if (match) {
      deepLinkProductHandledRef.current = `${slug}:${targetProdId}`;
      openProductModal(match);
    }
  }, [slug, products]);

  const closeProductModal = () => {
    // P2-3: Synchronously close native Top Layer <dialog> before sibling modals open (prevents Top Layer overlap & focus drop)
    if (productDialogRef.current?.open) {
      try {
        productDialogRef.current.close();
      } catch {}
    }
    activeModalSessionRef.current += 1;
    setLightboxOpen(false);
    setSelectedProduct(null);
    setPurchasedOrder(null);
    setStorePurchasedWaybill(null);
    setStoreTrackingModalOrderId('');
    setStoreTrackingModalInitialOrder(null);
    setPurchaseError('');
    setDirectQrOrder(null);
    setDirectQrImg('');
    setDirectMomoSession(null);
    setDirectUniversalQrSession(null);
    setDirectGatewaySession(null);
    setRiskAckChecked(false);
  };

  // Poll Direct SePay VietQR, Direct MoMo & Direct Crypto/Alipay order status (guarded against unmount/modal switch race & terminal states)
  useEffect(() => {
    const activeParentId =
      directQrOrder?.parentId || directMomoSession?.parentId || directGatewaySession?.parentId;
    if (!activeParentId) return;
    let cancelled = false;
    const pollSessionId = activeModalSessionRef.current;
    const timer = setInterval(async () => {
      if (cancelled || activeModalSessionRef.current !== pollSessionId) return;
      try {
        const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(activeParentId)}`, {
          headers: getHeaders(),
        });
        if (cancelled || activeModalSessionRef.current !== pollSessionId) return;
        if (res.status === 401 || res.status === 403 || res.status === 404) {
          clearInterval(timer);
          return;
        }
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (cancelled || activeModalSessionRef.current !== pollSessionId) return;
        const nextStatus = String(data?.parent_order?.status || '').toUpperCase();
        if (nextStatus === 'PAID' || nextStatus === 'COMPLETED') {
          clearInterval(timer);
          const firstChild = (data.child_orders || [])[0];
          const childId = String(firstChild?.id || firstChild?.child_order_id || '').trim();
          const isChildPhysical =
            firstChild?.product_type === 'physical' || selectedProduct?.product_type === 'physical';
          if (isChildPhysical && childId) {
            requestStorePhysicalWaybill(childId, firstChild?.shipping_carrier);
          }
          setPurchasedOrder(firstChild || { delivered_code: '' });
          setDirectQrOrder(null);
          setDirectQrImg('');
          setDirectMomoSession(null);
          setDirectUniversalQrSession(null);
          setDirectGatewaySession(null);
        } else if (['EXPIRED', 'CANCELLED', 'CANCELED', 'FAILED', 'REFUNDED'].includes(nextStatus)) {
          clearInterval(timer);
          setDirectQrOrder(null);
          setDirectQrImg('');
          setDirectMomoSession(null);
          setDirectUniversalQrSession(null);
          setDirectGatewaySession(null);
        }
      } catch {}
    }, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [directQrOrder?.parentId, directMomoSession?.parentId, directGatewaySession?.parentId]);

  // Quietly probe Sub-Shop Deal Hunter tab availability (fail-closed false)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setDealHunterEnabled(false);
    setActiveTab((prev) => (prev === 'deal_hunter' ? 'all' : prev));

    if (!slug) {
      return () => {
        active = false;
        controller.abort();
      };
    }

    fetch(`/api/deal-hunter/config?seller_slug=${encodeURIComponent(slug)}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active) return;
        setDealHunterEnabled(Boolean(payload?.success && payload.surface_enabled === true));
      })
      .catch(() => {
        if (!active) return;
        setDealHunterEnabled(false);
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [slug]);

  // Fetch Store, Products & Ratings in parallel
  useEffect(() => {
    let active = true;
    const fetchStoreData = async () => {
      setLoading(true);
      setErrorMsg('');
      setBrokenImages({});
      setSelectedCollection('all');
      setTgMiniAppSession(null);
      setTgAutoLinking(false);
      try {
        const storeRes = await fetch(`/api/stores/${encodeURIComponent(slug)}`);
        const storeData = await storeRes.json().catch(() => ({}));
        if (!active) return;

        if (!storeData.success || !storeData.store) {
          setErrorMsg(storeData.error || t('publicStore.notFoundDesc'));
          setLoading(false);
          return;
        }

        setStore(storeData.store);
        setIsVacation(Boolean(storeData.store.is_vacation));

        const [prodsRes, ratingsRes] = await Promise.all([
          fetch(`/api/stores/${encodeURIComponent(slug)}/products`).catch(() => null),
          fetch(`/api/stores/${encodeURIComponent(slug)}/ratings`).catch(() => null),
        ]);

        if (!active) return;

        if (prodsRes) {
          const prodsData = await prodsRes.json().catch(() => ({}));
          if (prodsData.success) {
            setProducts(prodsData.products || []);
            if (prodsData.is_vacation) setIsVacation(true);
          }
        }

        if (ratingsRes) {
          const ratingsJson = await ratingsRes.json().catch(() => ({}));
          if (ratingsJson.success) {
            setRatingsData({
              avg_stars: ratingsJson.avg_stars,
              total_ratings: ratingsJson.total_ratings || 0,
              ratings: ratingsJson.ratings || [],
            });
          }
        }
      } catch {
        if (active) setErrorMsg(t('publicStore.connectionError'));
      } finally {
        if (active) setLoading(false);
      }
    };

    if (slug) {
      fetchStoreData();
    }
    return () => {
      active = false;
    };
  }, [slug, t]);

  const storeVouchers: any[] = useMemo(
    () => (Array.isArray(store?.vouchers) ? store.vouchers : []),
    [store?.vouchers]
  );

  // Derived catalog counts, multi-industry collection filter chips & filtered products
  const digitalCount = useMemo(
    () => products.filter((p) => (p.product_type || 'digital') !== 'physical').length,
    [products]
  );
  const physicalCount = useMemo(
    () => products.filter((p) => p.product_type === 'physical').length,
    [products]
  );

  const collectionChips = useMemo(() => {
    const map = new Map<string, { key: string; name: string; count: number }>();
    const declaredCollections: string[] = Array.isArray(store?.shop_categories)
      ? store.shop_categories
      : parseSafeJsonArray<string>(store?.shop_categories_json);
    for (const col of declaredCollections) {
      const clean = String(col || '').trim();
      if (clean) {
        map.set(clean.toLowerCase(), { key: clean.toLowerCase(), name: clean, count: 0 });
      }
    }
    for (const p of products) {
      const label = String(
        p.shop_category || p.category_name || p.game_name || t('publicStore.otherCategory')
      ).trim();
      const key = label.toLowerCase();
      const cur = map.get(key);
      if (cur) {
        cur.count += 1;
      } else {
        map.set(key, { key, name: label, count: 1 });
      }
    }
    return Array.from(map.values())
      .filter((c) => c.count > 0)
      .sort((a, b) => b.count - a.count);
  }, [products, store?.shop_categories, store?.shop_categories_json, t]);

  const storeSourceFilterChips = useMemo(() => {
    let internalCount = 0;
    const platformCounts = new Map<ExternalPlatformCode, number>();
    for (const p of products) {
      if (isExternalLinkProduct(p)) {
        const code = (String(p.external_platform || 'OTHER_EXTERNAL').toUpperCase() as ExternalPlatformCode);
        platformCounts.set(code, (platformCounts.get(code) || 0) + 1);
      } else {
        internalCount += 1;
      }
    }
    const chips: Array<{ id: 'all' | 'internal' | ExternalPlatformCode; label: string; count: number }> = [
      { id: 'all', label: t('externalLink.sourceFilterAll'), count: products.length },
      { id: 'internal', label: t('externalLink.sourceFilterInternal'), count: internalCount },
    ];
    for (const meta of EXTERNAL_PLATFORMS) {
      const cnt = platformCounts.get(meta.code) || 0;
      if (cnt > 0) chips.push({ id: meta.code, label: meta.label, count: cnt });
    }
    const otherCnt = platformCounts.get('OTHER_EXTERNAL') || 0;
    if (otherCnt > 0) chips.push({ id: 'OTHER_EXTERNAL', label: t('externalLink.otherExternalLabel'), count: otherCnt });
    return { chips, hasExternal: Array.from(platformCounts.values()).some((c) => c > 0) };
  }, [products, t]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = products.filter((p) => {
      const pIsExternal = isExternalLinkProduct(p);
      const pType = p.product_type === 'physical' ? 'physical' : 'digital';
      if (activeTab === 'digital' && pType !== 'digital') return false;
      if (activeTab === 'physical' && (pType !== 'physical' || pIsExternal)) return false;
      if (selectedSourceFilter === 'internal' && pIsExternal) return false;
      if (selectedSourceFilter !== 'all' && selectedSourceFilter !== 'internal') {
        if (!pIsExternal || String(p.external_platform || 'OTHER_EXTERNAL').toUpperCase() !== selectedSourceFilter) {
          return false;
        }
      }
      if (selectedCollection !== 'all') {
        const pCol = String(
          p.shop_category || p.category_name || p.game_name || t('publicStore.otherCategory')
        )
          .trim()
          .toLowerCase();
        if (pCol !== selectedCollection) return false;
      }
      if (inStockOnly && !pIsExternal && !p.has_stock) return false;
      if (q) {
        const hay = `${p.name || ''} ${p.shop_category || ''} ${p.category_name || ''} ${p.sku || ''} ${p.game_name || ''} ${p.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price_asc') return Number(a.price_core || 0) - Number(b.price_core || 0);
      if (sortBy === 'price_desc') return Number(b.price_core || 0) - Number(a.price_core || 0);
      if (sortBy === 'best_selling') return Number(b.sold_count || 0) - Number(a.sold_count || 0);
      const featDiff = Number(b.is_featured || 0) - Number(a.is_featured || 0);
      if (featDiff !== 0) return featDiff;
      return new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime();
    });
  }, [products, activeTab, selectedSourceFilter, selectedCollection, inStockOnly, searchQuery, sortBy, t]);

  // Active Modal Derived Data (10-Photo Gallery, Variants, Specs & Live Voucher Discount)
  const activeGalleryImages = useMemo(
    () => (selectedProduct ? extractProductGallery(selectedProduct) : []),
    [selectedProduct]
  );

  const activeVariants: ProductVariantItem[] = useMemo(() => {
    if (!selectedProduct) return [];
    return Array.isArray(selectedProduct.variants)
      ? selectedProduct.variants
      : parseSafeJsonArray<ProductVariantItem>(selectedProduct.variants_json);
  }, [selectedProduct]);

  const activeSpecs: ProductSpecItem[] = useMemo(() => {
    if (!selectedProduct) return [];
    return Array.isArray(selectedProduct.specs)
      ? selectedProduct.specs
      : parseSafeJsonArray<ProductSpecItem>(selectedProduct.specs_json);
  }, [selectedProduct]);

  const activeVariantObj = useMemo(() => {
    if (activeVariants.length === 0) return null;
    return activeVariants.find((v) => v.id === selectedVariantId) || activeVariants[0] || null;
  }, [activeVariants, selectedVariantId]);

  const activeUnitPrice = useMemo(() => {
    if (!selectedProduct) return 0;
    if (activeVariantObj && Number(activeVariantObj.price_core) > 0) {
      return Number(activeVariantObj.price_core);
    }
    return Number(selectedProduct.price_core || 0);
  }, [selectedProduct, activeVariantObj]);

  const appliedVoucherPreview = useMemo(() => {
    const cleanCode = voucherInput.trim().toUpperCase();
    if (!cleanCode || activeUnitPrice <= 0) return { discount: 0, voucher: null, invalidMin: false };
    const matched = storeVouchers.find((v) => String(v.code || '').toUpperCase() === cleanCode);
    if (!matched) return { discount: 0, voucher: null, invalidMin: false };
    if (activeUnitPrice < Number(matched.min_order_core || 0)) {
      return { discount: 0, voucher: matched, invalidMin: true };
    }
    let discount = 0;
    if (matched.discount_type === 'PERCENT') {
      discount = Math.floor((activeUnitPrice * Number(matched.discount_value || 0)) / 100);
      if (Number(matched.max_discount_core || 0) > 0) {
        discount = Math.min(discount, Number(matched.max_discount_core));
      }
    } else {
      discount = Number(matched.discount_value || 0);
    }
    discount = Math.max(0, Math.min(discount, Math.max(0, activeUnitPrice - 1)));
    return { discount, voucher: matched, invalidMin: false };
  }, [voucherInput, activeUnitPrice, storeVouchers]);

  const appliedPlatformPreview = useMemo(() => {
    if (!platformWalletEnabled) return { discount: 0, voucher: null as VoucherItem | null, invalidMin: false };
    const cleanCode = platformVoucherInput.trim().toUpperCase();
    if (!cleanCode || activeUnitPrice <= 0) return { discount: 0, voucher: null as VoucherItem | null, invalidMin: false };
    const matched = platformVouchersList.find((v) => v.code.toUpperCase() === cleanCode);
    if (!matched) return { discount: 0, voucher: null as VoucherItem | null, invalidMin: false };
    if (activeUnitPrice < Number(matched.minOrderValue || 0)) {
      return { discount: 0, voucher: matched, invalidMin: true };
    }
    const allowStack = store?.voucher_policy?.allow_platform_shop_stacking !== false;
    if (appliedVoucherPreview.voucher && !allowStack) {
      return { discount: 0, voucher: matched, invalidMin: false };
    }
    let discount = 0;
    if (matched.discountType === 'percent') {
      discount = Math.floor((activeUnitPrice * Number(matched.discountValue || 0)) / 100);
      if (matched.maxDiscount && Number(matched.maxDiscount) > 0) {
        discount = Math.min(discount, Number(matched.maxDiscount));
      }
    } else {
      discount = Number(matched.discountValue || 0);
    }
    const remainingAfterShop = Math.max(1, activeUnitPrice - appliedVoucherPreview.discount);
    discount = Math.max(0, Math.min(discount, Math.max(0, remainingAfterShop - 1)));
    return { discount, voucher: matched, invalidMin: false };
  }, [platformWalletEnabled, platformVoucherInput, activeUnitPrice, platformVouchersList, appliedVoucherPreview.voucher, appliedVoucherPreview.discount, store?.voucher_policy?.allow_platform_shop_stacking]);

  const isSelectedProductPhysical = selectedProduct?.product_type === 'physical';
  const storePhysicalShippingFee = isSelectedProductPhysical
    ? shippingService.calculateFee(storeShipCarrier, storeShipAddress)
    : 0;

  const finalPayableCore =
    Math.max(
      1,
      activeUnitPrice - appliedVoucherPreview.discount - appliedPlatformPreview.discount
    ) + storePhysicalShippingFee;

  const validateStorePhysicalShipping = (): {
    ok: boolean;
    payload?: {
      shipping_name: string;
      shipping_phone: string;
      shipping_address: string;
      shipping_note?: string;
      shipping_carrier: CarrierCode;
      shipping_fee: number;
    };
  } => {
    if (!isSelectedProductPhysical) return { ok: true };
    const cleanName = storeShipName.trim();
    const cleanPhone = storeShipPhone.trim().replace(/\s+/g, '');
    const cleanAddr = storeShipAddress.trim();
    if (cleanName.length < 2) {
      setPurchaseError(t('cart.errors.missingShippingName'));
      return { ok: false };
    }
    if (!/^(0|\+84)[35789][0-9]{8}$/.test(cleanPhone)) {
      setPurchaseError(t('cart.errors.invalidShippingPhone'));
      return { ok: false };
    }
    if (cleanAddr.length < 6) {
      setPurchaseError(t('cart.errors.missingShippingAddress'));
      return { ok: false };
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(
          'pine_shipping_info',
          JSON.stringify({ name: cleanName, phone: cleanPhone, address: cleanAddr })
        );
      }
    } catch {}
    return {
      ok: true,
      payload: {
        shipping_name: cleanName,
        shipping_phone: cleanPhone,
        shipping_address: cleanAddr,
        shipping_note: buyerNote.trim() || undefined,
        shipping_carrier: storeShipCarrier,
        shipping_fee: storePhysicalShippingFee,
      },
    };
  };

  const storePublicUrl = useMemo(() => {
    const path = `${getStorefrontLangPrefix(language)}/gian-hang/${slug}`;
    return typeof window !== 'undefined' ? `${window.location.origin}${path}` : path;
  }, [slug, language]);

  const handleCopyStoreUrl = async () => {
    try {
      await navigator.clipboard.writeText(storePublicUrl);
      setCopiedStoreUrl(true);
      setTimeout(() => setCopiedStoreUrl(false), 2000);
    } catch {}
  };

  const handleOpenShareQr = async () => {
    setShowShareQrModal(true);
    try {
      const url = await QRCode.toDataURL(storePublicUrl, { margin: 1.5, width: 220 });
      setShareQrDataUrl(url);
    } catch {}
  };

  const handleSaveShopVoucher = (code: string) => {
    setSavedVoucherCode(code);
    setVoucherInput(code);
    setCartToast({
      message: t('publicStore.voucherSavedToast', { code }),
      success: true,
    });
    setTimeout(() => setCartToast(null), 2800);
  };

  const handleSelectTab = (tabId: StoreTabId) => {
    setActiveTab(tabId);
    const btn = tabButtonRefs.current[tabId];
    if (btn && typeof btn.scrollIntoView === 'function') {
      try {
        btn.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      } catch {}
    }
  };

  const handleAddToCart = async (p: any, variantOverride?: ProductVariantItem | null) => {
    const chosenPrice =
      variantOverride && Number(variantOverride.price_core) > 0
        ? Number(variantOverride.price_core)
        : Number(p.price_core || 0);
    const res = await cartService.addToCartDurable({
      productId: p.id,
      productName: p.name,
      priceCore: chosenPrice,
      sellerId: store?.id || p.seller_id,
      sellerName: store?.name || t('publicStore.storeFallbackName'),
      sellerSlug: slug,
      sellerAvatar: store?.avatar_url,
      gameSlug: p.game_slug,
      gameName: p.category_name || p.game_name,
      coverUrl: extractProductGallery(p)[0],
      variantId: variantOverride?.id,
      variantName: variantOverride?.name,
      productType: p.product_type === 'physical' ? 'physical' : 'digital',
      weightGrams: Number(p.weight_grams || 0) || undefined,
      warehouseAddress: p.product_type === 'physical' ? p.warehouse_address || undefined : undefined,
    });
    const toastDisplayName =
      res.displayName ||
      (variantOverride?.name && variantOverride.name.trim().toLowerCase() !== String(p.name || '').trim().toLowerCase()
        ? `${p.name} (${variantOverride.name})`
        : String(p.name || ''));
    const toastMessage = res.storageError || res.code === 'STORAGE_ERROR'
      ? t('cart.storageSaveFailedToast')
      : res.success && res.committed
        ? t('cart.toasts.addedItem', { name: toastDisplayName })
        : res.alreadyInCart || res.code === 'ALREADY_IN_CART'
          ? t('cart.toasts.alreadyInCart', { name: toastDisplayName })
          : res.code === 'INVALID_PRODUCT'
            ? t('cart.toasts.invalidProduct')
            : res.message;
    setCartToast({
      message: toastMessage,
      success: Boolean(res.success && res.committed),
    });
    setTimeout(() => setCartToast(null), 3000);
  };

  const isStoreRiskBlocked = Boolean(
    store?.risk_summary && (store.risk_summary.hard_blocked || store.risk_summary.risk_tier === 'BLOCKED')
  );
  const isStoreRiskHighUnacked = Boolean(
    store?.risk_summary && store.risk_summary.risk_tier === 'HIGH' && !riskAckChecked
  );
  const isStoreRiskGateClosed = isStoreRiskBlocked || isStoreRiskHighUnacked;

  const handleCreateDirectQr = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!selectedProduct) return;
    if (isStoreRiskBlocked) {
      setPurchaseError(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isStoreRiskHighUnacked) {
      setPurchaseError(t('shopRisk.highAckRequiredHint'));
      return;
    }
    const shipVal = validateStorePhysicalShipping();
    if (!shipVal.ok) return;
    setCreatingQr(true);
    setPurchaseError('');
    try {
      const res = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          items: [
            {
              product_id: selectedProduct.id,
              quantity: 1,
              variant_id: activeVariantObj?.id,
              variant_name: activeVariantObj?.name,
            },
          ],
          voucher_code: voucherInput.trim().toUpperCase() || undefined,
          payment_preference: 'QR',
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && store?.id ? [store.id] : [],
          ...(shipVal.payload || {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const grp = Array.isArray(data?.shop_groups) ? data.shop_groups[0] : null;
      if (!res.ok || !data.success || !grp?.qr_allowed || !grp?.qr_payload) {
        setPurchaseError(data.error || t('checkoutModal.sellerCoreOnlyNote'));
        return;
      }
      const imgUrl = await QRCode.toDataURL(grp.qr_payload, { margin: 1.5, width: 220 });
      setDirectQrImg(imgUrl);
      setDirectQrOrder({
        parentId: data.parent_order.id,
        bankName: grp.bank_name,
        accountNumber: grp.account_number,
        bankAccount: grp.bank_account,
        amount: grp.total_amount,
        content: grp.qr_content,
      });
    } catch {
      setPurchaseError(t('sellerSepay.connectionError'));
    } finally {
      setCreatingQr(false);
    }
  };

  const handleCreateDirectMomo = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!selectedProduct || !store) return;
    if (platformVoucherInput.trim()) {
      setPurchaseError(t('sellerMomo.platformVoucherBlockedNote'));
      return;
    }
    if (isStoreRiskBlocked) {
      setPurchaseError(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isStoreRiskHighUnacked) {
      setPurchaseError(t('shopRisk.highAckRequiredHint'));
      return;
    }
    const shipVal = validateStorePhysicalShipping();
    if (!shipVal.ok) return;
    setCreatingMomo(true);
    setPurchaseError('');
    try {
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          items: [
            {
              product_id: selectedProduct.id,
              quantity: 1,
              variant_id: activeVariantObj?.id,
              variant_name: activeVariantObj?.name,
            },
          ],
          voucher_code: voucherInput.trim().toUpperCase() || undefined,
          payment_preference: 'MOMO',
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && store?.id ? [store.id] : [],
          ...(shipVal.payload || {}),
        }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setPurchaseError(orderData.error || t('sellerMomo.connectionError'));
        return;
      }

      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            gateway: 'MOMO',
            seller_id: store.id,
            redirect_url: `${window.location.origin}/?gateway_return=momo&order_id=${encodeURIComponent(
              orderData.parent_order.id
            )}&seller_id=${encodeURIComponent(store.id)}`,
          }),
        }
      );
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || !initData.pay_url) {
        setPurchaseError(initData.error || t('sellerMomo.momoFallbackHint'));
        return;
      }

      setDirectMomoSession({
        parentId: orderData.parent_order.id,
        orderRef: initData.order_ref,
        amount: Number(initData.amount_vnd || orderData.parent_order.total_amount || 0),
        payUrl: initData.pay_url,
        qrCodeUrl: initData.qr_code_url || null,
        fallbackMethods: Array.isArray(initData.fallback_methods) ? initData.fallback_methods : ['CORE'],
      });
    } catch {
      setPurchaseError(t('sellerMomo.connectionError'));
    } finally {
      setCreatingMomo(false);
    }
  };

  const storeUniversalQrGateways = Array.isArray(store?.universal_qr_gateways) ? store.universal_qr_gateways : [];
  const storeHasUniversalQr = Boolean(
    store?.available_gateways?.universal_qr || storeUniversalQrGateways.length > 0
  );
  const storeHasCrypto = Boolean(
    store?.crypto_available || store?.seller_crypto_available || store?.available_gateways?.crypto
  );
  const storeHasAlipay = Boolean(
    store?.alipay_available || store?.seller_alipay_available || store?.available_gateways?.alipay
  );
  const storeHasAnyDirectGateway = Boolean(
    store?.sepay_qr_available ||
      store?.momo_available ||
      store?.available_gateways?.momo ||
      storeHasUniversalQr ||
      storeHasCrypto ||
      storeHasAlipay
  );

  const handleCreateDirectUniversalQr = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!selectedProduct || !store) return;
    if (platformVoucherInput.trim()) {
      setPurchaseError(t('sellerMomo.platformVoucherBlockedNote'));
      return;
    }
    if (isStoreRiskBlocked) {
      setPurchaseError(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isStoreRiskHighUnacked) {
      setPurchaseError(t('shopRisk.highAckRequiredHint'));
      return;
    }
    const shipVal = validateStorePhysicalShipping();
    if (!shipVal.ok) return;
    setCreatingUniversalQr(true);
    setPurchaseError('');
    try {
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          items: [
            {
              product_id: selectedProduct.id,
              quantity: 1,
              variant_id: activeVariantObj?.id,
              variant_name: activeVariantObj?.name,
            },
          ],
          voucher_code: voucherInput.trim().toUpperCase() || undefined,
          payment_preference: 'UNIVERSAL_QR',
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && store?.id ? [store.id] : [],
          ...(shipVal.payload || {}),
        }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setPurchaseError(orderData.error || t('sellerSepay.connectionError'));
        return;
      }
      const primaryGroup = Array.isArray(orderData?.shop_groups) ? orderData.shop_groups[0] : null;
      const targetSellerId = String(primaryGroup?.payee_seller_id || primaryGroup?.seller_id || store.id).trim();
      const chosenGatewayId = storeUniversalQrGateways[0]?.id;
      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            gateway: 'UNIVERSAL_QR',
            seller_id: targetSellerId,
            gateway_id: chosenGatewayId || undefined,
            redirect_url: `${window.location.origin}/?gateway_return=universal_qr&order_id=${encodeURIComponent(
              orderData.parent_order.id
            )}&seller_id=${encodeURIComponent(targetSellerId)}`,
          }),
        }
      );
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || !initData.intent_id) {
        setPurchaseError(initData.error || t('sellerSepay.connectionError'));
        return;
      }
      setDirectUniversalQrSession({
        ...initData,
        parent_order_id: orderData.parent_order.id,
      });
    } catch {
      setPurchaseError(t('sellerSepay.connectionError'));
    } finally {
      setCreatingUniversalQr(false);
    }
  };

  const handleCreateDirectGateway = async (gateway: 'CRYPTO' | 'ALIPAY') => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!selectedProduct || !store) return;
    if (platformVoucherInput.trim()) {
      setPurchaseError(
        gateway === 'CRYPTO' ? t('sellerCrypto.platformVoucherBlocked') : t('sellerAlipay.platformVoucherBlocked')
      );
      return;
    }
    if (isStoreRiskBlocked) {
      setPurchaseError(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isStoreRiskHighUnacked) {
      setPurchaseError(t('shopRisk.highAckRequiredHint'));
      return;
    }
    const shipVal = validateStorePhysicalShipping();
    if (!shipVal.ok) return;
    setCreatingDirectGateway(gateway);
    setPurchaseError('');
    try {
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          items: [
            {
              product_id: selectedProduct.id,
              quantity: 1,
              variant_id: activeVariantObj?.id,
              variant_name: activeVariantObj?.name,
            },
          ],
          voucher_code: voucherInput.trim().toUpperCase() || undefined,
          payment_preference: gateway,
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && store?.id ? [store.id] : [],
          ...(shipVal.payload || {}),
        }),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setPurchaseError(
          orderData.error ||
            (gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'))
        );
        return;
      }
      const primaryGroup = Array.isArray(orderData?.shop_groups) ? orderData.shop_groups[0] : null;
      const targetSellerId = String(primaryGroup?.payee_seller_id || primaryGroup?.seller_id || store.id).trim();
      const returnParam = gateway === 'CRYPTO' ? 'crypto' : 'alipay';
      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers: getHeaders(),
          body: JSON.stringify({
            gateway,
            seller_id: targetSellerId,
            redirect_url: `${window.location.origin}/?gateway_return=${returnParam}&order_id=${encodeURIComponent(
              orderData.parent_order.id
            )}&seller_id=${encodeURIComponent(targetSellerId)}`,
          }),
        }
      );
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || (!initData.pay_url && !initData.qr_code_url && !initData.pay_address)) {
        setPurchaseError(
          initData.error ||
            (gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'))
        );
        return;
      }
      const rawQrUrl = String(initData.qr_code_url || '').trim();
      const isQrImg = /^data:image\//i.test(rawQrUrl) || /\.(png|svg|webp|jpg|jpeg)(\?|$)/i.test(rawQrUrl);
      const qrSrc = String(initData.pay_address || (!isQrImg && rawQrUrl) || initData.pay_url || '').trim();
      let localQr: string | null = null;
      if (qrSrc) {
        try {
          localQr = await QRCode.toDataURL(qrSrc, { width: 200, margin: 1 });
        } catch {}
      }
      setDirectGatewaySession({
        gateway,
        parentId: orderData.parent_order.id,
        provider: String(initData.provider || gateway),
        payUrl: initData.pay_url || null,
        qrCodeUrl: isQrImg ? rawQrUrl : null,
        localQrDataUrl: localQr,
        payAddress: initData.pay_address || null,
        payAmountCrypto: initData.pay_amount_crypto ?? null,
        payCurrency: initData.pay_currency || null,
        amountVnd: Number(initData.amount_vnd || orderData.parent_order.total_amount || finalPayableCore),
      });
    } catch {
      setPurchaseError(gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'));
    } finally {
      setCreatingDirectGateway(null);
    }
  };

  const handlePurchase = async () => {
    if (!currentUser) {
      onOpenLogin();
      return;
    }
    if (!selectedProduct) return;
    if (!platformWalletEnabled) {
      if (store?.sepay_qr_available) {
        await handleCreateDirectQr();
        return;
      }
      if (storeHasUniversalQr) {
        await handleCreateDirectUniversalQr();
        return;
      }
      if (store?.momo_available || store?.available_gateways?.momo) {
        await handleCreateDirectMomo();
        return;
      }
      if (storeHasCrypto) {
        await handleCreateDirectGateway('CRYPTO');
        return;
      }
      if (storeHasAlipay) {
        await handleCreateDirectGateway('ALIPAY');
        return;
      }
      setPurchaseError(t('pw.noGatewayTitle'));
      return;
    }
    if (isStoreRiskBlocked) {
      setPurchaseError(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isStoreRiskHighUnacked) {
      setPurchaseError(t('shopRisk.highAckRequiredHint'));
      return;
    }
    const shipVal = validateStorePhysicalShipping();
    if (!shipVal.ok) return;

    setPurchasing(true);
    setPurchaseError('');
    try {
      const res = await fetch('/api/seller-orders', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify({
          product_id: selectedProduct.id,
          selected_variant: activeVariantObj?.name || undefined,
          variant_id: activeVariantObj?.id || undefined,
          buyer_note: buyerNote.trim() || undefined,
          voucher_code: voucherInput.trim().toUpperCase() || undefined,
          platform_voucher_code: platformVoucherInput.trim().toUpperCase() || undefined,
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && store?.id ? [store.id] : [],
          ...(shipVal.payload || {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (data.success) {
        if (isSelectedProductPhysical && data.order?.id) {
          requestStorePhysicalWaybill(String(data.order.id), data.order?.shipping_carrier);
        }
        setPurchasedOrder(data.order);
        if (typeof data.new_balance === 'number' && currentUser) {
          currentUser.wallet_balance = data.new_balance;
          dataService.saveCurrentUser(currentUser);
        }
      } else {
        setPurchaseError(mapPlatformWalletErrorCode(data.code || data.error, t, data.error || t('publicStore.paymentFailed')));
      }
    } catch {
      setPurchaseError(t('publicStore.connectionError'));
    } finally {
      setPurchasing(false);
      dataService.refreshCurrentUserBalance().catch(() => {});
    }
  };

  const copyDeliveredCode = () => {
    if (!purchasedOrder?.delivered_code) return;
    navigator.clipboard.writeText(purchasedOrder.delivered_code);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto px-4 py-6 space-y-6 animate-pulse">
        <div className="rounded-3xl overflow-hidden border border-border bg-card">
          <div className="h-44 bg-slate-200 dark:bg-slate-800" />
          <div className="p-6 grid grid-cols-2 sm:grid-cols-6 gap-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-14 rounded-xl bg-slate-100 dark:bg-slate-800/70" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-72 rounded-2xl bg-card border border-border" />
          ))}
        </div>
      </div>
    );
  }

  if (errorMsg || !store) {
    return (
      <div className="min-h-[60vh] flex flex-col items-center justify-center p-6 text-center">
        <div className="w-16 h-16 rounded-2xl bg-destructive/10 text-destructive flex items-center justify-center mb-4">
          <AlertCircle className="w-8 h-8" />
        </div>
        <h2 className="text-xl font-bold mb-2">{t('publicStore.notFoundTitle')}</h2>
        <p className="text-muted-foreground text-sm max-w-md mb-6">{errorMsg || t('publicStore.notFoundDesc')}</p>
        <button
          type="button"
          onClick={onNavigateHome}
          className="px-6 py-2.5 rounded-xl bg-primary text-primary-foreground text-xs font-bold shadow-sm cursor-pointer"
        >
          {t('publicStore.backHomeBtn')}
        </button>
      </div>
    );
  }

  const resolvedBannerId = store.effective_banner_preset || store.banner_preset;
  const bannerPreset = getStorefrontBannerPreset(resolvedBannerId);
  const isHolidayStore = isHolidayPresetId(bannerPreset.id);
  const holidayFxActive = isHolidayStore && store.holiday_fx_enabled !== false && !holidayFxPaused;
  const joinedLabel = store.created_at
    ? new Date(store.created_at).toLocaleDateString(localeTag, {
        month: 'short',
        year: 'numeric',
      })
    : '2026';

  const tabs: { id: StoreTabId; label: string; count?: number }[] = [
    { id: 'all', label: t('publicStore.tabAll'), count: products.length },
    ...(digitalCount > 0 ? [{ id: 'digital' as StoreTabId, label: t('publicStore.tabDigital'), count: digitalCount }] : []),
    ...(physicalCount > 0 ? [{ id: 'physical' as StoreTabId, label: t('publicStore.tabPhysical'), count: physicalCount }] : []),
    { id: 'reviews', label: t('publicStore.tabReviews'), count: ratingsData.total_ratings },
    { id: 'about', label: t('publicStore.tabAbout') },
    ...(dealHunterEnabled ? [{ id: 'deal_hunter' as StoreTabId, label: t('dealHunter.shopTabLabel') }] : []),
  ];

  const showingCatalog = activeTab === 'all' || activeTab === 'digital' || activeTab === 'physical';

  return (
    <div className="max-w-6xl mx-auto px-3 sm:px-5 py-5 sm:py-7 space-y-6">
      {/* ====================================================================
          1. FLAGSHIP STOREFRONT HERO, TRUST BAR & SHOP VOUCHERS STRIP
         ==================================================================== */}
      <section
        className={`rounded-3xl overflow-hidden bg-card border shadow-md ${
          isHolidayStore ? bannerPreset.shelfCardClass : 'border-border'
        }`}
      >
        {/* Hero Banner Stage */}
        <div className={`relative bg-gradient-to-r ${bannerPreset.gradientClass} text-white overflow-hidden`}>
          <div className="absolute inset-0 pointer-events-none" style={{ backgroundImage: bannerPreset.meshOverlay }} />
          {isHolidayStore && <HolidayParticlesLayer presetId={bannerPreset.id} paused={!holidayFxActive} />}
          {store.cover_url && (
            <img
              src={store.cover_url}
              alt=""
              className="absolute inset-0 w-full h-full object-cover opacity-40"
              onError={(e) => {
                (e.target as HTMLImageElement).style.display = 'none';
              }}
            />
          )}
          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/85 via-slate-950/35 to-slate-950/15" />

          <div className="relative z-10 p-5 sm:p-7 flex flex-col lg:flex-row lg:items-end justify-between gap-5">
            {/* Store Avatar + Title + Trust Badges */}
            <div className="flex items-start sm:items-center gap-4 min-w-0">
              <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl border-2 border-white/80 bg-slate-900/90 shadow-xl flex items-center justify-center text-white font-black text-3xl overflow-hidden shrink-0">
                {store.avatar_url && !brokenImages['__avatar__'] ? (
                  <img
                    src={store.avatar_url}
                    alt={store.name}
                    className="w-full h-full object-cover"
                    onError={() => setBrokenImages((prev) => ({ ...prev, __avatar__: true }))}
                  />
                ) : (
                  <span className="w-full h-full flex items-center justify-center bg-gradient-to-br from-white/25 to-white/5 tracking-tight">
                    {String(store.name || 'S').charAt(0).toUpperCase()}
                  </span>
                )}
              </div>

              <div className="min-w-0 space-y-1.5">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-extrabold uppercase tracking-wider border backdrop-blur-sm inline-flex items-center gap-1 ${bannerPreset.pillClass}`}>
                    <Award className="w-3 h-3" />
                    {isHolidayStore
                      ? `${bannerPreset.tagText} · ${t(`storefrontThemes.${bannerPreset.id}`)}`
                      : store.status === 'ACTIVE'
                      ? t('publicStore.badgeOfficial')
                      : t('publicStore.badgePartner')}
                  </span>
                  {store.sepay_qr_available && (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/25 text-emerald-100 border border-emerald-300/40 backdrop-blur-sm inline-flex items-center gap-1">
                      <QrCode className="w-3 h-3" /> {t('publicStore.badgeVietQr')}
                    </span>
                  )}
                  {isVacation ? (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/30 text-amber-100 border border-amber-300/40 inline-flex items-center gap-1">
                      <PauseCircle className="w-3 h-3" /> {t('publicStore.badgeVacation')}
                    </span>
                  ) : (
                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/15 text-emerald-200 border border-white/20 inline-flex items-center gap-1.5">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      {t('publicStore.badgeOnline')}
                    </span>
                  )}
                  <PaymentCountryBadge
                    displayCountry={store.payment_display_country}
                    countries={store.payment_countries}
                    gateways={store.payment_active_gateways}
                    verified={Boolean(store.payment_country_verified)}
                  />
                </div>

                <h1 className="text-2xl sm:text-3xl font-black tracking-tight text-white truncate">
                  {store.name}
                </h1>

                <div className="flex items-center gap-2.5 text-xs text-white/85 flex-wrap">
                  <span className="inline-flex items-center gap-1">
                    <Store className="w-3.5 h-3.5 opacity-80" />
                    <span>{t('publicStore.verifiedOnBrand', { brandName: brand.brandName })}</span>
                  </span>
                  <span className="opacity-50">•</span>
                  <span className="inline-flex items-center gap-1 font-mono text-[11px] bg-black/25 px-2 py-0.5 rounded-md">
                    /gian-hang/{store.slug}
                  </span>
                </div>
              </div>
            </div>

            {/* Store Share, Festival Emblem & Quick Actions */}
            <div className="flex items-center gap-2.5 shrink-0 flex-wrap">
              {isHolidayStore && (
                <HolidayEmblemSvg presetId={bannerPreset.id} size="sm" className="hidden sm:block mr-1" />
              )}
              {isHolidayStore && store.holiday_fx_enabled !== false && (
                <button
                  type="button"
                  onClick={() => setHolidayFxPaused((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-black/30 hover:bg-black/45 backdrop-blur-md border border-white/25 text-white text-xs font-bold transition cursor-pointer"
                >
                  {holidayFxPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                  <span>
                    {holidayFxPaused ? t('holidayThemes.storefront.playFx') : t('holidayThemes.storefront.pauseFx')}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!currentUser) {
                    onOpenLogin();
                    return;
                  }
                  dispatchOpenChatIntent({ sellerId: store.id, sellerSlug: store.slug || slug });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold shadow-md border border-white/25 transition cursor-pointer"
              >
                <MessageSquare className="w-3.5 h-3.5" />
                <span>{t('messaging.chatNowBtn')}</span>
              </button>
              <button
                type="button"
                onClick={handleCopyStoreUrl}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white/15 hover:bg-white/25 backdrop-blur-md border border-white/25 text-white text-xs font-bold transition cursor-pointer"
              >
                {copiedStoreUrl ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedStoreUrl ? t('publicStore.copiedLinkBtn') : t('publicStore.copyLinkBtn')}</span>
              </button>
              <button
                type="button"
                onClick={handleOpenShareQr}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-slate-900 hover:bg-slate-100 text-xs font-extrabold shadow-md transition cursor-pointer"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>{t('publicStore.shareQrBtn')}</span>
              </button>
              {platformWalletEnabled && store?.telegram_bot?.active && store?.telegram_bot?.bot_username && (
                <button
                  type="button"
                  disabled={linkingTgBot}
                  onClick={async () => {
                    if (!currentUser) {
                      onOpenLogin();
                      return;
                    }
                    setLinkingTgBot(true);
                    try {
                      const tok = getAuthToken();
                      const res = await fetch('/api/telegram/seller-link', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
                        },
                        body: JSON.stringify({ seller_id: store.id }),
                        signal: AbortSignal.timeout(12000),
                      });
                      const data = await res.json();
                      if (data.success && data.deep_link) {
                        navigator.clipboard?.writeText(String(data.deep_link)).catch(() => {});
                        window.open(String(data.deep_link), '_blank', 'noopener,noreferrer');
                        setCartToast({ message: t('publicStore.linkTelegramBotSuccess', { bot: store.telegram_bot.bot_username }), success: true });
                      } else {
                        setCartToast({ message: data.error || t('publicStore.linkTelegramBotError'), success: false });
                      }
                    } catch {
                      setCartToast({ message: t('publicStore.linkTelegramBotError'), success: false });
                    } finally {
                      setLinkingTgBot(false);
                      setTimeout(() => setCartToast(null), 5000);
                    }
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-sky-500 hover:bg-sky-600 text-white text-xs font-extrabold shadow-md border border-white/25 transition cursor-pointer disabled:opacity-60"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>
                    {linkingTgBot
                      ? t('publicStore.linkTelegramBotLoading')
                      : t('publicStore.linkTelegramBotBtn', { bot: store.telegram_bot.bot_username })}
                  </span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Wave 2.1: Telegram Mini App Recognized Buyer Strip */}
        {tgMiniAppSession && (
          <div
            data-testid="tg-miniapp-recognized-banner"
            className="px-4 py-2.5 border-b border-sky-200 dark:border-sky-800/60 bg-sky-50/90 dark:bg-sky-950/35 flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <div className="flex items-center gap-2 min-w-0 text-sky-900 dark:text-sky-200">
              <CheckCircle2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" aria-hidden="true" />
              <span className="truncate font-semibold">
                {t('publicStore.tgMiniAppWelcome', {
                  name: tgMiniAppSession.username
                    ? `${tgMiniAppSession.display_name} (@${tgMiniAppSession.username})`
                    : `${tgMiniAppSession.display_name} (#${tgMiniAppSession.tg_user_id})`,
                  bot: tgMiniAppSession.bot_username,
                })}
              </span>
              {platformWalletEnabled && tgMiniAppSession.wallet_linked && (
                <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold shrink-0">
                  {t('publicStore.tgMiniAppWalletLinkedBadge')}
                </span>
              )}
            </div>
            {platformWalletEnabled && currentUser && !tgMiniAppSession.wallet_linked && (
              <button
                type="button"
                data-testid="tg-miniapp-autolink-btn"
                disabled={tgAutoLinking}
                onClick={async () => {
                  // P0-1: Route Core Wallet linking strictly through buyer-initiated /api/telegram/seller-link deep-link
                  // so buyer's own Telegram client proves ownership via /start link_<token> (zero seller-forged initData hijack).
                  const tok = getAuthToken();
                  if (!tok || !store?.id) return;
                  setTgAutoLinking(true);
                  try {
                    const res = await fetch('/api/telegram/seller-link', {
                      method: 'POST',
                      headers: {
                        'Content-Type': 'application/json',
                        Authorization: `Bearer ${tok}`,
                      },
                      body: JSON.stringify({ seller_id: store.id }),
                      signal: AbortSignal.timeout(12000),
                    });
                    const data: any = await res.json();
                    if (data?.success && data.deep_link) {
                      navigator.clipboard?.writeText(String(data.deep_link)).catch(() => {});
                      window.open(String(data.deep_link), '_blank', 'noopener,noreferrer');
                      setCartToast({
                        message: t('publicStore.linkTelegramBotSuccess', { bot: tgMiniAppSession.bot_username }),
                        success: true,
                      });
                    } else {
                      setCartToast({ message: data?.error || t('publicStore.linkTelegramBotError'), success: false });
                    }
                  } catch {
                    setCartToast({ message: t('publicStore.linkTelegramBotError'), success: false });
                  } finally {
                    setTgAutoLinking(false);
                    setTimeout(() => setCartToast(null), 5000);
                  }
                }}
                className="px-3 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[11px] font-bold cursor-pointer disabled:opacity-60 shrink-0"
              >
                {tgAutoLinking ? t('publicStore.linkTelegramBotLoading') : t('publicStore.tgMiniAppAutoLinkBtn')}
              </button>
            )}
          </div>
        )}

        {/* 6-Metric Live Trust Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 divide-y sm:divide-y-0 sm:divide-x divide-border/70 border-b border-border bg-background/60">
          <div className="px-4 py-3 flex items-center gap-2.5">
            <Package className="w-4 h-4 text-indigo-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricProducts')}</div>
              <div className="text-sm font-extrabold text-foreground">{Number(store.total_products ?? products.length).toLocaleString()}</div>
            </div>
          </div>

          <div className="px-4 py-3 flex items-center gap-2.5">
            <ShoppingBag className="w-4 h-4 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricCompleted')}</div>
              <div className="text-sm font-extrabold text-foreground">{Number(store.completed_orders_count || 0).toLocaleString()}</div>
            </div>
          </div>

          <div className="px-4 py-3 flex items-center gap-2.5">
            <Star className="w-4 h-4 text-amber-500 fill-amber-400 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricRating')}</div>
              <div className="text-sm font-extrabold text-foreground truncate">
                {ratingsData.total_ratings > 0 && ratingsData.avg_stars !== null
                  ? `${ratingsData.avg_stars}/5 (${ratingsData.total_ratings})`
                  : t('publicStore.noRatingShort')}
              </div>
            </div>
          </div>

          <div className="px-4 py-3 flex items-center gap-2.5">
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricReputation')}</div>
              {(() => {
                const rep = getClientTrustTier(store.reputation_score, 75);
                return (
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span className="text-sm font-extrabold text-emerald-600 dark:text-emerald-400">{rep.score} / 100</span>
                    <span className={`px-1.5 py-0.5 rounded-full text-[9px] font-bold border ${rep.badgeClass}`}>
                      {t(`trust.tiers.${rep.tier}`)}
                    </span>
                  </div>
                );
              })()}
            </div>
          </div>

          <div className="px-4 py-3 flex items-center gap-2.5">
            <Clock className="w-4 h-4 text-sky-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricSupport')}</div>
              <div className="text-xs font-bold text-foreground truncate">{store.support_hours || '08:00 - 22:00'}</div>
            </div>
          </div>

          <div className="px-4 py-3 flex items-center gap-2.5">
            <Calendar className="w-4 h-4 text-purple-500 shrink-0" />
            <div className="min-w-0">
              <div className="text-[10px] text-muted-foreground font-medium truncate">{t('publicStore.metricJoined')}</div>
              <div className="text-xs font-bold text-foreground truncate">{joinedLabel}</div>
            </div>
          </div>
        </div>

        {/* Pinned Notice + Shop Risk Warning Banner + 3-Pillar Buyer Protection + Shop Vouchers Strip */}
        <div className="p-4 sm:px-6 space-y-3.5 bg-card">
          {store.risk_summary && store.risk_summary.risk_tier !== 'SAFE' && (
            <ShopRiskBanner
              risk={store.risk_summary}
              shopName={store.name}
              compact
            />
          )}
          {store.pinned_notice && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-semibold flex items-start gap-2.5">
              <Megaphone className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
              <span className="leading-relaxed">{store.pinned_notice}</span>
            </div>
          )}

          {(() => {
            const warrantyText = String(store.warranty_policy || '').trim();
            const refundText = String(store.refund_policy || '').trim();
            const guaranteeText = String(store.payment_guarantee_policy || '').trim();
            const configuredCount =
              (warrantyText ? 1 : 0) + (refundText ? 1 : 0) + (guaranteeText ? 1 : 0);
            const gridColsClass =
              configuredCount >= 3
                ? 'grid-cols-1 md:grid-cols-3'
                : configuredCount === 2
                  ? 'grid-cols-1 md:grid-cols-2'
                  : 'grid-cols-1';
            return (
              <div
                className={configuredCount > 0 ? `grid ${gridColsClass} gap-2.5 text-xs` : 'sr-only'}
                data-testid="public-store-policy-pillars"
              >
                {warrantyText ? (
                  <div className="p-3 rounded-2xl bg-muted/40 border border-border/70 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-bold text-foreground">{t('publicStore.pillarWarrantyTitle')}</div>
                      <div className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5" data-testid="store-policy-warranty-content">
                        {warrantyText}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="sr-only" data-testid="store-policy-warranty-content" />
                )}

                {refundText ? (
                  <div className="p-3 rounded-2xl bg-muted/40 border border-border/70 flex items-start gap-2.5">
                    <FileCheck2 className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-bold text-foreground">{t('publicStore.pillarRefundTitle')}</div>
                      <div className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5" data-testid="store-policy-refund-content">
                        {refundText}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="sr-only" data-testid="store-policy-refund-content" />
                )}

                {guaranteeText ? (
                  <div className="p-3 rounded-2xl bg-muted/40 border border-border/70 flex items-start gap-2.5">
                    <Zap className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                    <div className="min-w-0">
                      <div className="font-bold text-foreground">{t('publicStore.pillarEscrowTitle')}</div>
                      <div className="text-[11px] text-muted-foreground line-clamp-2 mt-0.5" data-testid="store-policy-guarantee-content">
                        {guaranteeText}
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="sr-only" data-testid="store-policy-guarantee-content" />
                )}
              </div>
            );
          })()}

          {/* Shop Vouchers Strip (Shopee Mall Style) */}
          {storeVouchers.length > 0 && (
            <div className="pt-1 space-y-2">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-extrabold text-foreground inline-flex items-center gap-1.5">
                  <Ticket className="w-4 h-4 text-primary" />
                  <span>{t('publicStore.shopVouchersTitle')}</span>
                </span>
                {savedVoucherCode && (
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                    {t('publicStore.savedVoucherReady', { code: savedVoucherCode })}
                  </span>
                )}
              </div>

              <div className="flex items-stretch gap-2.5 overflow-x-auto scrollbar-none pb-1">
                {storeVouchers.map((v: any) => {
                  const isSaved = savedVoucherCode === v.code;
                  const discountText =
                    v.discount_type === 'PERCENT'
                      ? `-${v.discount_value}%`
                      : `-${formatStorePrice(Number(v.discount_value || 0))}`;
                  return (
                    <div
                      key={v.id || v.code}
                      className="flex-none min-w-[235px] max-w-[270px] p-3 rounded-2xl bg-primary/5 border border-dashed border-primary/40 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="text-sm font-black text-primary">{discountText}</span>
                          <span className="px-1.5 py-0.2 rounded bg-primary/15 text-primary font-mono text-[10px] font-bold">
                            {v.code}
                          </span>
                          {Number(v.is_featured_on_mall || 0) === 1 && (
                            <span className="px-1.5 py-0.2 rounded bg-orange-500/15 text-orange-600 dark:text-orange-400 text-[9px] font-extrabold">
                              {t('publicStore.voucherFeaturedBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-muted-foreground truncate mt-0.5">
                          {Number(v.min_order_core || 0) > 0
                            ? t('publicStore.voucherMinSpend', {
                                amount: formatStorePrice(Number(v.min_order_core)),
                              })
                            : t('publicStore.voucherNoMinSpend')}
                          {v.discount_type === 'PERCENT' && Number(v.max_discount_core || 0) > 0
                            ? ` • ${t('publicStore.voucherMaxCap', { amount: formatStorePrice(Number(v.max_discount_core)) })}`
                            : ''}
                        </div>
                        {(Number(v.first_shop_order_only || 0) === 1 || Number(v.min_qty || 1) >= 2) && (
                          <div className="flex items-center gap-1 flex-wrap mt-1">
                            {Number(v.first_shop_order_only || 0) === 1 && (
                              <span className="px-1.5 py-0.2 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[9px] font-bold">
                                {t('publicStore.voucherFirstOrder')}
                              </span>
                            )}
                            {Number(v.min_qty || 1) >= 2 && (
                              <span className="px-1.5 py-0.2 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-[9px] font-bold">
                                {t('publicStore.voucherMinQty', { qty: v.min_qty })}
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleSaveShopVoucher(v.code)}
                        className={`px-2.5 py-1.5 rounded-xl text-[11px] font-extrabold shrink-0 transition cursor-pointer ${
                          isSaved
                            ? 'bg-emerald-600 text-white'
                            : 'bg-primary text-primary-foreground hover:opacity-90'
                        }`}
                      >
                        {isSaved ? t('publicStore.voucherSavedBtn') : t('publicStore.voucherSaveBtn')}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Vacation Notice Banner */}
      {isVacation && (
        <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-400 flex items-center gap-3">
          <PauseCircle className="w-6 h-6 shrink-0" />
          <div className="text-xs">
            <div className="font-bold text-sm">{t('publicStore.vacationTitle')}</div>
            <div className="opacity-90 mt-0.5">{t('publicStore.vacationDesc')}</div>
          </div>
        </div>
      )}

      {/* ====================================================================
          2. STOREFRONT TABS (WCAG 1.4.1 non-color underline, single-row scroll)
         ==================================================================== */}
      <div className="bg-card border border-border rounded-2xl shadow-xs overflow-hidden">
        <div
          role="tablist"
          aria-label={t('publicStore.tabsAriaLabel')}
          className="flex items-center overflow-x-auto scrollbar-none border-b border-border px-2 sm:px-4"
        >
          {tabs.map((tab) => {
            const isSelected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                ref={(el) => {
                  tabButtonRefs.current[tab.id] = el;
                }}
                type="button"
                role="tab"
                id={`store-tab-${tab.id}`}
                aria-selected={isSelected}
                onClick={() => handleSelectTab(tab.id)}
                className={`relative flex-none px-4 py-3.5 text-xs sm:text-sm font-bold whitespace-nowrap transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                  isSelected
                    ? 'text-primary'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <span>{tab.label}</span>
                {typeof tab.count === 'number' && (
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold ${
                      isSelected
                        ? 'bg-primary/15 text-primary'
                        : 'bg-muted text-muted-foreground'
                    }`}
                  >
                    {tab.count}
                  </span>
                )}
                {isSelected && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-2 bottom-0 border-b-[3px] border-primary rounded-t"
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Filter & Search Toolbar (only when viewing catalog tabs) */}
        {showingCatalog && (
          <div className="p-3.5 sm:p-4 bg-muted/20 border-b border-border/70 space-y-3">
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
              {/* In-Shop Search */}
              <div className="relative flex-1 min-w-0">
                <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder={t('publicStore.searchPlaceholder', { storeName: store.name })}
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-border bg-background text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <label className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-border bg-background text-xs font-semibold text-foreground cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={inStockOnly}
                    onChange={(e) => setInStockOnly(e.target.checked)}
                    className="w-3.5 h-3.5 rounded text-primary focus:ring-0"
                  />
                  <span>{t('publicStore.inStockOnly')}</span>
                </label>

                <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl border border-border bg-background text-xs">
                  <SlidersHorizontal className="w-3.5 h-3.5 text-muted-foreground shrink-0" />
                  <select
                    aria-label={t('publicStore.sortLabel')}
                    value={sortBy}
                    onChange={(e) => setSortBy(e.target.value as StoreSortId)}
                    className="bg-transparent text-xs font-semibold text-foreground focus:outline-none cursor-pointer"
                  >
                    <option value="newest">{t('publicStore.sortNewest')}</option>
                    <option value="best_selling">{t('publicStore.sortBestSelling')}</option>
                    <option value="price_asc">{t('publicStore.sortPriceAsc')}</option>
                    <option value="price_desc">{t('publicStore.sortPriceDesc')}</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Multi-Industry Shop Collection & Category Chips */}
            {collectionChips.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                <button
                  type="button"
                  onClick={() => setSelectedCollection('all')}
                  className={`flex-none px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                    selectedCollection === 'all'
                      ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                      : 'bg-background text-muted-foreground border-border hover:text-foreground'
                  }`}
                >
                  {t('publicStore.filterAllCategories')} ({products.length})
                </button>
                {collectionChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={() => setSelectedCollection(chip.key)}
                    className={`flex-none px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      selectedCollection === chip.key
                        ? 'bg-primary text-primary-foreground border-primary shadow-xs'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {chip.name} ({chip.count})
                  </button>
                ))}
              </div>
            )}

            {storeSourceFilterChips.hasExternal && (
              <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-0.5">
                {storeSourceFilterChips.chips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={() => setSelectedSourceFilter(chip.id)}
                    className={`flex-none px-3 py-1 rounded-full text-[11px] font-bold border transition cursor-pointer ${
                      selectedSourceFilter === chip.id
                        ? 'bg-[#ee4d2d] text-white border-[#ee4d2d] shadow-xs'
                        : 'bg-background text-muted-foreground border-border hover:text-foreground'
                    }`}
                  >
                    {chip.label} ({chip.count})
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            3. TAB PANEL CONTENT
           ==================================================================== */}
        <div
          role="tabpanel"
          aria-labelledby={`store-tab-${activeTab}`}
          className="p-4 sm:p-5"
          style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 600px' }}
        >
          {/* A. PRODUCT CATALOG GRID */}
          {showingCatalog && (
            <>
              {filteredProducts.length === 0 ? (
                <div className="py-16 text-center space-y-2">
                  <Package className="w-12 h-12 text-muted-foreground/40 mx-auto" />
                  <div className="text-sm font-bold text-foreground">{t('publicStore.emptyProductsTitle')}</div>
                  <p className="text-xs text-muted-foreground max-w-md mx-auto">
                    {searchQuery || selectedCollection !== 'all' || inStockOnly
                      ? t('publicStore.emptyFilterDesc')
                      : t('publicStore.emptyProductsDesc')}
                  </p>
                  {(searchQuery || selectedCollection !== 'all' || inStockOnly) && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchQuery('');
                        setSelectedCollection('all');
                        setInStockOnly(false);
                      }}
                      className="mt-2 px-4 py-1.5 rounded-xl border border-border text-xs font-bold hover:bg-muted cursor-pointer"
                    >
                      {t('publicStore.clearFiltersBtn')}
                    </button>
                  )}
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {filteredProducts.map((p) => {
                    const isExternal = isExternalLinkProduct(p);
                    const extPlatformCode = String(p.external_platform || 'OTHER_EXTERNAL').toUpperCase();
                    const extDomain = String(p.external_domain || '').trim();
                    const extPlatformMeta = getExternalPlatformMeta(extPlatformCode);
                    const extPlatformLabel = extPlatformMeta?.label || t('externalLink.otherExternalLabel');
                    const isPhysical = !isExternal && p.product_type === 'physical';
                    const gallery = extractProductGallery(p);
                    const resolvedImg = gallery[0];
                    const isImgBroken = Boolean(brokenImages[p.id]);
                    const isFeatured = Number(p.is_featured || 0) === 1;
                    const pVariants = Array.isArray(p.variants)
                      ? p.variants
                      : parseSafeJsonArray<any>(p.variants_json);
                    const hasDiscount =
                      Number(p.original_price_core || 0) > Number(p.price_core || 0) && Number(p.price_core || 0) > 0;
                    const discountPct = hasDiscount
                      ? Math.round(((p.original_price_core - p.price_core) / p.original_price_core) * 100)
                      : 0;
                    const categoryDisplay =
                      p.shop_category || p.category_name || p.game_name || t('publicStore.otherCategory');

                    return (
                      <article
                        key={p.id}
                        className={`group rounded-2xl bg-background border hover:shadow-lg transition-all overflow-hidden flex flex-col justify-between ${
                          isHolidayStore
                            ? bannerPreset.shelfCardClass
                            : 'border-border hover:border-primary/50'
                        }`}
                      >
                        <div>
                          {/* Card Media Stage (Click opens 10-Photo Detail Modal) */}
                          <div
                            onClick={() => openProductModal(p)}
                            className="relative aspect-[16/10] bg-gradient-to-br from-slate-900 via-slate-800 to-indigo-950 overflow-hidden border-b border-border/60 cursor-pointer"
                          >
                            {!isImgBroken ? (
                              <img
                                src={resolvedImg}
                                alt={p.name}
                                loading="lazy"
                                onError={(e) => {
                                  const el = e.currentTarget;
                                  if (isPhysical && !el.dataset.fb) {
                                    el.dataset.fb = '1';
                                    el.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                    return;
                                  }
                                  setBrokenImages((prev) => ({ ...prev, [p.id]: true }));
                                }}
                                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                              />
                            ) : (
                              <div
                                className={`w-full h-full bg-gradient-to-br ${bannerPreset.gradientClass} flex flex-col items-center justify-center p-4 text-center text-white`}
                              >
                                <div className="w-12 h-12 rounded-2xl bg-white/15 backdrop-blur border border-white/25 flex items-center justify-center text-xl font-black shadow-md mb-1.5">
                                  {String(categoryDisplay || p.name || 'S').charAt(0).toUpperCase()}
                                </div>
                                <span className="text-[11px] font-bold text-white/90 line-clamp-1">
                                  {categoryDisplay}
                                </span>
                              </div>
                            )}

                            {/* Top Badges */}
                            <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 flex-wrap">
                              {isFeatured && (
                                <span className="px-2 py-0.5 rounded-lg text-[10px] font-extrabold bg-amber-500 text-slate-950 shadow inline-flex items-center gap-1">
                                  <Star className="w-3 h-3 fill-current" />
                                  <span>{t('publicStore.featuredBadge')}</span>
                                </span>
                              )}
                              {isExternal ? (
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold backdrop-blur-md border inline-flex items-center gap-1 ${extPlatformMeta?.badgeClass || 'bg-emerald-950/75 text-emerald-200 border-emerald-400/40'}`}
                                >
                                  <ExternalLink className="w-3 h-3" />
                                  {extPlatformLabel}
                                </span>
                              ) : (
                                <span
                                  className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold backdrop-blur-md border inline-flex items-center gap-1 ${
                                    isPhysical
                                      ? 'bg-amber-950/75 text-amber-200 border-amber-400/40'
                                      : 'bg-slate-950/75 text-sky-200 border-sky-400/40'
                                  }`}
                                >
                                  {isPhysical ? <Truck className="w-3 h-3" /> : <Zap className="w-3 h-3" />}
                                  {isPhysical ? t('publicStore.typePhysical') : t('publicStore.typeDigital')}
                                </span>
                              )}
                            </div>

                            {/* Photo Count + Discount Badges */}
                            <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5">
                              {gallery.length > 1 && (
                                <span className="px-2 py-0.5 rounded-lg bg-black/70 backdrop-blur-sm text-white text-[10px] font-bold inline-flex items-center gap-1">
                                  <Images className="w-3 h-3" />
                                  <span>{gallery.length}</span>
                                </span>
                              )}
                              {discountPct > 0 && (
                                <span className="px-2 py-0.5 rounded-lg bg-[#ee4d2d] text-white text-[10px] font-black shadow">
                                  -{discountPct}%
                                </span>
                              )}
                            </div>

                            <div className="absolute bottom-2 left-2.5 right-2.5 flex items-center justify-between gap-2">
                              <span className="px-2 py-0.5 rounded-md bg-black/65 backdrop-blur-sm text-white text-[10px] font-bold uppercase truncate max-w-[68%]">
                                {categoryDisplay}
                              </span>
                              {isExternal ? (
                                <span className="px-2 py-0.5 rounded-md bg-sky-600/90 text-white text-[10px] font-extrabold shrink-0 truncate max-w-[140px]">
                                  {extDomain ? `↗ ${extDomain}` : extPlatformLabel}
                                </span>
                              ) : p.has_stock ? (
                                <span className="px-2 py-0.5 rounded-md bg-emerald-500/90 text-white text-[10px] font-extrabold shrink-0">
                                  {t('publicStore.inStockBadge')}
                                </span>
                              ) : (
                                <span className="px-2 py-0.5 rounded-md bg-rose-600/90 text-white text-[10px] font-extrabold shrink-0">
                                  {t('publicStore.outOfStockBadge')}
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Card Body */}
                          <div className="p-4 space-y-2.5">
                            <div>
                              <button
                                type="button"
                                onClick={() => openProductModal(p)}
                                className="text-left font-extrabold text-sm text-foreground hover:text-primary line-clamp-2 leading-snug cursor-pointer"
                                title={p.name}
                              >
                                {p.name}
                              </button>
                              {p.is_affiliate && p.show_supplier !== false && p.supplier_name && (
                                <div className="flex items-center gap-1 text-[10px] text-muted-foreground mt-1">
                                  <Store className="w-3 h-3 text-primary shrink-0" />
                                  <span className="truncate">
                                    {t('publicStore.suppliedBy', { supplier: p.supplier_name })}
                                  </span>
                                </div>
                              )}
                            </div>

                            {p.description && (
                              <p className="text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                                {p.description}
                              </p>
                            )}

                            <div className="flex items-center gap-1.5 text-[10px] text-muted-foreground flex-wrap">
                              {pVariants.length > 0 && (
                                <span className="px-2 py-0.5 rounded-md bg-primary/10 text-primary font-bold inline-flex items-center gap-1">
                                  <Layers className="w-2.5 h-2.5" />
                                  <span>{t('publicStore.variantsCountBadge', { count: pVariants.length })}</span>
                                </span>
                              )}
                              <span className="px-2 py-0.5 rounded-md bg-muted font-semibold">
                                {t('publicStore.warrantyBadge', { type: p.warranty_type || '24H' })}
                              </span>
                              {(() => {
                                const affGw = (store as any)?.affiliate_listing_gateways?.[p.id];
                                return (
                                  <PaymentCountryBadge
                                    displayCountry={
                                      affGw
                                        ? affGw.payment_display_country
                                        : p.payment_display_country !== undefined
                                          ? p.payment_display_country
                                          : store?.payment_display_country
                                    }
                                    countries={
                                      affGw
                                        ? affGw.payment_countries
                                        : p.payment_countries !== undefined
                                          ? p.payment_countries
                                          : store?.payment_countries
                                    }
                                    gateways={
                                      affGw
                                        ? affGw.payment_active_gateways
                                        : p.payment_active_gateways !== undefined
                                          ? p.payment_active_gateways
                                          : store?.payment_active_gateways
                                    }
                                    verified={Boolean(
                                      affGw
                                        ? affGw.payment_country_verified
                                        : p.payment_country_verified !== undefined
                                          ? p.payment_country_verified
                                          : store?.payment_country_verified
                                    )}
                                    fulfillmentMode={p.fulfillment_mode}
                                    compact
                                  />
                                );
                              })()}
                              {Number(p.sold_count || 0) > 0 && (
                                <span className="ml-auto font-bold text-foreground">
                                  {t('publicStore.soldCount', { count: Number(p.sold_count) })}
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Card Footer: Price & Actions */}
                        <footer className="px-4 py-3 border-t border-border/60 bg-muted/20 flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="text-base font-black text-primary leading-tight truncate">
                              {formatStorePrice(p.price_core)}
                            </div>
                            {hasDiscount && (
                              <div className="text-[10px] text-muted-foreground line-through">
                                {formatStorePrice(p.original_price_core)}
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {isExternal ? (
                              extPlatformCode === 'OTHER_EXTERNAL' ? (
                                <button
                                  type="button"
                                  disabled={isVacation}
                                  onClick={() =>
                                    setExternalLinkConfirmTarget({
                                      productId: p.id,
                                      title: p.name,
                                      domain: extDomain,
                                      platform: extPlatformCode,
                                    })
                                  }
                                  className="px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold transition shadow-sm disabled:opacity-40 whitespace-nowrap cursor-pointer inline-flex items-center gap-1"
                                >
                                  <span>{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                </button>
                              ) : (
                                <a
                                  href={getExternalOutboundPath(p.id)}
                                  target="_blank"
                                  rel="noopener noreferrer nofollow sponsored"
                                  className="px-3.5 py-2 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold transition shadow-sm whitespace-nowrap inline-flex items-center gap-1"
                                >
                                  <span>{t('externalLink.buyAtPlatform', { platform: extPlatformLabel })}</span>
                                  <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                                </a>
                              )
                            ) : (
                              <>
                                <button
                                  type="button"
                                  disabled={!p.has_stock || isVacation}
                                  onClick={() => handleAddToCart(p)}
                                  className="p-2 rounded-xl bg-background hover:bg-muted border border-border hover:border-primary text-foreground hover:text-primary transition disabled:opacity-40 disabled:pointer-events-none cursor-pointer"
                                  title={t('publicStore.addToCartBtn')}
                                  aria-label={t('publicStore.addToCartBtn')}
                                >
                                  <ShoppingCart className="w-4 h-4" />
                                </button>
                                <button
                                  type="button"
                                  disabled={isVacation}
                                  onClick={() => openProductModal(p)}
                                  className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold hover:opacity-95 transition shadow-sm disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap cursor-pointer"
                                >
                                  {p.has_stock ? t('publicStore.buyNowBtn') : t('publicStore.viewDetailBtn')}
                                </button>
                              </>
                            )}
                          </div>
                        </footer>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {/* B. CUSTOMER REVIEWS TAB */}
          {activeTab === 'reviews' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-extrabold flex items-center gap-2">
                    <Star className="w-5 h-5 text-amber-400 fill-amber-400" />
                    <span>{t('publicStore.reviewsTitle')}</span>
                    {ratingsData.total_ratings > 0 && ratingsData.avg_stars !== null && (
                      <span className="text-xs px-2.5 py-0.5 rounded-full bg-amber-500/10 text-amber-600 dark:text-amber-400 font-bold border border-amber-500/20">
                        {ratingsData.avg_stars} / 5 ({ratingsData.total_ratings})
                      </span>
                    )}
                  </h2>
                  <p className="text-xs text-muted-foreground mt-0.5">{t('publicStore.reviewsSubtitle')}</p>
                </div>
              </div>

              {ratingsData.ratings.length === 0 ? (
                <div className="py-14 text-center bg-muted/20 border border-border rounded-2xl p-6">
                  <Star className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
                  <div className="text-sm font-bold text-foreground">{t('publicStore.noReviewsTitle')}</div>
                  <p className="text-xs text-muted-foreground mt-1 max-w-sm mx-auto">
                    {t('publicStore.noReviewsDesc')}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {ratingsData.ratings.map((r: any) => (
                    <article
                      key={r.id}
                      className="p-4 rounded-2xl bg-background border border-border shadow-xs flex flex-col justify-between space-y-3"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-1">
                            {[1, 2, 3, 4, 5].map((starVal) => (
                              <Star
                                key={starVal}
                                className={`w-3.5 h-3.5 ${
                                  starVal <= r.stars
                                    ? 'text-amber-400 fill-amber-400'
                                    : 'text-muted-foreground/30'
                                }`}
                              />
                            ))}
                            <span className="text-xs font-bold text-amber-500 ml-1">
                              {r.stars}/5
                            </span>
                          </div>
                          <span className="text-[11px] text-muted-foreground font-mono">
                            {r.created_at ? new Date(r.created_at).toLocaleDateString(localeTag) : ''}
                          </span>
                        </div>
                        {r.comment && (
                          <p className="text-xs text-foreground leading-relaxed whitespace-pre-wrap">{r.comment}</p>
                        )}
                      </div>
                      <footer className="text-[11px] text-muted-foreground pt-2 border-t border-border/50 flex items-center justify-between">
                        <span className="font-semibold text-foreground">
                          {t('publicStore.buyerLabel')}: <strong className="font-mono">{r.buyer_name}</strong>
                        </span>
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3 h-3" /> {t('publicStore.verifiedPurchase')}
                        </span>
                      </footer>
                    </article>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* C. ABOUT & POLICIES TAB */}
          {activeTab === 'about' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
              <div className="p-5 rounded-2xl bg-background border border-border space-y-2.5">
                <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                  <Store className="w-4 h-4 text-primary" />
                  <span>{t('publicStore.aboutBioTitle')}</span>
                </h3>
                <p className="text-muted-foreground leading-relaxed whitespace-pre-wrap">
                  {store.description || t('publicStore.defaultBio', { storeName: store.name })}
                </p>
              </div>

              <div className="p-5 rounded-2xl bg-background border border-border space-y-3">
                <h3 className="text-sm font-extrabold text-foreground flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span>{t('publicStore.aboutPolicyTitle')}</span>
                </h3>
                <div className="space-y-2">
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60">
                    <div className="font-bold text-foreground mb-0.5">{t('publicStore.pillarWarrantyTitle')}</div>
                    <div className="text-muted-foreground min-h-[1rem]">{String(store.warranty_policy || '').trim()}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60">
                    <div className="font-bold text-foreground mb-0.5">{t('publicStore.pillarRefundTitle')}</div>
                    <div className="text-muted-foreground min-h-[1rem]">{String(store.refund_policy || '').trim()}</div>
                  </div>
                  <div className="p-3 rounded-xl bg-muted/40 border border-border/60">
                    <div className="font-bold text-foreground mb-0.5">{t('publicStore.pillarEscrowTitle')}</div>
                    <div className="text-muted-foreground min-h-[1rem]">{String(store.payment_guarantee_policy || '').trim()}</div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* D. SUB-SHOP DEAL HUNTER TAB (Lazy-loaded, isolated from catalog search) */}
          {activeTab === 'deal_hunter' && dealHunterEnabled && (
            <Suspense
              fallback={
                <div className="py-10 text-center text-xs text-muted-foreground animate-pulse">
                  {t('dealHunter.loadingConfig')}
                </div>
              }
            >
              <DealHunterWorkspace
                sellerSlug={slug}
                sellerNameOverride={store.name}
                currentUser={currentUser}
                onOpenLogin={onOpenLogin}
                onNavigateHome={onNavigateHome}
                embeddedInShop
              />
            </Suspense>
          )}
        </div>
      </div>

      {/* ====================================================================
          4. STORE QR SHARE MODAL (Top-Layer native <dialog> via AccessibleModalShell)
         ==================================================================== */}
      <AccessibleModalShell
        isOpen={showShareQrModal}
        onClose={() => setShowShareQrModal(false)}
        labelledBy="store-qr-share-modal-title"
        backdropTone="dark"
        containerClassName="items-center justify-center p-4"
        panelClassName="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-2xl w-full max-w-sm p-6 shadow-2xl space-y-4 text-center"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 id="store-qr-share-modal-title" className="text-sm font-extrabold flex items-center gap-2 text-slate-900 dark:text-white">
            <QrCode className="w-4 h-4 text-[#ee4d2d]" aria-hidden="true" />
            <span>{t('publicStore.shareModalTitle')}</span>
          </h2>
          <button
            type="button"
            onClick={() => setShowShareQrModal(false)}
            className="min-w-[36px] min-h-[36px] inline-flex items-center justify-center rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-white dark:hover:bg-slate-800 cursor-pointer transition-colors"
            aria-label={t('common.close')}
          >
            <X className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>

        {shareQrDataUrl && (
          <div className="p-3 bg-white rounded-2xl inline-block border border-slate-200 shadow-inner">
            <img src={shareQrDataUrl} alt={store.name} className="w-48 h-48 mx-auto" />
          </div>
        )}

        <div className="space-y-1">
          <div className="font-extrabold text-sm text-slate-900 dark:text-white">{store.name}</div>
          <div className="text-[11px] font-mono text-slate-600 dark:text-slate-300 break-all bg-slate-100 dark:bg-slate-800 px-2.5 py-1.5 rounded-lg">
            {storePublicUrl}
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopyStoreUrl}
          className="w-full min-h-[44px] py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
        >
          {copiedStoreUrl ? <Check className="w-4 h-4" aria-hidden="true" /> : <Copy className="w-4 h-4" aria-hidden="true" />}
          <span>{copiedStoreUrl ? t('publicStore.copiedLinkBtn') : t('publicStore.copyLinkBtn')}</span>
        </button>
      </AccessibleModalShell>

      {/* ====================================================================
          5. FLAGSHIP 10-PHOTO PRODUCT DETAIL & CHECKOUT <dialog> MODAL
             (Native <dialog>, no redundant role/aria-modal, overscroll-behavior: contain)
         ==================================================================== */}
      <dialog
        ref={productDialogRef}
        aria-labelledby="store-product-dialog-title"
        onCancel={(e) => {
          if (storeTrackingModalOrderId) {
            e.preventDefault();
          }
        }}
        onClose={() => {
          if (storeTrackingModalOrderId) {
            const dlg = productDialogRef.current;
            if (dlg && !dlg.open && typeof dlg.showModal === 'function') {
              try {
                dlg.showModal();
              } catch {}
            }
            return;
          }
          closeProductModal();
        }}
        className="m-auto w-full max-w-4xl rounded-2xl border border-border bg-card text-foreground p-0 shadow-2xl [overscroll-behavior:contain] backdrop:bg-black/70 backdrop:backdrop-blur-xs backdrop:overflow-hidden backdrop:[overscroll-behavior:contain]"
      >
        {selectedProduct && (
          <div className="flex flex-col max-h-[90vh]">
            {/* Sticky Modal Header */}
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between gap-3 bg-card sticky top-0 z-10">
              <div className="min-w-0 flex items-center gap-2">
                <span className="px-2 py-0.5 rounded-md bg-primary/15 text-primary text-[10px] font-extrabold shrink-0">
                  {selectedProduct.shop_category ||
                    selectedProduct.category_name ||
                    selectedProduct.game_name ||
                    store.name}
                </span>
                <h2
                  id="store-product-dialog-title"
                  className="text-sm sm:text-base font-extrabold text-foreground truncate"
                >
                  {selectedProduct.name}
                </h2>
              </div>
              <button
                type="button"
                onClick={closeProductModal}
                aria-label={t('common.close')}
                className="p-1.5 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div className="p-4 sm:p-6 overflow-y-auto">
              {!purchasedOrder ? (
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                  {/* LEFT COLUMN: 10-IMAGE INTERACTIVE GALLERY + CUSTOM SPECS */}
                  <div className="lg:col-span-7 space-y-4">
                    {/* Main Hero Photo (fetchpriority="high", NO loading="lazy") */}
                    <div className="relative aspect-[4/3] rounded-2xl overflow-hidden bg-slate-950 border border-border select-none">
                      <img
                        key={activeGalleryImages[activePhotoIdx]}
                        src={activeGalleryImages[activePhotoIdx]}
                        alt={`${selectedProduct.name} - ${activePhotoIdx + 1}`}
                        fetchPriority="high"
                        onError={(e) => {
                          const el = e.currentTarget;
                          if (!el.dataset.fb) {
                            el.dataset.fb = '1';
                            el.src = PHYSICAL_DEFAULT_IMAGE_URL;
                          }
                        }}
                        className="w-full h-full object-contain bg-slate-950"
                      />

                      {/* Counter Pill */}
                      <span className="absolute top-3 left-3 px-2.5 py-1 rounded-full bg-black/70 text-white text-[11px] font-mono font-bold">
                        {activePhotoIdx + 1} / {activeGalleryImages.length}
                      </span>

                      {/* Lightbox Zoom Toggle */}
                      <button
                        type="button"
                        onClick={() => setLightboxOpen(!lightboxOpen)}
                        aria-label={t('publicStore.zoomPhotoBtn')}
                        className="absolute top-3 right-3 p-2 rounded-xl bg-black/65 hover:bg-black/85 text-white cursor-pointer"
                      >
                        <ZoomIn className="w-4 h-4" />
                      </button>

                      {/* Prev / Next Navigation when multiple photos exist */}
                      {activeGalleryImages.length > 1 && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              setActivePhotoIdx((idx) =>
                                idx > 0 ? idx - 1 : activeGalleryImages.length - 1
                              )
                            }
                            aria-label={t('publicStore.prevPhotoBtn')}
                            className="absolute left-2.5 top-1/2 -translate-y-1/2 p-2 rounded-xl bg-black/65 hover:bg-black/85 text-white cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setActivePhotoIdx((idx) =>
                                idx < activeGalleryImages.length - 1 ? idx + 1 : 0
                              )
                            }
                            aria-label={t('publicStore.nextPhotoBtn')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-2 rounded-xl bg-black/65 hover:bg-black/85 text-white cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>

                    {/* Expanded Lightbox View inside Dialog */}
                    {lightboxOpen && (
                      <div className="p-3 rounded-2xl bg-slate-950 border border-primary/40 space-y-2">
                        <div className="flex items-center justify-between text-xs text-white/80">
                          <span>
                            {t('publicStore.fullSizePreview')} ({activePhotoIdx + 1}/{activeGalleryImages.length})
                          </span>
                          <button
                            type="button"
                            onClick={() => setLightboxOpen(false)}
                            className="px-2.5 py-1 rounded-lg bg-white/15 text-white font-bold cursor-pointer"
                          >
                            {t('common.close')}
                          </button>
                        </div>
                        <img
                          src={activeGalleryImages[activePhotoIdx]}
                          alt={selectedProduct.name}
                          className="w-full max-h-[65vh] object-contain rounded-xl mx-auto"
                        />
                      </div>
                    )}

                    {/* 10-Photo Thumbnail Strip */}
                    {activeGalleryImages.length > 1 && (
                      <div className="grid grid-cols-5 sm:grid-cols-5 gap-2">
                        {activeGalleryImages.map((imgUrl, idx) => (
                          <button
                            key={`${imgUrl}-${idx}`}
                            type="button"
                            onClick={() => setActivePhotoIdx(idx)}
                            aria-label={`${t('publicStore.photoThumbLabel')} ${idx + 1}`}
                            className={`relative aspect-square rounded-xl overflow-hidden border-2 transition cursor-pointer ${
                              activePhotoIdx === idx
                                ? 'border-primary ring-2 ring-primary/25 opacity-100'
                                : 'border-border opacity-70 hover:opacity-100'
                            }`}
                          >
                            <img
                              src={imgUrl}
                              alt=""
                              loading="lazy"
                              onError={(e) => {
                                const el = e.currentTarget;
                                if (!el.dataset.fb) {
                                  el.dataset.fb = '1';
                                  el.src = PHYSICAL_DEFAULT_IMAGE_URL;
                                }
                              }}
                              className="w-full h-full object-cover"
                            />
                            <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/70 text-white text-[9px] font-bold">
                              {idx + 1}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}

                    {/* Custom Specifications Table & Description */}
                    {(activeSpecs.length > 0 ||
                      selectedProduct.sku ||
                      selectedProduct.product_type === 'physical') && (
                      <div className="p-3.5 rounded-2xl bg-muted/30 border border-border space-y-2 text-xs">
                        <div className="font-extrabold text-foreground flex items-center gap-1.5 pb-1.5 border-b border-border/60">
                          <ListChecks className="w-4 h-4 text-primary" />
                          <span>{t('publicStore.specsSectionTitle')}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
                          {selectedProduct.sku && (
                            <div className="flex justify-between gap-2 border-b border-border/40 py-1">
                              <span className="text-muted-foreground">SKU</span>
                              <strong className="font-mono text-foreground">{selectedProduct.sku}</strong>
                            </div>
                          )}
                          {selectedProduct.product_type === 'physical' && selectedProduct.weight_grams > 0 && (
                            <div className="flex justify-between gap-2 border-b border-border/40 py-1">
                              <span className="text-muted-foreground">{t('publicStore.specWeight')}</span>
                              <strong className="text-foreground">{selectedProduct.weight_grams}g</strong>
                            </div>
                          )}
                          {selectedProduct.product_type === 'physical' && selectedProduct.warehouse_address && (
                            <div className="flex justify-between gap-2 border-b border-border/40 py-1 sm:col-span-2">
                              <span className="text-muted-foreground">{t('publicStore.specShipsFrom')}</span>
                              <strong className="text-foreground text-right">{selectedProduct.warehouse_address}</strong>
                            </div>
                          )}
                          {activeSpecs.map((sp, idx) => (
                            <div key={`${sp.label}-${idx}`} className="flex justify-between gap-2 border-b border-border/40 py-1">
                              <span className="text-muted-foreground">{sp.label}</span>
                              <strong className="text-foreground text-right">{sp.value}</strong>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedProduct.description && (
                      <div className="p-3.5 rounded-2xl bg-background border border-border space-y-1.5 text-xs">
                        <div className="font-extrabold text-foreground">{t('publicStore.descriptionTitle')}</div>
                        <p className="text-muted-foreground leading-relaxed whitespace-pre-line">
                          {selectedProduct.description}
                        </p>
                      </div>
                    )}
                  </div>

                  {/* RIGHT COLUMN: VARIANTS, BUYER NOTE, VOUCHER & CHECKOUT */}
                  <div className="lg:col-span-5 space-y-4 text-xs">
                    {/* Price Summary Box */}
                    <div className="p-4 rounded-2xl bg-primary/5 border border-primary/25 space-y-1">
                      <div className="flex items-baseline justify-between gap-2 flex-wrap">
                        <div className="text-2xl font-black text-primary">
                          {formatStorePrice(finalPayableCore)}
                        </div>
                        {appliedVoucherPreview.discount > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 text-[11px] font-extrabold">
                            -{formatStorePrice(appliedVoucherPreview.discount)}
                          </span>
                        )}
                      </div>
                      {(appliedVoucherPreview.discount > 0 ||
                        appliedPlatformPreview.discount > 0 ||
                        Number(selectedProduct.original_price_core || 0) > activeUnitPrice) && (
                        <div className="text-[11px] text-muted-foreground line-through">
                          {formatStorePrice(
                            appliedVoucherPreview.discount > 0 || appliedPlatformPreview.discount > 0
                              ? activeUnitPrice
                              : Number(selectedProduct.original_price_core)
                          )}
                        </div>
                      )}
                      {isSelectedProductPhysical && storePhysicalShippingFee > 0 && (
                        <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1 border-t border-primary/15">
                          <span>{t('publicStore.shippingFeeRowLabel')} ({CARRIERS[storeShipCarrier].shortName}):</span>
                          <span className="font-mono font-bold text-foreground">
                            +{formatStorePrice(storePhysicalShippingFee)}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Variant Picker */}
                    {activeVariants.length > 0 && (
                      <div className="space-y-2">
                        <label className="block font-extrabold text-foreground">
                          {t('publicStore.selectVariantLabel')}:
                        </label>
                        <div className="grid grid-cols-2 gap-2">
                          {activeVariants.map((v) => {
                            const isPicked = activeVariantObj?.id === v.id;
                            const vOut = Number(v.stock_quantity ?? 1) <= 0;
                            return (
                              <button
                                key={v.id}
                                type="button"
                                disabled={vOut}
                                onClick={() => setSelectedVariantId(v.id)}
                                className={`p-2.5 rounded-xl border text-left transition cursor-pointer disabled:opacity-40 ${
                                  isPicked
                                    ? 'border-primary bg-primary/10 text-primary font-extrabold'
                                    : 'border-border bg-background hover:bg-muted text-foreground font-semibold'
                                }`}
                              >
                                <div className="truncate">{v.name}</div>
                                <div className="text-[11px] opacity-85 mt-0.5">
                                  {formatStorePrice(Number(v.price_core || selectedProduct.price_core))}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Buyer Note Input (Custom Order / Shipping / Account Service Info) */}
                    <div>
                      <label className="block font-bold text-foreground mb-1">
                        {selectedProduct.buyer_note_prompt || t('publicStore.buyerNoteLabel')}
                      </label>
                      <input
                        type="text"
                        value={buyerNote}
                        onChange={(e) => setBuyerNote(e.target.value)}
                        placeholder={
                          selectedProduct.buyer_note_prompt || t('publicStore.buyerNotePlaceholder')
                        }
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
                      />
                    </div>

                    {/* Shop Voucher Selector / Input */}
                    <div className="p-3 rounded-2xl bg-muted/35 border border-border space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-foreground inline-flex items-center gap-1.5">
                          <Ticket className="w-3.5 h-3.5 text-primary" />
                          <span>{t('publicStore.applyShopVoucherLabel')}</span>
                        </span>
                      </div>

                      <input
                        type="text"
                        value={voucherInput}
                        onChange={(e) => setVoucherInput(e.target.value.toUpperCase())}
                        placeholder={t('publicStore.voucherCodePlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono text-xs uppercase focus:outline-none focus:border-primary"
                      />

                      {storeVouchers.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {storeVouchers.map((v: any) => (
                            <button
                              key={v.code}
                              type="button"
                              onClick={() => setVoucherInput(v.code)}
                              className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                                voucherInput.trim().toUpperCase() === v.code
                                  ? 'bg-primary text-primary-foreground border-primary'
                                  : 'bg-background border-border text-foreground hover:border-primary/50'
                              }`}
                            >
                              {v.code}
                            </button>
                          ))}
                        </div>
                      )}

                      {appliedVoucherPreview.invalidMin && appliedVoucherPreview.voucher && (
                        <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                          {t('publicStore.voucherMinSpend', {
                            amount: formatStorePrice(Number(appliedVoucherPreview.voucher.min_order_core)),
                          })}
                        </div>
                      )}
                    </div>

                    {/* Platform Voucher Selector (Core Wallet Stacking) */}
                    {platformWalletEnabled && (
                      <div className="p-3 rounded-2xl bg-orange-500/5 border border-orange-500/20 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-foreground inline-flex items-center gap-1.5">
                            <Zap className="w-3.5 h-3.5 text-[#ee4d2d]" />
                            <span>{t('publicStore.applyPlatformVoucherLabel')}</span>
                          </span>
                          {appliedPlatformPreview.discount > 0 && (
                            <span className="text-[11px] font-extrabold text-[#ee4d2d]">
                              -{formatStorePrice(appliedPlatformPreview.discount)}
                            </span>
                          )}
                        </div>

                        <input
                          type="text"
                          value={platformVoucherInput}
                          onChange={(e) => setPlatformVoucherInput(e.target.value.toUpperCase())}
                          placeholder={t('publicStore.platformVoucherPlaceholder')}
                          className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono text-xs uppercase focus:outline-none focus:border-[#ee4d2d]"
                        />

                        {platformVouchersList.length > 0 && (
                          <div className="flex items-center gap-1.5 flex-wrap">
                            {platformVouchersList.slice(0, 6).map((pv) => (
                              <button
                                key={pv.id}
                                type="button"
                                onClick={() =>
                                  setPlatformVoucherInput((prev) => (prev === pv.code ? '' : pv.code))
                                }
                                className={`px-2 py-0.5 rounded-lg border text-[10px] font-mono font-bold cursor-pointer ${
                                  platformVoucherInput.trim().toUpperCase() === pv.code
                                    ? 'bg-[#ee4d2d] text-white border-[#ee4d2d]'
                                    : 'bg-background border-border text-foreground hover:border-[#ee4d2d]/50'
                                }`}
                              >
                                {pv.code}
                              </button>
                            ))}
                          </div>
                        )}

                        {appliedPlatformPreview.invalidMin && appliedPlatformPreview.voucher && (
                          <div className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                            {t('publicStore.voucherMinSpend', {
                              amount: formatStorePrice(Number(appliedPlatformPreview.voucher.minOrderValue)),
                            })}
                          </div>
                        )}

                        <p className="text-[10px] text-muted-foreground leading-relaxed">
                          {t('publicStore.platformVoucherCoreOnlyNote')}
                        </p>
                      </div>
                    )}

                    {/* Recipient Shipping Form for Physical Storefront Products */}
                    {isSelectedProductPhysical && (
                      <div className="p-3 rounded-xl bg-background border border-border space-y-2 text-xs">
                        <div className="font-bold text-[#ee4d2d] uppercase tracking-wider text-[11px] flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5" />
                          <span>{t('shopeePhysical.addressHeader')}</span>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <input
                            type="text"
                            value={storeShipName}
                            onChange={(e) => setStoreShipName(e.target.value)}
                            placeholder={t('checkout.fullNamePlaceholder')}
                            aria-label={t('checkout.fullName')}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-muted/30 text-xs text-foreground focus:outline-none focus:border-[#ee4d2d]"
                          />
                          <input
                            type="tel"
                            value={storeShipPhone}
                            onChange={(e) => setStoreShipPhone(e.target.value)}
                            placeholder={t('checkout.phonePlaceholder')}
                            aria-label={t('checkout.phone')}
                            className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-muted/30 text-xs text-foreground focus:outline-none focus:border-[#ee4d2d]"
                          />
                        </div>
                        <textarea
                          rows={2}
                          value={storeShipAddress}
                          onChange={(e) => setStoreShipAddress(e.target.value)}
                          placeholder={t('checkout.addressPlaceholder')}
                          aria-label={t('checkout.address')}
                          className="w-full px-2.5 py-1.5 rounded-lg border border-border bg-muted/30 text-xs text-foreground focus:outline-none focus:border-[#ee4d2d]"
                        />
                        <div className="grid grid-cols-3 gap-1.5">
                          {(['GHTK', 'GHN', 'VTP'] as CarrierCode[]).map((code) => {
                            const fee = shippingService.calculateFee(code, storeShipAddress);
                            return (
                              <button
                                key={code}
                                type="button"
                                onClick={() => setStoreShipCarrier(code)}
                                className={`px-2 py-1 rounded-lg border text-center cursor-pointer ${
                                  storeShipCarrier === code
                                    ? 'bg-[#ee4d2d]/10 border-[#ee4d2d] text-[#ee4d2d]'
                                    : 'bg-muted/20 border-border text-foreground'
                                }`}
                              >
                                <div className="text-[10px] font-bold">{CARRIERS[code].shortName}</div>
                                <div className="text-[10px] font-mono">{formatStorePrice(fee)}</div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Wallet & Fulfillment Summary */}
                    <div className="p-3 rounded-xl bg-background border border-border space-y-1.5">
                      {platformWalletEnabled && (
                        <div className="flex justify-between">
                          <span className="text-muted-foreground">{t('publicStore.checkoutWalletBalance')}:</span>
                          <strong className="text-amber-500">
                            {currentUser
                              ? formatCore(
                                  Number(
                                    currentUser.wallet_balance ??
                                      (currentUser as any).balance ??
                                      (currentUser as any).core_balance
                                  ) || 0,
                                  language
                                )
                              : t('publicStore.notLoggedIn')}
                          </strong>
                        </div>
                      )}
                      <div className={`flex justify-between ${platformWalletEnabled ? 'pt-1 border-t border-border/60' : ''}`}>
                        <span className="text-muted-foreground">{t('publicStore.checkoutDeliveryLabel')}:</span>
                        <strong className="text-emerald-500">
                          {isExternalLinkProduct(selectedProduct)
                            ? (getExternalPlatformMeta(selectedProduct.external_platform)?.label || t('externalLink.otherExternalLabel'))
                            : selectedProduct.product_type === 'physical'
                              ? t('publicStore.typePhysical')
                              : selectedProduct.delivery_type === 'AUTO'
                                ? t('publicStore.checkoutDeliveryInstant')
                                : t('publicStore.deliveryManual')}
                        </strong>
                      </div>
                    </div>

                    {store.risk_summary && store.risk_summary.risk_tier !== 'SAFE' && (
                      <ShopRiskBanner
                        risk={store.risk_summary}
                        shopName={store.name}
                        checked={riskAckChecked}
                        onToggleChecked={setRiskAckChecked}
                      />
                    )}

                    {purchaseError && (
                      <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/20 text-destructive text-xs flex items-center gap-2">
                        <AlertCircle className="w-4 h-4 shrink-0" />
                        <span>{purchaseError}</span>
                      </div>
                    )}

                    {/* Action Buttons */}
                    <div className="space-y-2 pt-1">
                      {isExternalLinkProduct(selectedProduct) ? (
                        (() => {
                          const extCode = String(selectedProduct.external_platform || 'OTHER_EXTERNAL').toUpperCase();
                          const extDom = String(selectedProduct.external_domain || '').trim();
                          const extLbl = getExternalPlatformMeta(extCode)?.label || t('externalLink.otherExternalLabel');
                          return extCode === 'OTHER_EXTERNAL' ? (
                            <button
                              type="button"
                              disabled={isVacation || isStoreRiskBlocked}
                              onClick={() =>
                                setExternalLinkConfirmTarget({
                                  productId: selectedProduct.id,
                                  title: selectedProduct.name,
                                  domain: extDom,
                                  platform: extCode,
                                })
                              }
                              className="w-full py-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                            >
                              <span>{t('externalLink.buyAtPlatform', { platform: extLbl })}</span>
                              <ExternalLink className="w-4 h-4" />
                            </button>
                          ) : (
                            <a
                              href={getExternalOutboundPath(selectedProduct.id)}
                              target="_blank"
                              rel="noopener noreferrer nofollow sponsored"
                              className="w-full py-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-extrabold inline-flex items-center justify-center gap-1.5"
                            >
                              <span>{t('externalLink.buyAtPlatform', { platform: extLbl })}</span>
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          );
                        })()
                      ) : (
                        <button
                          type="button"
                          disabled={!selectedProduct.has_stock || isVacation || isStoreRiskBlocked}
                          onClick={() => handleAddToCart(selectedProduct, activeVariantObj)}
                          className="w-full py-2.5 rounded-xl border border-primary/40 bg-primary/10 hover:bg-primary/15 text-primary font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-40 cursor-pointer"
                        >
                          <ShoppingCart className="w-4 h-4" />
                          <span>{t('publicStore.addToCartBtn')}</span>
                        </button>
                      )}

                      {onFindSimilar && (
                        <button
                          type="button"
                          data-testid="public-store-find-similar-btn"
                          onClick={() => {
                            const adaptedProduct = {
                              id: String(selectedProduct.id || ''),
                              title: String(selectedProduct.name || ''),
                              name: String(selectedProduct.name || ''),
                              game_slug: String(selectedProduct.game_slug || ''),
                              game_name: String(
                                selectedProduct.game_name ||
                                  selectedProduct.shop_category ||
                                  selectedProduct.category_name ||
                                  store?.name ||
                                  ''
                              ),
                              category_name: selectedProduct.category_name || selectedProduct.shop_category || undefined,
                              category: selectedProduct.shop_category || selectedProduct.category_name || undefined,
                              industry_id: selectedProduct.industry_id || undefined,
                              product_type: selectedProduct.product_type === 'physical' ? 'physical' : 'digital',
                              current_price: Number(activeUnitPrice || selectedProduct.price_core || 0),
                              original_price: Number(
                                selectedProduct.original_price_core || activeUnitPrice || selectedProduct.price_core || 0
                              ),
                              price_core: Number(activeUnitPrice || selectedProduct.price_core || 0),
                              stock_quantity: Number(selectedProduct.stock_quantity ?? (selectedProduct.has_stock ? 1 : 0)),
                              cover_image_url: resolveProductCoverImage(selectedProduct),
                              cover_url: resolveProductCoverImage(selectedProduct),
                              seller_id: store?.id || selectedProduct.seller_id,
                              seller_name: store?.name,
                              seller_slug: store?.slug || slug,
                              description: selectedProduct.description || '',
                            } as unknown as StoreProduct;
                            closeProductModal();
                            onFindSimilar(adaptedProduct);
                          }}
                          className="w-full py-2 rounded-xl border border-border bg-muted/40 hover:bg-muted text-foreground font-bold text-xs inline-flex items-center justify-center gap-1.5 transition cursor-pointer"
                        >
                          <Search className="w-3.5 h-3.5 text-primary" aria-hidden="true" />
                          <span>{t('mall.products.findSimilar')}</span>
                        </button>
                      )}

                      {isExternalLinkProduct(selectedProduct) ? null : !currentUser ? (
                        <button
                          type="button"
                          onClick={() => {
                            closeProductModal();
                            onOpenLogin();
                          }}
                          className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-extrabold cursor-pointer"
                        >
                          {t('publicStore.loginToBuyBtn')}
                        </button>
                      ) : directUniversalQrSession ? (
                        <UniversalQrPaymentBox
                          session={directUniversalQrSession}
                          getHeaders={getHeaders}
                          onPaid={async () => {
                            try {
                              const r = await fetch(
                                `/api/seller-orders/multi/${encodeURIComponent(directUniversalQrSession.parent_order_id)}`,
                                { headers: getHeaders() }
                              );
                              const d = await r.json().catch(() => ({}));
                              const firstChild = (d?.child_orders || [])[0];
                              setPurchasedOrder(firstChild || { delivered_code: '' });
                            } catch {
                              setPurchasedOrder({ delivered_code: '' });
                            } finally {
                              setDirectUniversalQrSession(null);
                            }
                          }}
                        />
                      ) : directGatewaySession ? (
                        <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 space-y-2.5 text-center">
                          <div className="text-xs font-extrabold text-amber-800 dark:text-amber-300 flex items-center justify-center gap-1.5">
                            {directGatewaySession.gateway === 'CRYPTO' ? (
                              <Coins className="w-4 h-4" />
                            ) : (
                              <Globe className="w-4 h-4" />
                            )}
                            <span>
                              {directGatewaySession.gateway === 'CRYPTO'
                                ? t('sellerCrypto.readyTitle')
                                : t('sellerAlipay.readyTitle')}
                            </span>
                          </div>
                          {(directGatewaySession.qrCodeUrl || directGatewaySession.localQrDataUrl) && (
                            <div className="inline-block p-2 rounded-lg bg-white border border-slate-200">
                              <img
                                src={directGatewaySession.qrCodeUrl || directGatewaySession.localQrDataUrl || ''}
                                alt={directGatewaySession.provider}
                                className="w-36 h-36 object-contain"
                              />
                            </div>
                          )}
                          {directGatewaySession.payAmountCrypto && (
                            <div className="text-xs font-mono font-bold text-amber-700 dark:text-amber-300">
                              {directGatewaySession.payAmountCrypto} {directGatewaySession.payCurrency}
                            </div>
                          )}
                          {directGatewaySession.payAddress && (
                            <div className="p-2 rounded-lg bg-background border border-border text-[11px] font-mono break-all select-all">
                              {directGatewaySession.payAddress}
                            </div>
                          )}
                          {directGatewaySession.payUrl && (
                            <a
                              href={directGatewaySession.payUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`w-full py-2.5 rounded-xl text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 ${
                                directGatewaySession.gateway === 'CRYPTO'
                                  ? 'bg-amber-600 hover:bg-amber-700'
                                  : 'bg-sky-600 hover:bg-sky-700'
                              }`}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>
                                {directGatewaySession.gateway === 'CRYPTO'
                                  ? t('sellerCrypto.openPayBtn')
                                  : t('sellerAlipay.openPayBtn')}
                              </span>
                            </a>
                          )}
                          {directGatewaySession.provider === 'X402_DIRECT' && directGatewaySession.parentId && (
                            <X402TxVerifyBox
                              parentOrderId={directGatewaySession.parentId}
                              sellerId={store?.id}
                              payCurrency={directGatewaySession.payCurrency}
                              getHeaders={getHeaders}
                              onVerified={async () => {
                                try {
                                  const r = await fetch(
                                    `/api/seller-orders/multi/${encodeURIComponent(directGatewaySession.parentId)}`,
                                    { headers: getHeaders() }
                                  );
                                  const d = await r.json().catch(() => ({}));
                                  const firstChild = (d?.child_orders || [])[0];
                                  setPurchasedOrder(firstChild || { delivered_code: '' });
                                } catch {
                                  setPurchasedOrder({ delivered_code: '' });
                                } finally {
                                  setDirectGatewaySession(null);
                                }
                              }}
                            />
                          )}
                          <div className="text-[11px] text-amber-700 dark:text-amber-300 font-semibold flex items-center justify-center gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              {directGatewaySession.gateway === 'CRYPTO'
                                ? t('sellerCrypto.waitIpnHint')
                                : t('sellerAlipay.waitIpnHint')}
                            </span>
                          </div>
                          <button
                            type="button"
                            onClick={() => setDirectGatewaySession(null)}
                            className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold cursor-pointer"
                          >
                            {t('passkeyUi.cancelBtn')}
                          </button>
                        </div>
                      ) : directMomoSession ? (
                        <div className="p-3.5 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-500/30 space-y-2.5 text-center">
                          <div className="text-xs font-extrabold text-fuchsia-800 dark:text-fuchsia-300 flex items-center justify-center gap-1.5">
                            <Smartphone className="w-4 h-4" />
                            <span>{t('sellerMomo.momoReadyTitle')}</span>
                          </div>
                          <div className="text-xs bg-background p-2.5 rounded-lg border border-border flex justify-between">
                            <span className="text-muted-foreground font-mono">{directMomoSession.orderRef}</span>
                            <strong className="font-mono text-fuchsia-600 dark:text-fuchsia-400">
                              {formatCurrency(directMomoSession.amount)}
                            </strong>
                          </div>
                          <a
                            href={directMomoSession.payUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="w-full py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5"
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>{t('sellerMomo.momoOpenPayBtn')}</span>
                          </a>
                          <div className="text-[11px] text-fuchsia-700 dark:text-fuchsia-300 font-semibold flex items-center justify-center gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>{t('sellerMomo.momoWaitIpnHint')}</span>
                          </div>
                          <div className="flex flex-wrap items-center justify-center gap-2 pt-1 border-t border-fuchsia-200/70 dark:border-fuchsia-500/20">
                            {platformWalletEnabled && (
                              <button
                                type="button"
                                onClick={() => setDirectMomoSession(null)}
                                className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold cursor-pointer"
                              >
                                {t('sellerMomo.fallbackCoreBtn')}
                              </button>
                            )}
                            {store?.sepay_qr_available && (
                              <button
                                type="button"
                                onClick={() => {
                                  setDirectMomoSession(null);
                                  handleCreateDirectQr();
                                }}
                                className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                              >
                                {t('sellerMomo.fallbackSepayBtn')}
                              </button>
                            )}
                          </div>
                        </div>
                      ) : directQrOrder ? (
                        <div className="p-3.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/30 space-y-2.5 text-center">
                          {directQrImg && (
                            <img
                              src={directQrImg}
                              alt="VietQR"
                              className="w-44 h-44 mx-auto rounded-xl bg-white p-1.5 border border-border"
                            />
                          )}
                          <div className="text-xs text-left space-y-1 bg-background p-2.5 rounded-lg border border-border">
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">{t('checkoutModal.bankLabel')}</span>
                              <strong>{directQrOrder.bankName}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">{t('checkoutModal.accountNumberLabel')}</span>
                              <strong className="font-mono">{directQrOrder.accountNumber}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">{t('checkoutModal.accountHolderLabel')}</span>
                              <strong>{directQrOrder.bankAccount}</strong>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-muted-foreground">{t('checkoutModal.transferMemoLabel')}</span>
                              <strong className="font-mono text-primary select-all">{directQrOrder.content}</strong>
                            </div>
                          </div>
                          <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-semibold flex items-center justify-center gap-1.5">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              {isSelectedProductPhysical
                                ? t('checkoutModal.qrWaitingPhysical')
                                : t('checkoutModal.qrWaitingDigital')}
                            </span>
                          </div>
                        </div>
                      ) : (
                        <>
                          {platformWalletEnabled && (
                            <button
                              type="button"
                              disabled={purchasing || !selectedProduct.has_stock || isVacation || isStoreRiskGateClosed}
                              onClick={handlePurchase}
                              className="w-full py-3 rounded-xl bg-primary text-primary-foreground font-extrabold shadow-md shadow-primary/20 disabled:opacity-50 cursor-pointer"
                            >
                              {purchasing
                                ? t('publicStore.purchasingBtn')
                                : t('publicStore.confirmPayBtn', {
                                    amount: formatCore(finalPayableCore, language),
                                  })}
                            </button>
                          )}
                          {!platformWalletEnabled && !storeHasAnyDirectGateway && (
                            <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 space-y-2 text-xs">
                              <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-1.5">
                                <AlertCircle className="w-4 h-4 shrink-0" />
                                <span>{t('pw.noGatewayTitle')}</span>
                              </div>
                              <p className="text-[11px] text-slate-700 dark:text-slate-300">{t('pw.noGatewayDesc')}</p>
                              {store?.id && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    closeProductModal();
                                    dispatchOpenChatIntent({
                                      sellerId: String(store.id),
                                      sellerSlug: String(store.slug || slug || ''),
                                      productId: String(selectedProduct.id || ''),
                                      openFullPage: true,
                                    });
                                  }}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[11px] cursor-pointer"
                                >
                                  <MessageSquare className="w-3.5 h-3.5" />
                                  <span>{t('pw.chatShopBtn')}</span>
                                </button>
                              )}
                            </div>
                          )}
                          {store?.sepay_qr_available && selectedProduct.has_stock && (
                            <button
                              type="button"
                              disabled={creatingQr || isStoreRiskGateClosed}
                              onClick={handleCreateDirectQr}
                              className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              <QrCode className="w-4 h-4" />
                              <span>
                                {creatingQr ? t('checkoutModal.qrCreatingTitle') : t('sellerSepay.payWithShopQrBtn')}
                              </span>
                            </button>
                          )}
                          {storeHasUniversalQr && selectedProduct.has_stock && (
                            <button
                              type="button"
                              disabled={creatingUniversalQr || isStoreRiskGateClosed}
                              onClick={handleCreateDirectUniversalQr}
                              className="w-full py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              <QrCode className="w-4 h-4" />
                              <span>
                                {creatingUniversalQr ? t('universalQrCheckout.creatingBtn') : t('universalQrCheckout.payBtn')}
                              </span>
                            </button>
                          )}
                          {(store?.momo_available || store?.available_gateways?.momo) && selectedProduct.has_stock && (
                            finalPayableCore < 1000 ? (
                              <div className="space-y-1">
                                <button
                                  type="button"
                                  disabled
                                  className="w-full py-2.5 rounded-xl bg-slate-200 dark:bg-muted text-slate-500 dark:text-muted-foreground font-bold flex items-center justify-center gap-1.5 opacity-75 cursor-not-allowed"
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
                                disabled={creatingMomo || isStoreRiskGateClosed}
                                onClick={handleCreateDirectMomo}
                                className="w-full py-2.5 rounded-xl bg-fuchsia-600 hover:bg-fuchsia-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                              >
                                <Smartphone className="w-4 h-4" />
                                <span>
                                  {creatingMomo ? t('sellerMomo.momoCreatingBtn') : t('sellerMomo.payWithShopMomoBtn')}
                                </span>
                              </button>
                            )
                          )}
                          {storeHasCrypto && selectedProduct.has_stock && (
                            <button
                              type="button"
                              disabled={creatingDirectGateway === 'CRYPTO' || isStoreRiskGateClosed}
                              onClick={() => void handleCreateDirectGateway('CRYPTO')}
                              className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              <Coins className="w-4 h-4" />
                              <span>{t('sellerCrypto.payBtn')}</span>
                            </button>
                          )}
                          {storeHasAlipay && selectedProduct.has_stock && (
                            <button
                              type="button"
                              disabled={creatingDirectGateway === 'ALIPAY' || isStoreRiskGateClosed}
                              onClick={() => void handleCreateDirectGateway('ALIPAY')}
                              className="w-full py-2.5 rounded-xl bg-sky-600 hover:bg-sky-700 text-white font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                            >
                              <Globe className="w-4 h-4" />
                              <span>{t('sellerAlipay.payBtn')}</span>
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="max-w-md mx-auto space-y-4 text-center py-4">
                  <div className="w-14 h-14 rounded-2xl bg-emerald-500/10 text-emerald-500 border border-emerald-500/20 flex items-center justify-center mx-auto">
                    <CheckCircle2 className="w-8 h-8" />
                  </div>
                  <div>
                    <h4 className="text-base font-bold text-foreground">{t('publicStore.purchaseSuccessTitle')}</h4>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {isSelectedProductPhysical || purchasedOrder?.product_type === 'physical'
                        ? t('publicStore.purchaseSuccessPhysicalDesc')
                        : t('publicStore.purchaseSuccessDesc')}
                    </p>
                  </div>

                  {(isSelectedProductPhysical || purchasedOrder?.product_type === 'physical') ? (
                    (() => {
                      const physOrderId = String(
                        storePurchasedWaybill?.orderId ||
                          purchasedOrder?.id ||
                          purchasedOrder?.child_order_id ||
                          ''
                      ).trim();
                      const liveTracking =
                        storePurchasedWaybill?.trackingCode || purchasedOrder?.tracking_code || '';
                      return (
                        <div className="p-4 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/20 space-y-2.5">
                          <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                            <Truck className="w-4 h-4 shrink-0" />
                            <span>{liveTracking || t('shopeePhysical.awaitingWaybillBadge')}</span>
                          </div>
                          {physOrderId && (
                            <button
                              type="button"
                              data-testid={`store-track-shipment-${physOrderId}`}
                              onClick={() => {
                                setStoreTrackingModalOrderId(physOrderId);
                                setStoreTrackingModalInitialOrder(storePurchasedWaybill?.record || null);
                              }}
                              className="px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-[#ee4d2d] text-slate-900 dark:text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <MapPin className="w-3.5 h-3.5 text-[#ee4d2d]" />
                              <span>{t('publicStore.trackShipmentBtn')}</span>
                            </button>
                          )}
                        </div>
                      );
                    })()
                  ) : (
                    purchasedOrder.delivered_code && (
                      <div className="p-4 rounded-xl bg-muted/80 border border-border">
                        <div className="text-[10px] text-muted-foreground font-semibold mb-1 uppercase tracking-wider">
                          {t('publicStore.deliveredCodeLabel')}
                        </div>
                        <div className="font-mono text-base font-black text-primary select-all break-all py-1">
                          {purchasedOrder.delivered_code}
                        </div>
                        <button
                          type="button"
                          onClick={copyDeliveredCode}
                          className="mt-2 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-xs font-bold inline-flex items-center gap-1.5 shadow-sm cursor-pointer"
                        >
                          <Copy className="w-3.5 h-3.5" />
                          <span>{copiedCode ? t('publicStore.copiedCodeBtn') : t('publicStore.copyCodeBtn')}</span>
                        </button>
                      </div>
                    )
                  )}

                  <div className="flex gap-2 pt-2">
                    <button
                      type="button"
                      onClick={closeProductModal}
                      className="flex-1 py-2.5 rounded-xl border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
                    >
                      {t('publicStore.continueShoppingBtn')}
                    </button>
                    {onOpenProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          closeProductModal();
                          onOpenProfile();
                        }}
                        className="flex-1 py-2.5 rounded-xl bg-muted hover:bg-muted/80 text-xs font-bold cursor-pointer"
                      >
                        {t('publicStore.openVaultBtn')}
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </dialog>

      <ShippingTrackingModal
        isOpen={Boolean(storeTrackingModalOrderId)}
        onClose={() => {
          setStoreTrackingModalOrderId('');
          setStoreTrackingModalInitialOrder(null);
        }}
        orderId={storeTrackingModalOrderId || undefined}
        initialShippingOrder={storeTrackingModalInitialOrder}
      />

      {/* Floating Cart Toast Notification */}
      {cartToast && (
        <div role="status" aria-live="polite" className="fixed bottom-20 sm:bottom-6 right-4 sm:right-6 z-[120] animate-in fade-in slide-in-from-bottom-4 duration-200">
          <div className="p-3.5 rounded-2xl bg-card border border-border shadow-xl flex items-center gap-3 max-w-sm">
            <div
              className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                cartToast.success ? 'bg-emerald-500/20 text-emerald-500' : 'bg-destructive/20 text-destructive'
              }`}
            >
              {cartToast.success ? <CheckCircle2 className="w-5 h-5" /> : <AlertCircle className="w-5 h-5" />}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-xs font-semibold text-foreground truncate">{cartToast.message}</div>
            </div>
            {onOpenCart && cartToast.success && (
              <button
                type="button"
                onClick={onOpenCart}
                className="px-2.5 py-1 rounded-lg bg-primary text-primary-foreground text-[11px] font-bold shrink-0 hover:opacity-90 shadow-sm cursor-pointer"
              >
                {t('publicStore.openCartBtn')}
              </button>
            )}
          </div>
        </div>
      )}
      <ExternalLinkConfirmDialog
        target={externalLinkConfirmTarget}
        onClose={() => setExternalLinkConfirmTarget(null)}
      />
    </div>
  );
};
