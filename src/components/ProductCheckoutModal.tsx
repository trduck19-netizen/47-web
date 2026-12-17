import React, { useState, useEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  CreditCard,
  Wallet,
  CheckCircle2,
  Copy,
  Check,
  ShieldCheck,
  Sparkles,
  AlertCircle,
  LogIn,
  Lock,
  PlusCircle,
  Minus,
  Plus,
  Zap,
  TrendingUp,
  BookOpen,
  ExternalLink,
  QrCode,
  Clock,
  RefreshCw,
  Truck,
  MapPin,
  Phone,
  User,
  FileText,
  Package,
  Ticket,
  ChevronRight,
  Smartphone,
  MessageCircle,
  Coins,
  Globe,
} from 'lucide-react';
import { useBrand } from '../context/BrandContext';
import { mapPlatformWalletErrorCode } from '../utils/brandRuntime';
import { normalizeAsciiLower } from '../utils/asciiNormalize';
import { dispatchOpenChatIntent } from '../hooks/useAdaptiveMessaging';
import { addressService, type UserAddress } from '../services/addressService';
import confetti from 'canvas-confetti';
import QRCode from 'qrcode';
import { UniversalQrPaymentBox, type UniversalQrSessionData } from './checkout/UniversalQrPaymentBox';
import { X402TxVerifyBox } from './checkout/X402TxVerifyBox';
import { CountryFlagSvg } from './common/CountryFlagSvg';
import {
  pickPreferredCheckoutMethod,
  resolveActiveBuyerPaymentCountry,
  tWithFallback,
} from '../utils/paymentCountryClient';
import { CyberLoader } from './CyberLoader';
import type { StoreProduct, OrderRecord, UserProfile } from '../types/game';
import { dataService } from '../services/dataService';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage } from '../utils/safeImageUrl';
import { offerService } from '../services/offerService';
import { generateVietQrEmvCo } from '../utils/vietQrUtils';
import { AccessibleModalShell } from './ui/AccessibleModalShell';
import { getActiveSponsoredAttributions } from '../services/sponsoredService';
import { marketingService } from '../services/marketingService';
import { useLanguage } from '../context/LanguageContext';
import { formatCore } from '../utils/textUtils';
import { getLocalizedSellerIndustryLabel, resolveSellerIndustryOption } from '../config/sellerIndustries';
import { getStorefrontLocaleTag } from '../i18n/storefrontMultilangText';
import { GuideLinksBanner } from './GuideLinksBanner';
import {
  shippingService,
  CarrierCode,
  CARRIERS,
  ShippingOrderRecord,
} from '../services/shippingService';
import {
  voucherService,
  VoucherItem,
  VoucherStackingResult,
} from '../services/voucherService';
import { ShippingTrackingModal } from './shipping/ShippingTrackingModal';
import { ShopeeCouponModal } from './voucher/ShopeeCouponModal';
import { ShopRiskBanner, ShopRiskRetry } from './ShopRiskBanner';
import { useShopRiskCheck } from '../hooks/useShopRiskCheck';

interface ProductCheckoutModalProps {
  product: StoreProduct | any | null;
  selectedPackage?: any | null;
  initialQuantity?: number;
  onClose: () => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
  currentUser?: UserProfile | null;
  onUpdateUser?: (user: UserProfile) => void;
  onOpenAuth?: () => void;
  onOpenWallet?: () => void;
}

const generateSecureIdempotencyKey = (): string => {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
    const b = new Uint8Array(8);
    crypto.getRandomValues(b);
    return 'key_' + Date.now() + '_' + Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  }
  throw new Error('WebCrypto API is required for idempotency key. Failing closed.');
};

export const ProductCheckoutModal: React.FC<ProductCheckoutModalProps> = ({
  product,
  selectedPackage,
  initialQuantity = 1,
  onClose,
  onShowToast,
  currentUser,
  onUpdateUser,
  onOpenAuth,
  onOpenWallet,
}) => {
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();

  const liveProduct = product ? (dataService.getStoreProducts().find((p) => p.id === product.id) || product) : null;
  const [quantity, setQuantity] = useState<number>(initialQuantity || 1);
  const [isProcessing, setIsProcessing] = useState(false);
  const [completedOrder, setCompletedOrder] = useState<OrderRecord | null>(null);
  const [copiedCodeIdx, setCopiedCodeIdx] = useState<number | null>(null);
  const [copiedAll, setCopiedAll] = useState<boolean>(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>('');
  const [checkoutOffer, setCheckoutOffer] = useState<{
    eligible: boolean;
    offer_price: number;
    discount_amount: number;
    escalating?: any;
  } | null>(() => {
    const targetId = selectedPackage?.id || liveProduct?.id;
    if (targetId && liveProduct?.game_slug) {
      const cached = offerService.getCached(liveProduct.game_slug);
      const targetOffer = cached?.offers?.[targetId];
      if (targetOffer) {
        return {
          eligible: Boolean(targetOffer.eligible),
          offer_price: Number(targetOffer.offer_price) || 0,
          discount_amount: Number(targetOffer.discount_amount) || 0,
          escalating: targetOffer.escalating || null,
        };
      }
    }
    if (selectedPackage?.isFirstPurchaseOffer) {
      return {
        eligible: true,
        offer_price: Number(selectedPackage.price) || 0,
        discount_amount: Number(selectedPackage.discountAmount) || 0,
      };
    }
    return null;
  });

  const [sepayConfig] = useState(() => dataService.getSePayConfig());
  const minQrAmount = Number(sepayConfig?.minQrAmount || 2000);
  const [paymentMethod, setPaymentMethod] = useState<'wallet' | 'vietqr' | 'momo' | 'crypto' | 'alipay' | 'universal_qr'>(() =>
    platformWalletEnabled ? 'wallet' : 'vietqr'
  );
  const userManuallyPickedMethodRef = React.useRef<boolean>(false);
  const [autoPreselectedCountry, setAutoPreselectedCountry] = useState<string | null>(null);
  const [storeUniversalQrGateways, setStoreUniversalQrGateways] = useState<any[]>([]);
  const [selectedUniversalQrGatewayId, setSelectedUniversalQrGatewayId] = useState<string>('');
  const [universalQrSession, setUniversalQrSession] = useState<UniversalQrSessionData | null>(null);
  const [creatingUniversalQr, setCreatingUniversalQr] = useState<boolean>(false);
  const [momoFallbackEnabled, setMomoFallbackEnabled] = useState<boolean>(false);
  const [cryptoFallbackEnabled, setCryptoFallbackEnabled] = useState<boolean>(false);
  const [alipayFallbackEnabled, setAlipayFallbackEnabled] = useState<boolean>(false);
  const [storeFxRates, setStoreFxRates] = useState<{ vnd_per_usd: number; vnd_per_cny: number; fx_spread_pct: number }>({
    vnd_per_usd: 25500,
    vnd_per_cny: 3550,
    fx_spread_pct: 0.5,
  });
  const [storeCryptoMinUsd, setStoreCryptoMinUsd] = useState<number>(2);
  const [storeCryptoMinVnd, setStoreCryptoMinVnd] = useState<number>(0);
  const [storeAlipayMinVnd, setStoreAlipayMinVnd] = useState<number>(0);
  const [storeAlipayCurrency, setStoreAlipayCurrency] = useState<'CNY' | 'USD'>('CNY');
  const [storeCryptoCurrencies, setStoreCryptoCurrencies] = useState<string[]>([
    'USDTTRC20',
    'USDTBEP20',
    'USDTSOL',
    'USDC',
    'BTC',
  ]);
  const [selectedCryptoCurrency, setSelectedCryptoCurrency] = useState<string>('USDTTRC20');
  const [creatingMomo, setCreatingMomo] = useState<boolean>(false);
  const [momoSession, setMomoSession] = useState<{
    parentId: string;
    orderRef: string;
    amount: number;
    payUrl: string;
    qrCodeUrl?: string | null;
    fallbackMethods?: string[];
    sellerId?: string;
    payeeSellerId?: string;
    payeeSellerName?: string;
    displaySellerName?: string;
    affiliateSettlementMode?: string;
  } | null>(null);
  const [momoErrorMsg, setMomoErrorMsg] = useState<string>('');
  const [creatingDirectGateway, setCreatingDirectGateway] = useState<'CRYPTO' | 'ALIPAY' | null>(null);
  const [directGatewaySession, setDirectGatewaySession] = useState<{
    gateway: 'CRYPTO' | 'ALIPAY';
    parentId: string;
    provider: string;
    payUrl?: string | null;
    qrCodeUrl?: string | null;
    localQrDataUrl?: string | null;
    deeplink?: string | null;
    payAddress?: string | null;
    payAmountCrypto?: string | number | null;
    payCurrency?: string | null;
    amountVnd: number;
    amountForeign?: string | number | null;
    amountMinor?: number | null;
    currencyForeign?: string | null;
    fxRate?: number | null;
    expiresAtMs: number;
    fallbackMethods: string[];
    sellerId?: string;
    payeeSellerId?: string;
    payeeSellerName?: string;
    displaySellerName?: string;
    affiliateSettlementMode?: string;
  } | null>(null);
  const [directGatewayErrorMsg, setDirectGatewayErrorMsg] = useState<string>('');

  // --- MULTI-CATEGORY FIELDS: PHYSICAL GOODS & NATIONWIDE SHIPPING ---
  const isPhysical = Boolean(product?.product_type === 'physical' || liveProduct?.product_type === 'physical');
  const shippingFee = isPhysical ? Number(product?.shipping_fee ?? liveProduct?.shipping_fee ?? 0) : 0;
  const formatOrderMoney = (amount: number) =>
    isPhysical || !platformWalletEnabled ? formatCurrency(amount) : formatCore(amount);
  const rawCheckoutCat = String(product?.game_name || (product as any)?.category_label || '').trim();
  const matchedCheckoutIndustry =
    resolveSellerIndustryOption((product as any)?.industry_id || (liveProduct as any)?.industry_id) ||
    resolveSellerIndustryOption(rawCheckoutCat);
  const displayCheckoutCategory = matchedCheckoutIndustry
    ? getLocalizedSellerIndustryLabel(matchedCheckoutIndustry.id, language, t)
    : rawCheckoutCat;
  const getLocalizedCarrierEta = (code?: string, fallback?: string) => {
    if (code === 'GHTK') return t('shopeePhysical.carrierEtaGhtk');
    if (code === 'GHN') return t('shopeePhysical.carrierEtaGhn');
    if (code === 'VTP') return t('shopeePhysical.carrierEtaVtp');
    return fallback || t('shopeePhysical.carrierEtaGhtk');
  };

  const [shippingAddressType, setShippingAddressType] = useState<'home' | 'office'>('home');
  const [shippingName, setShippingName] = useState<string>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('pine_shipping_info');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed?.name) return parsed.name;
        } catch {}
      }
    }
    return currentUser?.displayName || currentUser?.username || '';
  });

  const [shippingPhone, setShippingPhone] = useState<string>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('pine_shipping_info');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed?.phone) return parsed.phone;
        } catch {}
      }
    }
    return currentUser?.phone || '';
  });

  const [shippingAddress, setShippingAddress] = useState<string>(() => {
    if (typeof localStorage !== 'undefined') {
      const saved = localStorage.getItem('pine_shipping_info');
      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          if (parsed?.address) return parsed.address;
        } catch {}
      }
    }
    return '';
  });

  const [shippingNote, setShippingNote] = useState<string>('');
  const [savedAddresses, setSavedAddresses] = useState<UserAddress[]>([]);
  const [showAddressPicker, setShowAddressPicker] = useState<boolean>(false);

  useEffect(() => {
    if (currentUser && isPhysical) {
      addressService.getAddresses().then((addrs) => {
        setSavedAddresses(addrs);
        if (addrs.length > 0 && !shippingAddress) {
          const def = addrs.find((a) => a.is_default === 1) || addrs[0];
          if (def) {
            setShippingName(def.recipient_name);
            setShippingPhone(def.phone_number);
            setShippingAddress(def.full_address || def.detail_address);
          }
        }
      }).catch(() => {});
    }
  }, [currentUser, isPhysical]);

  // --- SHIPPING & MULTI-TIER SHOPEE VOUCHER FEATURES ---
  const [selectedCarrier, setSelectedCarrier] = useState<CarrierCode>(() => {
    return shippingService.getConfig().defaultCarrier || 'GHTK';
  });
  const [selectedPlatformVoucher, setSelectedPlatformVoucher] = useState<VoucherItem | null>(null);
  const [selectedShopVoucher, setSelectedShopVoucher] = useState<VoucherItem | null>(null);
  const [isCouponModalOpen, setIsCouponModalOpen] = useState(false);
  const [isTrackingModalOpen, setIsTrackingModalOpen] = useState(false);
  const [trackingModalOrder, setTrackingModalOrder] = useState<ShippingOrderRecord | null>(null);
  const [waybillStatusState, setWaybillStatusState] = useState<string>('AWAITING_WAYBILL');
  const [isRecheckingWaybill, setIsRecheckingWaybill] = useState(false);

  const saveShippingCache = (name: string, phone: string, address: string) => {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('pine_shipping_info', JSON.stringify({ name, phone, address }));
    }
  };

  const [qrOrder, setQrOrder] = useState<any | null>(null);
  const [qrStatus, setQrStatus] = useState<'idle' | 'creating' | 'waiting' | 'paid' | 'expired' | 'error'>('idle');
  const [qrSecondsLeft, setQrSecondsLeft] = useState<number>(900);
  const [qrCopiedField, setQrCopiedField] = useState<string | null>(null);
  const [currentQrImageSrc, setCurrentQrImageSrc] = useState<string>('');
  const [qrImageLoadFailed, setQrImageLoadFailed] = useState<boolean>(false);
  const [isQrImageLoading, setIsQrImageLoading] = useState<boolean>(true);
  const [qrAttemptStep, setQrAttemptStep] = useState<number>(0);
  const qrStepRef = React.useRef<number>(0);
  const [qrLastErrorMsg, setQrLastErrorMsg] = useState<string>('');
  const [showQrDiagnostics, setShowQrDiagnostics] = useState<boolean>(false);
  const [localQrDataUrl, setLocalQrDataUrl] = useState<string>('');
  const [localQrGenStatus, setLocalQrGenStatus] = useState<string>('idle');
  const [domErrorSnapshot, setDomErrorSnapshot] = useState<{
    timestamp?: string;
    step?: number;
    tierName?: string;
    srcPreview?: string;
    naturalWidth?: number;
    naturalHeight?: number;
    complete?: boolean;
    isConnected?: boolean;
    errorMessage?: string;
  } | null>(null);
  const qrImgRef = React.useRef<HTMLImageElement | null>(null);
  const pollTimerRef = React.useRef<any>(null);
  const countdownTimerRef = React.useRef<any>(null);

  // 4 QR tiers: Tier 0 local generation (Data URL) -> SePay -> Standard VietQR -> Compact VietQR (§4.2)
  const QR_TIER_CONFIG = [
    { id: 0, label: t('checkoutModal.qrTier0Label'), short: t('checkoutModal.qrTier0Short') },
    { id: 1, label: t('checkoutModal.qrTier1Label'), short: t('checkoutModal.qrTier1Short') },
    { id: 2, label: t('checkoutModal.qrTier2Label'), short: t('checkoutModal.qrTier2Short') },
    { id: 3, label: t('checkoutModal.qrTier3Label'), short: t('checkoutModal.qrTier3Short') },
  ];

  // Helper generating a local QR code from an EMVCo payload (§4.2)
  const generateLocalQr = async (order: any): Promise<string> => {
    try {
      let payload = order?.qrPayload;
      if (!payload && order?.bankInfo) {
        payload = generateVietQrEmvCo({
          bin: '970423',
          accountNumber: order.bankInfo.accountNumber || '',
          amount: Number(order.bankInfo.amount) || 0,
          content: order.bankInfo.content || '',
        });
      }
      if (!payload) {
        throw new Error(t('checkoutModal.qrPayloadMissingError'));
      }
      const dataUrl = await QRCode.toDataURL(payload, {
        width: 512,
        margin: 1,
        color: { dark: '#000000', light: '#ffffff' },
        errorCorrectionLevel: 'M',
      });
      setLocalQrDataUrl(dataUrl);
      setLocalQrGenStatus(t('checkoutModal.qrLocalGenOk', { bytes: dataUrl.length }));
      return dataUrl;
    } catch (err: any) {
      const msg = err?.message || String(err);
      console.warn('[ProductCheckoutModal] Local QR generation error:', err);
      setLocalQrGenStatus(t('checkoutModal.qrLocalGenErr', { msg }));
      return '';
    }
  };

  const getClientQrFallbackUrl = (order: any, template = 'compact2') => {
    if (!order?.bankInfo) return '';
    const cleanBank = String(order.bankInfo.bankName || 'TPBank').replace(/\s+/g, '');
    const cleanAcc = String(order.bankInfo.accountNumber || '').replace(/\s+/g, '');
    const amount = Number(order.bankInfo.amount) || 0;
    const memo = encodeURIComponent(order.bankInfo.content || '');
    const accName = encodeURIComponent(order.bankInfo.bankAccount || '');
    return `https://img.vietqr.io/image/${cleanBank}-${cleanAcc}-${template}.svg?amount=${amount}&addInfo=${memo}&accountName=${accName}`;
  };

  const getQrTierUrl = (order: any, step: number, cacheBust = false) => {
    if (!order) return '';
    let url = '';
    if (step === 0) {
      url = localQrDataUrl;
    } else if (step === 1) {
      url = order.qrUrls?.primary || `https://qr.sepay.vn/img?acc=${encodeURIComponent((order.bankInfo?.accountNumber || '').replace(/\s+/g, ''))}&bank=${encodeURIComponent((order.bankInfo?.bankName || 'TPBank').replace(/\s+/g, ''))}&amount=${order.bankInfo?.amount || 0}&des=${encodeURIComponent(order.bankInfo?.content || '')}&template=qr_only`;
    } else if (step === 2) {
      url = order.qrUrls?.fallback || getClientQrFallbackUrl(order, 'qr_only');
    } else {
      url = getClientQrFallbackUrl(order, 'compact2');
    }
    if (cacheBust && url && !url.startsWith('data:')) {
      const sep = url.includes('?') ? '&' : '?';
      return `${url}${sep}_t=${Date.now()}`;
    }
    return url;
  };

  useEffect(() => {
    if (qrOrder) {
      qrStepRef.current = 0;
      setQrAttemptStep(0);
      setQrImageLoadFailed(false);
      setIsQrImageLoading(true);
      setQrLastErrorMsg('');
      setDomErrorSnapshot(null);

      // Attempt local QR generation immediately (§4.2)
      generateLocalQr(qrOrder).then((localSrc) => {
        if (localSrc) {
          qrStepRef.current = 0;
          setQrAttemptStep(0);
          setCurrentQrImageSrc(localSrc);
          setIsQrImageLoading(false);
          setQrImageLoadFailed(false);
          console.log('[ProductCheckoutModal] Local QR generated successfully (Data URL):', {
            orderId: qrOrder.id,
            dataUrlLength: localSrc.length,
          });
        } else {
          // Local generation failed -> automatically fall back to Tier 1 (SePay)
          qrStepRef.current = 1;
          setQrAttemptStep(1);
          setIsQrImageLoading(true);
          const nextUrl = getQrTierUrl(qrOrder, 1);
          setCurrentQrImageSrc(nextUrl);
        }
      });
    } else {
      setCurrentQrImageSrc('');
      setLocalQrDataUrl('');
      setLocalQrGenStatus('idle');
      setQrImageLoadFailed(false);
      setIsQrImageLoading(false);
      setQrAttemptStep(0);
      qrStepRef.current = 0;
      setQrLastErrorMsg('');
      setDomErrorSnapshot(null);
    }
  }, [qrOrder]);

  const handleQrImageError = (e?: any) => {
    if (!qrOrder) {
      setQrImageLoadFailed(true);
      setIsQrImageLoading(false);
      return;
    }

    const currentStep = qrStepRef.current;
    const isData = currentQrImageSrc.startsWith('data:');
    const previewSrc = isData ? `data:image/png;base64... (${currentQrImageSrc.length} bytes)` : currentQrImageSrc;
    const tierShort = QR_TIER_CONFIG[currentStep]?.short || t('checkoutModal.unknownTier');
    const errMsg = t('checkoutModal.qrTierLoadError', { step: currentStep + 1, tier: tierShort, src: previewSrc });
    console.warn('[VietQR Diagnostic]:', errMsg, e);
    setQrLastErrorMsg(errMsg);

    // Capture live DOM snapshot on error for diagnostics (§3 item 5)
    const imgEl = qrImgRef.current;
    setDomErrorSnapshot({
      timestamp: new Date().toLocaleTimeString(getStorefrontLocaleTag(language)),
      step: currentStep,
      tierName: tierShort,
      srcPreview: previewSrc,
      naturalWidth: imgEl?.naturalWidth || 0,
      naturalHeight: imgEl?.naturalHeight || 0,
      complete: imgEl?.complete || false,
      isConnected: imgEl?.isConnected || false,
      errorMessage: e?.type ? `DOM Event "${e.type}"` : (e?.message || 'onError triggered'),
    });

    if (currentStep === 0) {
      // Tier 0 (local) failed -> automatically try Tier 1 (SePay)
      qrStepRef.current = 1;
      setQrAttemptStep(1);
      setIsQrImageLoading(true);
      const nextUrl = getQrTierUrl(qrOrder, 1);
      setCurrentQrImageSrc(nextUrl);
      return;
    }

    if (currentStep === 1) {
      // Tier 1 (SePay) failed -> automatically try Tier 2 (Standard VietQR SVG)
      qrStepRef.current = 2;
      setQrAttemptStep(2);
      setIsQrImageLoading(true);
      const nextUrl = getQrTierUrl(qrOrder, 2);
      setCurrentQrImageSrc(nextUrl);
      return;
    }

    if (currentStep === 2) {
      // Tier 2 (VietQR SVG) failed -> automatically try Tier 3 (VietQR Compact2)
      qrStepRef.current = 3;
      setQrAttemptStep(3);
      setIsQrImageLoading(true);
      const nextUrl = getQrTierUrl(qrOrder, 3);
      setCurrentQrImageSrc(nextUrl);
      return;
    }

    // All 4 tiers failed
    setQrImageLoadFailed(true);
    setIsQrImageLoading(false);
  };

  const handleReloadQrImage = async () => {
    if (!qrOrder) return;
    setQrImageLoadFailed(false);
    setIsQrImageLoading(true);
    setQrLastErrorMsg('');
    setDomErrorSnapshot(null);
    // Restart from Tier 0 (local QR generation)
    qrStepRef.current = 0;
    setQrAttemptStep(0);
    const freshDataUrl = await generateLocalQr(qrOrder);
    if (freshDataUrl) {
      setCurrentQrImageSrc(freshDataUrl);
      setIsQrImageLoading(false);
    } else {
      qrStepRef.current = 1;
      setQrAttemptStep(1);
      const freshUrl = getQrTierUrl(qrOrder, 1, true);
      setCurrentQrImageSrc(freshUrl);
    }
  };

  const handleCycleQrTier = async () => {
    if (!qrOrder) return;
    const nextStep = (qrStepRef.current + 1) % 4;
    qrStepRef.current = nextStep;
    setQrAttemptStep(nextStep);
    setIsQrImageLoading(true);
    setQrImageLoadFailed(false);
    setQrLastErrorMsg('');

    if (nextStep === 0) {
      let src = localQrDataUrl;
      if (!src) src = await generateLocalQr(qrOrder);
      if (src) {
        setCurrentQrImageSrc(src);
        setIsQrImageLoading(false);
      } else {
        qrStepRef.current = 1;
        setQrAttemptStep(1);
        setCurrentQrImageSrc(getQrTierUrl(qrOrder, 1, true));
      }
    } else {
      const nextUrl = getQrTierUrl(qrOrder, nextStep, true);
      setCurrentQrImageSrc(nextUrl);
    }
  };

  const [priceEscalatedDialog, setPriceEscalatedDialog] = useState<{
    isOpen: boolean;
    oldPrice: number;
    newPrice: number;
    message: string;
  } | null>(null);

  // Fetch first purchase offer for this game & package
  useEffect(() => {
    let isMounted = true;
    const activeUser = currentUser || dataService.getCurrentUser();
    const token =
      (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') : null) ||
      (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('pine_auth_token') : null) ||
      activeUser?.session_token ||
      '';

    if (!liveProduct?.game_slug) return;

    offerService
      .fetchOffers(liveProduct.game_slug, token)
      .then((data) => {
        if (!isMounted || !data) return;
        const targetId = selectedPackage?.id || liveProduct.id;
        const targetOffer = data.offers?.[targetId];
        if (targetOffer) {
          setCheckoutOffer({
            eligible: Boolean(targetOffer.eligible),
            offer_price: Number(targetOffer.offer_price) || 0,
            discount_amount: Number(targetOffer.discount_amount) || 0,
            escalating: targetOffer.escalating || null,
          });
        } else {
          setCheckoutOffer(null);
        }
      })
      .catch(() => {});

    return () => {
      isMounted = false;
    };
  }, [liveProduct?.game_slug, selectedPackage?.id, currentUser?.id]);
  const [, setTick] = useState(0);

  useEffect(() => {
    if (initialQuantity && initialQuantity > 0) {
      setQuantity(initialQuantity);
    }
  }, [initialQuantity]);

  useEffect(() => {
    const handleUpdate = () => setTick((t) => t + 1);
    const unsub = dataService.subscribe(handleUpdate);
    const unsubStock = marketingService.subscribeStockChange(handleUpdate);
    const unsubSold = marketingService.subscribeSoldCountChange(handleUpdate);
    window.addEventListener('pine_virtual_stock_updated', handleUpdate);
    window.addEventListener('pine_sold_count_updated', handleUpdate);
    return () => {
      unsub();
      unsubStock();
      unsubSold();
      window.removeEventListener('pine_virtual_stock_updated', handleUpdate);
      window.removeEventListener('pine_sold_count_updated', handleUpdate);
    };
  }, []);

  useEffect(() => {
    if (product) {
      setQuantity(initialQuantity || 1);
      setCompletedOrder(null);
      setCopiedCodeIdx(null);
      setCopiedAll(false);
      const newKey = generateSecureIdempotencyKey();
      setIdempotencyKey(newKey);
    }
  }, [product?.id]);

  // [P1-24] Rotate Idempotency-Key whenever qty, variant/package, voucher, or payment method changes
  useEffect(() => {
    if (!product) return;
    setIdempotencyKey(generateSecureIdempotencyKey());
  }, [
    product?.id,
    quantity,
    selectedPackage?.id,
    selectedShopVoucher?.code,
    selectedPlatformVoucher?.code,
    paymentMethod,
  ]);

  const [liveStock, setLiveStock] = useState<number | null>(null);

  // Refresh live inventory (stock_quantity) from server when opening checkout modal
  useEffect(() => {
    const targetId = selectedPackage?.id || product?.id;
    if (!targetId) return;

    let active = true;
    dataService.refreshRealStock(targetId).then((freshStock) => {
      if (active && freshStock !== null) {
        setLiveStock(freshStock);
      }
    }).catch(() => {});

    return () => {
      active = false;
    };
  }, [product?.id, selectedPackage?.id]);

  const rawStock = liveStock !== null
    ? liveStock
    : (typeof selectedPackage?.stock_quantity === 'number'
        ? selectedPackage.stock_quantity
        : liveProduct?.stock_quantity);
  const realStock = Math.max(0, Number(rawStock ?? 0));

  useEffect(() => {
    if (realStock <= 0) {
      setQuantity(0);
    } else if (quantity > realStock) {
      setQuantity(realStock);
    } else if (quantity < 1) {
      setQuantity(1);
    }
  }, [realStock, selectedPackage, product]);

  const effectiveRegularPrice = selectedPackage?.raw_price ?? (
    selectedPackage?.isFirstPurchaseOffer
      ? (Number(selectedPackage.price) + Number(selectedPackage.discountAmount || 0))
      : (selectedPackage?.price ?? liveProduct?.current_price ?? 0)
  );
  const effectiveOriginalPrice = (typeof selectedPackage?.original_price === 'number' && selectedPackage.original_price > 0)
    ? selectedPackage.original_price
    : (selectedPackage?.price ?? liveProduct?.original_price ?? 0);
  const effectiveTitle = selectedPackage && selectedPackage.name && selectedPackage.name !== liveProduct?.title
    ? `${liveProduct?.title || ''} - ${selectedPackage.name}`
    : (liveProduct?.title || '');
  const effectiveTargetId = selectedPackage?.id || liveProduct?.id || '';

  const isEscalating = selectedPackage?.sale_mode === 'escalating'
    || Boolean(checkoutOffer?.escalating?.is_escalating)
    || liveProduct?.sale_mode === 'escalating';

  const rawEsc = checkoutOffer?.escalating;
  const escBase = Number(
    rawEsc?.base_price ?? rawEsc?.escalating_base_price ??
    selectedPackage?.escalating_base_price ?? liveProduct?.escalating_base_price ??
    selectedPackage?.price ?? liveProduct?.current_price ?? effectiveRegularPrice
  ) || effectiveRegularPrice;

  const escStep = Number(
    rawEsc?.step ?? rawEsc?.escalating_step ??
    selectedPackage?.escalating_step ?? liveProduct?.escalating_step ?? 0
  ) || 0;

  const escMax = (rawEsc?.max_price !== undefined && rawEsc?.max_price !== null)
    ? Number(rawEsc.max_price)
    : ((rawEsc?.escalating_max_price !== undefined && rawEsc?.escalating_max_price !== null)
      ? Number(rawEsc.escalating_max_price)
      : (selectedPackage?.escalating_max_price !== undefined && selectedPackage?.escalating_max_price !== null
        ? Number(selectedPackage.escalating_max_price)
        : (liveProduct?.escalating_max_price !== undefined && liveProduct?.escalating_max_price !== null
          ? Number(liveProduct.escalating_max_price)
          : null)));

  const escCompleted = Number(
    rawEsc?.completed_count ??
    selectedPackage?.escalating_completed_count ?? liveProduct?.escalating_completed_count ?? 0
  ) || 0;

  const rawCurrent = Number(
    rawEsc?.current_price ?? rawEsc?.current_calculated_price ??
    selectedPackage?.escalating_current_price ?? liveProduct?.escalating_current_price ??
    selectedPackage?.price
  );

  const escCurrent = (rawCurrent > 0)
    ? rawCurrent
    : (escMax !== null && escMax > 0 ? Math.min(escBase + (escCompleted * escStep), escMax) : (escBase + (escCompleted * escStep)));

  const rawNext = Number(
    rawEsc?.next_price ?? rawEsc?.next_step_price ??
    selectedPackage?.escalating_next_price ?? liveProduct?.escalating_next_price
  );

  const escNext = (rawNext > 0)
    ? rawNext
    : (escMax !== null && escMax > 0 ? Math.min(escBase + ((escCompleted + 1) * escStep), escMax) : (escBase + ((escCompleted + 1) * escStep)));

  const escalatingData = {
    is_escalating: isEscalating,
    base_price: escBase,
    step: escStep,
    max_price: escMax,
    completed_count: escCompleted,
    current_price: escCurrent,
    next_price: escNext,
  };

  const isPkgFlagEnabled = selectedPackage?.first_purchase_enabled === true ||
    selectedPackage?.first_purchase_enabled === 1 ||
    String(selectedPackage?.first_purchase_enabled) === '1' ||
    String(selectedPackage?.first_purchase_enabled) === 'true';

  const pkgMaxPrice = selectedPackage?.first_purchase_max_price
    ? Number(selectedPackage.first_purchase_max_price)
    : (checkoutOffer?.max_original_price ?? 30000);

  const customPkgPrice = selectedPackage?.first_purchase_price
    ? Number(selectedPackage.first_purchase_price)
    : 0;
  const candidateOfferPrice =
    checkoutOffer !== null && checkoutOffer !== undefined
      ? Number(checkoutOffer.offer_price || 0)
      : (selectedPackage?.isFirstPurchaseOffer
          ? Number(selectedPackage.price || 0)
          : customPkgPrice);

  const defaultPkgEligible =
    isPkgFlagEnabled &&
    !isEscalating &&
    customPkgPrice > 0 &&
    effectiveRegularPrice <= pkgMaxPrice;

  const isFirstPurchaseEligible =
    !isEscalating &&
    isPkgFlagEnabled &&
    candidateOfferPrice > 0 &&
    candidateOfferPrice < effectiveRegularPrice &&
    Boolean(
      checkoutOffer !== null && checkoutOffer !== undefined
        ? checkoutOffer.eligible
        : (selectedPackage?.isFirstPurchaseOffer ? true : defaultPkgEligible)
    );

  const firstItemOfferPrice = isFirstPurchaseEligible
    ? candidateOfferPrice
    : effectiveRegularPrice;
  const firstItemActualPrice = Math.min(effectiveRegularPrice, firstItemOfferPrice);

  const user = currentUser || dataService.getCurrentUser();
  const userBalance = user?.wallet_balance || 0;
  const maxStock = realStock;
  const safeQty = isEscalating ? 1 : (realStock > 0 ? Math.min(Math.max(1, quantity), maxStock) : 0);
  const physicalShipFrom =
    product?.warehouse_address ||
    liveProduct?.warehouse_address ||
    product?.origin ||
    liveProduct?.origin ||
    t('shopeePhysical.warehouseDefault');
  const unitWeightGrams = Math.max(
    0,
    Number(selectedPackage?.weight_grams ?? product?.weight_grams ?? liveProduct?.weight_grams ?? 0) || 0
  );
  const totalWeightGrams = unitWeightGrams * Math.max(1, safeQty);
  const totalPrice = isEscalating
    ? Number(escalatingData.current_price)
    : (safeQty > 0
        ? (firstItemActualPrice + Math.max(0, safeQty - 1) * effectiveRegularPrice)
        : 0);
  const calculatedCarrierFee = isPhysical ? shippingService.calculateFee(selectedCarrier, shippingAddress) : 0;
  const rawShippingFee = isPhysical ? (shippingFee > 0 ? shippingFee : calculatedCarrierFee) : 0;

  const voucherStacking: VoucherStackingResult = voucherService.calculateStacking({
    productTotal: totalPrice,
    shippingFee: rawShippingFee,
    platformVoucher: selectedPlatformVoucher,
    shopVoucher: selectedShopVoucher,
  });

  const finalShippingFee = rawShippingFee;
  const finalGrandTotal = isPhysical ? voucherStacking.finalTotal : Math.max(0, totalPrice - voucherStacking.productDiscount);
  const totalDiscountAmount = (isFirstPurchaseEligible
    ? Math.max(0, (effectiveRegularPrice * safeQty) - totalPrice)
    : 0) + voucherStacking.totalSavings;
  const isPriceValid = !isNaN(totalPrice) && totalPrice > 0;
  const isBalanceEnough = isPriceValid && (userBalance >= finalGrandTotal);
  const checkoutDisplayStock = realStock <= 0 ? 0 : marketingService.getDisplayStock(effectiveTargetId, realStock);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    };
  }, []);

  const sellerIdForLookup = String(
    (liveProduct as any)?.seller_id ||
      (product as any)?.seller_id ||
      (liveProduct as any)?.sellerId ||
      (product as any)?.sellerId ||
      ''
  ).trim();
  const isSellerProduct = Boolean(sellerIdForLookup && sellerIdForLookup !== 'admin_store');
  const sellerSlugForLookup = String((liveProduct as any)?.seller_slug || (product as any)?.seller_slug || '').trim();
  const productPayeeSellerId = String((liveProduct as any)?.payee_seller_id || (product as any)?.payee_seller_id || '').trim();
  const productPayeeSellerName = String((liveProduct as any)?.payee_seller_name || (product as any)?.payee_seller_name || '').trim();
  const hasProductDistinctPayee = Boolean(
    productPayeeSellerId && sellerIdForLookup && productPayeeSellerId !== sellerIdForLookup
  );
  const explicitMomoAvail = (liveProduct as any)?.seller_momo_available ?? (product as any)?.seller_momo_available;
  const explicitCryptoAvail =
    (liveProduct as any)?.seller_crypto_available ??
    (product as any)?.seller_crypto_available ??
    (liveProduct as any)?.available_gateways?.crypto ??
    (product as any)?.available_gateways?.crypto;
  const explicitAlipayAvail =
    (liveProduct as any)?.seller_alipay_available ??
    (product as any)?.seller_alipay_available ??
    (liveProduct as any)?.available_gateways?.alipay ??
    (product as any)?.available_gateways?.alipay;
  const sellerQrEligible = isSellerProduct
    ? Boolean((liveProduct as any)?.seller_qr_available ?? (product as any)?.seller_qr_available)
    : true;
  const sellerMomoEligible = isSellerProduct
    ? (explicitMomoAvail !== undefined ? Boolean(explicitMomoAvail) : momoFallbackEnabled)
    : false;
  const sellerCryptoEligible = isSellerProduct
    ? (explicitCryptoAvail !== undefined ? Boolean(explicitCryptoAvail) : cryptoFallbackEnabled)
    : false;
  const sellerAlipayEligible = isSellerProduct
    ? (explicitAlipayAvail !== undefined ? Boolean(explicitAlipayAvail) : alipayFallbackEnabled)
    : false;
  const isQrAvailable = isPriceValid && (finalGrandTotal >= minQrAmount) && sellerQrEligible;
  const momoPayableAmount = isPhysical ? finalGrandTotal : Math.max(0, totalPrice - voucherStacking.productDiscount);
  const isMomoBelowMin = !isPriceValid || momoPayableAmount < 1000;
  const fxSpreadBps = Math.round(Math.max(0, Number(storeFxRates.fx_spread_pct || 0)) * 100);
  const calcFxEstimate = (vnd: number, baseRate: number): string => {
    const cleanVnd = Math.max(0, Math.round(vnd));
    const safeRate = Math.max(1, Math.round(baseRate));
    const minor = Math.ceil((cleanVnd * 100 * (10000 + fxSpreadBps)) / (safeRate * 10000));
    return (minor / 100).toFixed(2);
  };
  const effectiveUsdRate = Math.max(1, Math.round(storeFxRates.vnd_per_usd / (1 + fxSpreadBps / 10000)));
  const effectiveCnyRate = Math.max(1, Math.round(storeFxRates.vnd_per_cny / (1 + fxSpreadBps / 10000)));
  const alipayBaseRate = storeAlipayCurrency === 'USD' ? storeFxRates.vnd_per_usd : storeFxRates.vnd_per_cny;
  const effectiveAlipayRate = storeAlipayCurrency === 'USD' ? effectiveUsdRate : effectiveCnyRate;
  const alipaySym = storeAlipayCurrency === 'USD' ? '$' : '¥';
  const cryptoMinVnd = storeCryptoMinVnd > 0 ? storeCryptoMinVnd : Math.ceil(storeCryptoMinUsd * storeFxRates.vnd_per_usd);
  const alipayMinVnd = storeAlipayMinVnd > 0 ? storeAlipayMinVnd : Math.ceil(1 * alipayBaseRate);
  const isCryptoBelowMin = !isPriceValid || momoPayableAmount < cryptoMinVnd;
  const isAlipayBelowMin = !isPriceValid || momoPayableAmount < alipayMinVnd;
  const estCryptoUsdText = `$${calcFxEstimate(momoPayableAmount, storeFxRates.vnd_per_usd)}`;
  const estAlipayCnyText = `${alipaySym}${calcFxEstimate(momoPayableAmount, alipayBaseRate)}`;
  const [verifyingSellerQr, setVerifyingSellerQr] = useState<boolean>(false);
  const { risks, checking, failed: riskCheckFailed, retry: retryRiskCheck } = useShopRiskCheck(
    isSellerProduct ? sellerIdForLookup : ''
  );
  const shopRisk = risks[sellerIdForLookup];
  const isRiskChecking = checking || riskCheckFailed;
  const [riskAckChecked, setRiskAckChecked] = useState<boolean>(false);

  const isRiskBlocked = Boolean(
    isSellerProduct && shopRisk && (shopRisk.hard_blocked || shopRisk.risk_tier === 'BLOCKED')
  );
  const isRiskHighUnacked = Boolean(
    isSellerProduct && shopRisk && shopRisk.risk_tier === 'HIGH' && !riskAckChecked
  );
  const isRiskGateClosed = isRiskChecking || isRiskBlocked || isRiskHighUnacked;

  useEffect(() => {
    setRiskAckChecked(false);
  }, [sellerIdForLookup, shopRisk?.updated_at]);

  useEffect(() => {
    if (!isSellerProduct || !sellerSlugForLookup) return;
    let active = true;
    const storeUrl = effectiveTargetId
      ? `/api/stores/${encodeURIComponent(sellerSlugForLookup)}?product_id=${encodeURIComponent(effectiveTargetId)}`
      : `/api/stores/${encodeURIComponent(sellerSlugForLookup)}`;
    fetch(storeUrl, { signal: AbortSignal.timeout(8000) })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: any) => {
        if (!active || !d?.store) return;
        if (explicitMomoAvail === undefined && Boolean(d.store.momo_available || d.store.available_gateways?.momo)) {
          setMomoFallbackEnabled(true);
        }
        if (Boolean(d.store.crypto_available || d.store.available_gateways?.crypto)) {
          setCryptoFallbackEnabled(true);
        }
        if (Boolean(d.store.alipay_available || d.store.available_gateways?.alipay)) {
          setAlipayFallbackEnabled(true);
        }
        if (Array.isArray(d.store.universal_qr_gateways) && d.store.universal_qr_gateways.length > 0) {
          setStoreUniversalQrGateways(d.store.universal_qr_gateways);
          setSelectedUniversalQrGatewayId((prev) =>
            d.store.universal_qr_gateways.some((g: any) => g.id === prev)
              ? prev
              : String(d.store.universal_qr_gateways[0].id || '')
          );
        }
        if (d.store.fx_rates) {
          setStoreFxRates({
            vnd_per_usd: Number(d.store.fx_rates.vnd_per_usd || 25500),
            vnd_per_cny: Number(d.store.fx_rates.vnd_per_cny || 3550),
            fx_spread_pct: Number(d.store.fx_rates.fx_spread_pct ?? 0.5),
          });
        }
        if (Number(d.store.crypto_min_usd) > 0) setStoreCryptoMinUsd(Number(d.store.crypto_min_usd));
        if (Number(d.store.crypto_min_vnd) > 0) setStoreCryptoMinVnd(Number(d.store.crypto_min_vnd));
        if (Number(d.store.alipay_min_vnd) > 0) setStoreAlipayMinVnd(Number(d.store.alipay_min_vnd));
        if (d.store.alipay_settlement_currency === 'USD' || d.store.alipay_settlement_currency === 'CNY') {
          setStoreAlipayCurrency(d.store.alipay_settlement_currency);
        }
        if (Array.isArray(d.store.crypto_accepted_currencies) && d.store.crypto_accepted_currencies.length > 0) {
          const list = d.store.crypto_accepted_currencies.map((c: any) => String(c || '').toUpperCase()).filter(Boolean);
          if (list.length > 0) {
            setStoreCryptoCurrencies(list);
            setSelectedCryptoCurrency((prev) => (list.includes(prev) ? prev : list[0]));
          }
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isSellerProduct, explicitMomoAvail, sellerSlugForLookup, effectiveTargetId]);

  useEffect(() => {
    userManuallyPickedMethodRef.current = false;
    setAutoPreselectedCountry(null);
  }, [product?.id]);

  useEffect(() => {
    if (userManuallyPickedMethodRef.current) return;
    const activeCountry = resolveActiveBuyerPaymentCountry();
    if (!activeCountry) return;
    const preferred = pickPreferredCheckoutMethod(activeCountry, {
      sepay: isQrAvailable,
      vietqr: isQrAvailable,
      momo: sellerMomoEligible && !isMomoBelowMin,
      alipay: sellerAlipayEligible && !isAlipayBelowMin,
      crypto: sellerCryptoEligible && !isCryptoBelowMin,
      universalQrGateways: storeUniversalQrGateways,
    });
    if (!preferred) return;
    setPaymentMethod(preferred.method);
    if (preferred.method === 'universal_qr' && preferred.universalQrGatewayId) {
      setSelectedUniversalQrGatewayId(preferred.universalQrGatewayId);
    }
    setAutoPreselectedCountry(activeCountry);
  }, [
    product?.id,
    isQrAvailable,
    sellerMomoEligible,
    isMomoBelowMin,
    sellerCryptoEligible,
    isCryptoBelowMin,
    sellerAlipayEligible,
    isAlipayBelowMin,
    storeUniversalQrGateways,
  ]);

  useEffect(() => {
    const hasUniversalQr = storeUniversalQrGateways.length > 0;
    const pickDirectFallback = (): 'vietqr' | 'momo' | 'crypto' | 'alipay' | 'universal_qr' | null => {
      const preferred = pickPreferredCheckoutMethod(resolveActiveBuyerPaymentCountry(), {
        sepay: isQrAvailable,
        vietqr: isQrAvailable,
        momo: sellerMomoEligible && !isMomoBelowMin,
        alipay: sellerAlipayEligible && !isAlipayBelowMin,
        crypto: sellerCryptoEligible && !isCryptoBelowMin,
        universalQrGateways: storeUniversalQrGateways,
      });
      if (preferred) {
        if (preferred.method === 'universal_qr' && preferred.universalQrGatewayId) {
          setSelectedUniversalQrGatewayId(preferred.universalQrGatewayId);
        }
        return preferred.method;
      }
      if (isQrAvailable) return 'vietqr';
      if (sellerMomoEligible && !isMomoBelowMin) return 'momo';
      if (sellerCryptoEligible && !isCryptoBelowMin) return 'crypto';
      if (sellerAlipayEligible && !isAlipayBelowMin) return 'alipay';
      if (hasUniversalQr) return 'universal_qr';
      return null;
    };
    if (!platformWalletEnabled) {
      if (paymentMethod === 'wallet') {
        const fb = pickDirectFallback();
        if (fb) setPaymentMethod(fb);
      } else if (!isQrAvailable && paymentMethod === 'vietqr') {
        if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        setQrStatus('idle');
        const fb = pickDirectFallback();
        if (fb && fb !== 'vietqr') setPaymentMethod(fb);
      } else if ((!sellerMomoEligible || isMomoBelowMin) && paymentMethod === 'momo') {
        setMomoSession(null);
        setMomoErrorMsg('');
        const fb = pickDirectFallback();
        if (fb && fb !== 'momo') setPaymentMethod(fb);
      } else if ((!sellerCryptoEligible || isCryptoBelowMin) && paymentMethod === 'crypto') {
        setDirectGatewaySession(null);
        setDirectGatewayErrorMsg('');
        const fb = pickDirectFallback();
        if (fb && fb !== 'crypto') setPaymentMethod(fb);
      } else if ((!sellerAlipayEligible || isAlipayBelowMin) && paymentMethod === 'alipay') {
        setDirectGatewaySession(null);
        setDirectGatewayErrorMsg('');
        const fb = pickDirectFallback();
        if (fb && fb !== 'alipay') setPaymentMethod(fb);
      } else if (!hasUniversalQr && paymentMethod === 'universal_qr') {
        setUniversalQrSession(null);
        const fb = pickDirectFallback();
        if (fb && fb !== 'universal_qr') setPaymentMethod(fb);
      } else if (paymentMethod === 'vietqr' && qrStatus === 'error') {
        setQrStatus('idle');
      }
      return;
    }
    if (!isQrAvailable && paymentMethod === 'vietqr') {
      setPaymentMethod('wallet');
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      setQrStatus('idle');
    } else if ((!sellerMomoEligible || isMomoBelowMin) && paymentMethod === 'momo') {
      setPaymentMethod('wallet');
      setMomoSession(null);
      setMomoErrorMsg('');
    } else if ((!sellerCryptoEligible || isCryptoBelowMin) && paymentMethod === 'crypto') {
      setPaymentMethod('wallet');
      setDirectGatewaySession(null);
      setDirectGatewayErrorMsg('');
    } else if ((!sellerAlipayEligible || isAlipayBelowMin) && paymentMethod === 'alipay') {
      setPaymentMethod('wallet');
      setDirectGatewaySession(null);
      setDirectGatewayErrorMsg('');
    } else if (paymentMethod === 'vietqr' && qrStatus === 'error') {
      setQrStatus('idle');
    }
  }, [
    platformWalletEnabled,
    isQrAvailable,
    sellerMomoEligible,
    isMomoBelowMin,
    sellerCryptoEligible,
    isCryptoBelowMin,
    sellerAlipayEligible,
    isAlipayBelowMin,
    storeUniversalQrGateways.length,
    paymentMethod,
  ]);

  if (!product || !liveProduct) return null;

  const handleCopyQrField = (text: string, fieldName: string) => {
    navigator.clipboard.writeText(text);
    setQrCopiedField(fieldName);
    setTimeout(() => setQrCopiedField(null), 1500);
    onShowToast(t('checkoutModal.copiedToastTitle'), text, 'info');
  };

  const formatCountdown = (totalSec: number) => {
    const mins = Math.floor(totalSec / 60);
    const secs = totalSec % 60;
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const startQrPolling = (orderId: string, expiresAtMs: number, isSellerDirectQr = false) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);

    countdownTimerRef.current = setInterval(() => {
      const left = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
      setQrSecondsLeft(left);
      if (left <= 0) {
        clearInterval(countdownTimerRef.current);
        clearInterval(pollTimerRef.current);
        setQrStatus('expired');
      }
    }, 1000);

    pollTimerRef.current = setInterval(async () => {
      try {
        const token = user?.session_token || localStorage.getItem('pine_auth_token') || '';
        const headers: Record<string, string> = {};
        if (token) headers['Authorization'] = 'Bearer ' + token;

        if (isSellerDirectQr) {
          const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(orderId)}?t=${Date.now()}`, { headers });
          if (!res.ok) return;
          const data = await res.json().catch(() => ({}));
          const pStatus = data?.parent_order?.status;
          if (pStatus === 'PAID' || pStatus === 'COMPLETED') {
            clearInterval(pollTimerRef.current);
            clearInterval(countdownTimerRef.current);
            setQrStatus('paid');
            confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
            onShowToast(
              t('checkoutModal.qrSuccessTitle'),
              isPhysical ? t('checkoutModal.qrSuccessPhysicalDesc') : t('checkoutModal.qrSuccessDigitalDesc'),
              'success'
            );
            const children = Array.isArray(data.child_orders) ? data.child_orders : [];
            const codeList = children.map((c: any) => c.delivered_code).filter(Boolean);
            const physicalChild = children.find((c: any) => c.product_type === 'physical') || children[0] || null;
            const resolvedPaidId = String(
              (isPhysical && physicalChild?.id) ||
                data.parent_order.parent_order_code ||
                data.parent_order.id ||
                orderId
            );
            const resolvedPaidCode = String(
              (isPhysical && (physicalChild?.order_code || physicalChild?.id)) ||
                data.parent_order.parent_order_code ||
                data.parent_order.id ||
                orderId
            );
            const directCompletedPayload: any = {
              id: resolvedPaidId,
              orderCode: resolvedPaidCode,
              productId: effectiveTargetId,
              product_id: effectiveTargetId,
              productTitle: liveProduct?.title,
              product_title: liveProduct?.title,
              game_name: liveProduct?.game_name || 'Game',
              amount: Number(data.parent_order.total_amount || totalPrice),
              quantity: safeQty,
              unit_price: Math.round(Number(data.parent_order.total_amount || totalPrice) / Math.max(1, safeQty)),
              code_content: isPhysical ? t('checkoutModal.successPackingStatus') : codeList.join('\n'),
              code_items: codeList,
              deliveredCodes: codeList,
              status: isPhysical ? 'pending' : 'completed',
              order_type: isPhysical ? 'physical' : 'digital',
              shipping_name: isPhysical ? shippingName.trim() : undefined,
              shipping_phone: isPhysical ? shippingPhone.trim() : undefined,
              shipping_address: isPhysical ? shippingAddress.trim() : undefined,
              shipping_note: isPhysical ? shippingNote.trim() : undefined,
              shipping_fee: isPhysical ? finalShippingFee : 0,
              carrier: isPhysical ? selectedCarrier : undefined,
              carrier_name: isPhysical ? (CARRIERS[selectedCarrier]?.name || selectedCarrier) : undefined,
              tracking_code: '',
              created_at: new Date().toISOString(),
              createdAt: new Date().toISOString(),
              payment_method:
                paymentMethod === 'momo'
                  ? 'momo_direct'
                  : paymentMethod === 'crypto'
                    ? 'crypto_direct'
                    : paymentMethod === 'alipay'
                      ? 'alipay_direct'
                      : paymentMethod === 'universal_qr'
                        ? 'universal_qr'
                        : 'vietqr',
            };
            if (isPhysical && resolvedPaidId) {
              const shipRes = await shippingService.requestServerWaybill(resolvedPaidId, {
                carrierCode: selectedCarrier,
                shipmentOpId: `shipop_direct_${resolvedPaidId}`,
              });
              if (shipRes.waybillCreated && shipRes.record?.trackingCode) {
                directCompletedPayload.tracking_code = shipRes.record.trackingCode;
                setTrackingModalOrder(shipRes.record);
                setWaybillStatusState('CONFIRMED');
              } else {
                setTrackingModalOrder(shipRes.record || null);
                setWaybillStatusState(
                  shipRes.code === 'CARRIER_TIMEOUT' ? 'TIMEOUT_UNVERIFIED' : 'AWAITING_WAYBILL'
                );
              }
            }
            setCompletedOrder(directCompletedPayload);
          } else if (pStatus === 'EXPIRED' || pStatus === 'CANCELLED') {
            clearInterval(pollTimerRef.current);
            clearInterval(countdownTimerRef.current);
            setQrStatus('expired');
          }
          return;
        }

        const res = await fetch(`/api/orders/status?order_id=${encodeURIComponent(orderId)}&t=${Date.now()}`, { headers });
        if (!res.ok) return;
        const data = await res.json().catch(() => ({}));
        if (data.status === 'COMPLETED') {
          clearInterval(pollTimerRef.current);
          clearInterval(countdownTimerRef.current);
          setQrStatus('paid');

          confetti({
            particleCount: 90,
            spread: 70,
            origin: { y: 0.6 },
          });

          onShowToast(
            t('checkoutModal.qrSuccessTitle'),
            isPhysical ? t('checkoutModal.qrSuccessPhysicalDesc') : t('checkoutModal.qrSuccessDigitalDesc'),
            'success'
          );

          const codeList = data.order?.deliveredCodes || [];
          const paidOrderId = String(data.order.id || '');
          const baseQrOrder: any = {
            id: paidOrderId,
            orderCode: paidOrderId,
            productId: effectiveTargetId,
            product_id: effectiveTargetId,
            productTitle: liveProduct?.title,
            product_title: liveProduct?.title,
            game_name: liveProduct?.game_name || 'Game',
            amount: data.order.totalAmount,
            quantity: safeQty,
            unit_price: Math.round(data.order.totalAmount / safeQty),
            code_content: isPhysical ? t('checkoutModal.successPackingStatus') : codeList.join('\n'),
            code_items: codeList,
            deliveredCodes: codeList,
            status: isPhysical ? 'pending' : 'completed',
            order_type: isPhysical ? 'physical' : 'digital',
            shipping_name: isPhysical ? shippingName.trim() : undefined,
            shipping_phone: isPhysical ? shippingPhone.trim() : undefined,
            shipping_address: isPhysical ? shippingAddress.trim() : undefined,
            shipping_note: isPhysical ? shippingNote.trim() : undefined,
            shipping_fee: isPhysical ? finalShippingFee : 0,
            carrier: isPhysical ? selectedCarrier : undefined,
            carrier_name: isPhysical ? (CARRIERS[selectedCarrier]?.name || selectedCarrier) : undefined,
            tracking_code: '',
            created_at: new Date().toISOString(),
            createdAt: new Date().toISOString(),
            payment_method: 'vietqr',
          };
          if (isPhysical && paidOrderId) {
            const shipRes = await shippingService.requestServerWaybill(paidOrderId, {
              carrierCode: selectedCarrier,
              shipmentOpId: `shipop_qr_${paidOrderId}`,
            });
            if (shipRes.waybillCreated && shipRes.record?.trackingCode) {
              baseQrOrder.tracking_code = shipRes.record.trackingCode;
              setTrackingModalOrder(shipRes.record);
              setWaybillStatusState('CONFIRMED');
            } else {
              setTrackingModalOrder(shipRes.record || null);
              setWaybillStatusState(
                shipRes.code === 'CARRIER_TIMEOUT' ? 'TIMEOUT_UNVERIFIED' : 'AWAITING_WAYBILL'
              );
            }
          }
          setCompletedOrder(baseQrOrder);
        } else if (data.status === 'EXPIRED') {
          clearInterval(pollTimerRef.current);
          clearInterval(countdownTimerRef.current);
          setQrStatus('expired');
        }
      } catch {}
    }, 2500);
  };

  const handleUniversalQrPaidConfirmed = async (parentOrderId: string) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
    setQrStatus('paid');
    confetti({ particleCount: 90, spread: 70, origin: { y: 0.6 } });
    onShowToast(
      t('checkoutModal.qrSuccessTitle'),
      isPhysical ? t('checkoutModal.qrSuccessPhysicalDesc') : t('universalQrCheckout.proofPaidSuccess'),
      'success'
    );
    try {
      const token = user?.session_token || localStorage.getItem('pine_auth_token') || '';
      const headers: Record<string, string> = {};
      if (token) headers['Authorization'] = 'Bearer ' + token;
      const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(parentOrderId)}?t=${Date.now()}`, {
        headers,
      });
      const data: any = res.ok ? await res.json().catch(() => ({})) : {};
      const children = Array.isArray(data.child_orders) ? data.child_orders : [];
      const codeList = children.map((c: any) => c.delivered_code).filter(Boolean);
      const physicalChild = children.find((c: any) => c.product_type === 'physical') || children[0] || null;
      const resolvedPaidId = String(
        (isPhysical && physicalChild?.id) ||
          data?.parent_order?.parent_order_code ||
          data?.parent_order?.id ||
          parentOrderId
      );
      const resolvedPaidCode = String(
        (isPhysical && (physicalChild?.order_code || physicalChild?.id)) ||
          data?.parent_order?.parent_order_code ||
          data?.parent_order?.id ||
          parentOrderId
      );
      const completedPayload: any = {
        id: resolvedPaidId,
        orderCode: resolvedPaidCode,
        productId: effectiveTargetId,
        product_id: effectiveTargetId,
        productTitle: liveProduct?.title,
        product_title: liveProduct?.title,
        game_name: liveProduct?.game_name || 'Game',
        amount: Number(data?.parent_order?.total_amount || finalGrandTotal || totalPrice),
        quantity: safeQty,
        unit_price: Math.round(
          Number(data?.parent_order?.total_amount || finalGrandTotal || totalPrice) / Math.max(1, safeQty)
        ),
        code_content: isPhysical ? t('checkoutModal.successPackingStatus') : codeList.join('\n'),
        code_items: codeList,
        deliveredCodes: codeList,
        status: isPhysical ? 'pending' : 'completed',
        order_type: isPhysical ? 'physical' : 'digital',
        shipping_name: isPhysical ? shippingName.trim() : undefined,
        shipping_phone: isPhysical ? shippingPhone.trim() : undefined,
        shipping_address: isPhysical ? shippingAddress.trim() : undefined,
        shipping_note: isPhysical ? shippingNote.trim() : undefined,
        shipping_fee: isPhysical ? finalShippingFee : 0,
        carrier: isPhysical ? selectedCarrier : undefined,
        carrier_name: isPhysical ? (CARRIERS[selectedCarrier]?.name || selectedCarrier) : undefined,
        tracking_code: '',
        created_at: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        payment_method: 'universal_qr',
      };
      if (isPhysical && resolvedPaidId) {
        const shipRes = await shippingService.requestServerWaybill(resolvedPaidId, {
          carrierCode: selectedCarrier,
          shipmentOpId: `shipop_uqr_${resolvedPaidId}`,
        });
        if (shipRes.waybillCreated && shipRes.record?.trackingCode) {
          completedPayload.tracking_code = shipRes.record.trackingCode;
          setTrackingModalOrder(shipRes.record);
          setWaybillStatusState('CONFIRMED');
        } else {
          setTrackingModalOrder(shipRes.record || null);
          setWaybillStatusState(shipRes.code === 'CARRIER_TIMEOUT' ? 'TIMEOUT_UNVERIFIED' : 'AWAITING_WAYBILL');
        }
      }
      setCompletedOrder(completedPayload);
    } catch {
      setCompletedOrder({
        id: parentOrderId,
        orderCode: parentOrderId,
        productId: effectiveTargetId,
        product_id: effectiveTargetId,
        productTitle: liveProduct?.title,
        product_title: liveProduct?.title,
        game_name: liveProduct?.game_name || 'Game',
        amount: Number(finalGrandTotal || totalPrice),
        quantity: safeQty,
        unit_price: Math.round(Number(finalGrandTotal || totalPrice) / Math.max(1, safeQty)),
        code_content: isPhysical ? t('checkoutModal.successPackingStatus') : '',
        code_items: [],
        deliveredCodes: [],
        status: isPhysical ? 'pending' : 'completed',
        order_type: isPhysical ? 'physical' : 'digital',
        created_at: new Date().toISOString(),
        createdAt: new Date().toISOString(),
        payment_method: 'universal_qr',
      } as any);
    }
  };

  const handleCreateUniversalQrOrder = async () => {
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      onShowToast(t('checkoutModal.toastLoginRequiredTitle'), t('checkoutModal.toastLoginRequiredDesc'), 'info');
      return;
    }
    if (maxStock <= 0) {
      onShowToast(t('checkoutModal.toastOutOfStockTitle'), t('checkoutModal.toastOutOfStockDesc'), 'error');
      return;
    }
    if (selectedPlatformVoucher?.code) {
      setDirectGatewayErrorMsg(t('sellerAlipay.platformVoucherBlocked'));
      return;
    }
    if (isPhysical) {
      if (!shippingName.trim()) {
        onShowToast(t('checkoutModal.toastMissingNameTitle'), t('checkoutModal.toastMissingNameDesc'), 'error');
        return;
      }
      const cleanPhone = shippingPhone.trim().replace(/\s+/g, '');
      if (!cleanPhone || !/^(0|\+84)[3|5|7|8|9][0-9]{8}$/.test(cleanPhone)) {
        onShowToast(t('checkoutModal.toastInvalidPhoneTitle'), t('checkoutModal.toastInvalidPhoneDesc'), 'error');
        return;
      }
      if (!shippingAddress.trim() || shippingAddress.trim().length < 6) {
        onShowToast(t('checkoutModal.toastMissingAddressTitle'), t('checkoutModal.toastMissingAddressDesc'), 'error');
        return;
      }
      saveShippingCache(shippingName.trim(), shippingPhone.trim(), shippingAddress.trim());
    }
    if (isRiskChecking || isRiskBlocked || isRiskHighUnacked) return;
    setCreatingUniversalQr(true);
    setDirectGatewayErrorMsg('');
    try {
      const token = user.session_token || localStorage.getItem('pine_auth_token') || '';
      const activeKey = idempotencyKey || generateSecureIdempotencyKey();
      if (!idempotencyKey) setIdempotencyKey(activeKey);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': activeKey,
      };
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: [
            {
              product_id: effectiveTargetId,
              quantity: safeQty,
              variant_id: selectedPackage?.id,
              variant_name: selectedPackage?.name,
            },
          ],
          voucher_code: selectedShopVoucher?.code || undefined,
          payment_preference: 'UNIVERSAL_QR',
          sponsored_attributions: getActiveSponsoredAttributions(),
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && sellerIdForLookup ? [sellerIdForLookup] : [],
          ...(isPhysical
            ? {
                shipping_name: shippingName.trim(),
                shipping_phone: shippingPhone.trim(),
                shipping_address: shippingAddress.trim(),
                shipping_note: shippingNote.trim(),
                shipping_carrier: selectedCarrier,
                shipping_fee: finalShippingFee,
              }
            : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const orderData: any = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setDirectGatewayErrorMsg(orderData.error || t('universalQrCheckout.connectionError'));
        return;
      }
      const primaryGroup = Array.isArray(orderData?.shop_groups) ? orderData.shop_groups[0] : null;
      const targetSellerId = String(primaryGroup?.payee_seller_id || primaryGroup?.seller_id || sellerIdForLookup || '').trim();
      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            gateway: 'UNIVERSAL_QR',
            seller_id: targetSellerId,
            gateway_id: selectedUniversalQrGatewayId || undefined,
          }),
          signal: AbortSignal.timeout(15000),
        }
      );
      const initData: any = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || !initData.intent_id) {
        setDirectGatewayErrorMsg(initData.error || t('universalQrCheckout.connectionError'));
        return;
      }
      setUniversalQrSession(initData as UniversalQrSessionData);
      const parsedExpMs = Date.parse(String(initData.expires_at || orderData.parent_order.expires_at || ''));
      const expiresAtMs = Number.isFinite(parsedExpMs) && parsedExpMs > Date.now()
        ? parsedExpMs
        : Date.now() + 15 * 60 * 1000;
      setQrSecondsLeft(Math.max(1, Math.floor((expiresAtMs - Date.now()) / 1000)));
      setQrStatus('waiting');
      startQrPolling(String(orderData.parent_order.id), expiresAtMs, true);
    } catch {
      setDirectGatewayErrorMsg(t('universalQrCheckout.connectionError'));
    } finally {
      setCreatingUniversalQr(false);
    }
  };

  const handleCreateDirectGatewayOrder = async (gateway: 'CRYPTO' | 'ALIPAY') => {
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      onShowToast(t('checkoutModal.toastLoginRequiredTitle'), t('checkoutModal.toastLoginRequiredDesc'), 'info');
      return;
    }
    if (maxStock <= 0) {
      onShowToast(t('checkoutModal.toastOutOfStockTitle'), t('checkoutModal.toastOutOfStockDesc'), 'error');
      return;
    }
    if (gateway === 'CRYPTO' && isCryptoBelowMin) {
      setDirectGatewayErrorMsg(
        t('sellerCrypto.minHint', { minVnd: formatCurrency(cryptoMinVnd), minUsd: storeCryptoMinUsd })
      );
      return;
    }
    if (gateway === 'ALIPAY' && isAlipayBelowMin) {
      setDirectGatewayErrorMsg(t('sellerAlipay.minHint', { minVnd: formatCurrency(alipayMinVnd) }));
      return;
    }
    if (selectedPlatformVoucher?.code) {
      setDirectGatewayErrorMsg(
        gateway === 'CRYPTO' ? t('sellerCrypto.platformVoucherBlocked') : t('sellerAlipay.platformVoucherBlocked')
      );
      return;
    }
    if (isPhysical) {
      if (!shippingName.trim()) {
        onShowToast(t('checkoutModal.toastMissingNameTitle'), t('checkoutModal.toastMissingNameDesc'), 'error');
        return;
      }
      const cleanPhone = shippingPhone.trim().replace(/\s+/g, '');
      if (!cleanPhone || !/^(0|\+84)[3|5|7|8|9][0-9]{8}$/.test(cleanPhone)) {
        onShowToast(t('checkoutModal.toastInvalidPhoneTitle'), t('checkoutModal.toastInvalidPhoneDesc'), 'error');
        return;
      }
      if (!shippingAddress.trim() || shippingAddress.trim().length < 6) {
        onShowToast(t('checkoutModal.toastMissingAddressTitle'), t('checkoutModal.toastMissingAddressDesc'), 'error');
        return;
      }
      saveShippingCache(shippingName.trim(), shippingPhone.trim(), shippingAddress.trim());
    }
    if (isRiskChecking) return;
    if (isRiskBlocked) {
      setDirectGatewayErrorMsg(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isRiskHighUnacked) {
      setDirectGatewayErrorMsg(t('shopRisk.highAckRequiredHint'));
      return;
    }
    setCreatingDirectGateway(gateway);
    setDirectGatewayErrorMsg('');
    try {
      const token = user.session_token || localStorage.getItem('pine_auth_token') || '';
      const activeKey = idempotencyKey || generateSecureIdempotencyKey();
      if (!idempotencyKey) setIdempotencyKey(activeKey);
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': activeKey,
      };
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: [
            {
              product_id: effectiveTargetId,
              quantity: safeQty,
              variant_id: selectedPackage?.id,
              variant_name: selectedPackage?.name,
            },
          ],
          voucher_code: selectedShopVoucher?.code || undefined,
          payment_preference: gateway,
          sponsored_attributions: getActiveSponsoredAttributions(),
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && sellerIdForLookup ? [sellerIdForLookup] : [],
          ...(isPhysical
            ? {
                shipping_name: shippingName.trim(),
                shipping_phone: shippingPhone.trim(),
                shipping_address: shippingAddress.trim(),
                shipping_note: shippingNote.trim(),
                shipping_carrier: selectedCarrier,
                shipping_fee: finalShippingFee,
              }
            : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const orderData: any = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setDirectGatewayErrorMsg(
          mapPlatformWalletErrorCode(
            orderData.code || orderData.error,
            t,
            orderData.error ||
              (gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'))
          )
        );
        return;
      }
      const primaryGroup = Array.isArray(orderData?.shop_groups) ? orderData.shop_groups[0] : null;
      const targetSellerId = String(
        primaryGroup?.payee_seller_id || primaryGroup?.seller_id || sellerIdForLookup || ''
      ).trim();
      const returnParam = gateway === 'CRYPTO' ? 'crypto' : 'alipay';
      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            gateway,
            seller_id: targetSellerId,
            pay_currency: gateway === 'CRYPTO' ? selectedCryptoCurrency : undefined,
            redirect_url: `${window.location.origin}/?gateway_return=${returnParam}&order_id=${encodeURIComponent(
              orderData.parent_order.id
            )}&seller_id=${encodeURIComponent(targetSellerId)}`,
          }),
          signal: AbortSignal.timeout(15000),
        }
      );
      const initData: any = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || (!initData.pay_url && !initData.qr_code_url && !initData.pay_address)) {
        setDirectGatewayErrorMsg(
          initData.error ||
            (gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError'))
        );
        return;
      }
      const rawQrUrl = String(initData.qr_code_url || '').trim();
      const isQrImg =
        /^data:image\//i.test(rawQrUrl) || /\.(png|svg|webp|jpg|jpeg)(\?|$)/i.test(rawQrUrl);
      const qrPayloadSource = String(
        initData.pay_address || (!isQrImg && rawQrUrl) || initData.pay_url || ''
      ).trim();
      let localQr: string | null = null;
      if (qrPayloadSource) {
        try {
          localQr = await QRCode.toDataURL(qrPayloadSource, {
            width: 220,
            margin: 1,
            color: { dark: '#0b0d19', light: '#ffffff' },
          });
        } catch {}
      }
      const defaultTtlMs = gateway === 'CRYPTO' ? 30 * 60 * 1000 : 15 * 60 * 1000;
      const rawExp = initData.expires_at || orderData.parent_order?.expires_at;
      const expiresAtMs = rawExp ? new Date(rawExp).getTime() : Date.now() + defaultTtlMs;
      setQrSecondsLeft(Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000)));
      setQrStatus('waiting');
      setDirectGatewaySession({
        gateway,
        parentId: orderData.parent_order.id,
        provider: String(initData.provider || gateway),
        payUrl: initData.pay_url || null,
        qrCodeUrl: isQrImg ? rawQrUrl : null,
        localQrDataUrl: localQr,
        deeplink: initData.deeplink || null,
        payAddress: initData.pay_address || null,
        payAmountCrypto: initData.pay_amount_crypto ?? null,
        payCurrency: initData.pay_currency || selectedCryptoCurrency,
        amountVnd: Number(initData.amount_vnd || orderData.parent_order.total_amount || momoPayableAmount),
        amountForeign: initData.amount_foreign ?? null,
        amountMinor: initData.amount_minor ?? null,
        currencyForeign: initData.currency_foreign || (gateway === 'CRYPTO' ? 'USD' : 'CNY'),
        fxRate: initData.fx_rate ? Number(initData.fx_rate) : null,
        expiresAtMs,
        fallbackMethods: Array.isArray(initData.fallback_methods)
          ? initData.fallback_methods
          : platformWalletEnabled
            ? ['CORE']
            : [],
        sellerId: String(primaryGroup?.seller_id || sellerIdForLookup || '').trim() || undefined,
        payeeSellerId: primaryGroup?.payee_seller_id ? String(primaryGroup.payee_seller_id) : undefined,
        payeeSellerName: primaryGroup?.payee_seller_name ? String(primaryGroup.payee_seller_name) : undefined,
        displaySellerName: primaryGroup?.display_seller_name ? String(primaryGroup.display_seller_name) : undefined,
        affiliateSettlementMode: primaryGroup?.affiliate_settlement_mode
          ? String(primaryGroup.affiliate_settlement_mode)
          : undefined,
      });
      startQrPolling(orderData.parent_order.id, expiresAtMs, true);
    } catch {
      setDirectGatewayErrorMsg(
        gateway === 'CRYPTO' ? t('sellerCrypto.connectionError') : t('sellerAlipay.connectionError')
      );
    } finally {
      setCreatingDirectGateway(null);
    }
  };

  const handleCreateMomoOrder = async () => {
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      onShowToast(t('checkoutModal.toastLoginRequiredTitle'), t('checkoutModal.toastLoginRequiredDesc'), 'info');
      return;
    }
    if (maxStock <= 0) {
      onShowToast(t('checkoutModal.toastOutOfStockTitle'), t('checkoutModal.toastOutOfStockDesc'), 'error');
      return;
    }
    if (isMomoBelowMin) {
      setMomoErrorMsg(t('sellerMomo.momoMinAmountHint'));
      return;
    }
    if (selectedPlatformVoucher?.code) {
      setMomoErrorMsg(t('sellerMomo.platformVoucherBlockedNote'));
      return;
    }
    if (isPhysical) {
      if (!shippingName.trim()) {
        onShowToast(t('checkoutModal.toastMissingNameTitle'), t('checkoutModal.toastMissingNameDesc'), 'error');
        return;
      }
      const cleanPhone = shippingPhone.trim().replace(/\s+/g, '');
      if (!cleanPhone || !/^(0|\+84)[3|5|7|8|9][0-9]{8}$/.test(cleanPhone)) {
        onShowToast(t('checkoutModal.toastInvalidPhoneTitle'), t('checkoutModal.toastInvalidPhoneDesc'), 'error');
        return;
      }
      if (!shippingAddress.trim() || shippingAddress.trim().length < 6) {
        onShowToast(t('checkoutModal.toastMissingAddressTitle'), t('checkoutModal.toastMissingAddressDesc'), 'error');
        return;
      }
      saveShippingCache(shippingName.trim(), shippingPhone.trim(), shippingAddress.trim());
    }
    if (isRiskChecking) return;
    if (isRiskBlocked) {
      setMomoErrorMsg(t('shopRisk.blockedGenericDesc'));
      return;
    }
    if (isRiskHighUnacked) {
      setMomoErrorMsg(t('shopRisk.highAckRequiredHint'));
      return;
    }
    setCreatingMomo(true);
    setMomoErrorMsg('');
    try {
      const token = user.session_token || localStorage.getItem('pine_auth_token') || '';
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'Idempotency-Key': idempotencyKey,
      };
      const orderRes = await fetch('/api/seller-orders/multi', {
        method: 'POST',
        headers,
        body: JSON.stringify({
          items: [
            {
              product_id: effectiveTargetId,
              quantity: safeQty,
              variant_id: selectedPackage?.id,
              variant_name: selectedPackage?.name,
            },
          ],
          voucher_code: selectedShopVoucher?.code || undefined,
          payment_preference: 'MOMO',
          sponsored_attributions: getActiveSponsoredAttributions(),
          acknowledge_high_risk: riskAckChecked,
          risk_acknowledged_seller_ids: riskAckChecked && sellerIdForLookup ? [sellerIdForLookup] : [],
          ...(isPhysical
            ? {
                shipping_name: shippingName.trim(),
                shipping_phone: shippingPhone.trim(),
                shipping_address: shippingAddress.trim(),
                shipping_note: shippingNote.trim(),
                shipping_carrier: selectedCarrier,
                shipping_fee: finalShippingFee,
              }
            : {}),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const orderData = await orderRes.json().catch(() => ({}));
      if (!orderRes.ok || !orderData.success || !orderData?.parent_order?.id) {
        setMomoErrorMsg(
          mapPlatformWalletErrorCode(
            orderData.code || orderData.error,
            t,
            orderData.error || t('sellerMomo.connectionError')
          )
        );
        return;
      }
      const primaryGroup = Array.isArray(orderData?.shop_groups) ? orderData.shop_groups[0] : null;
      const targetSellerId = String(
        primaryGroup?.payee_seller_id || primaryGroup?.seller_id || sellerIdForLookup || ''
      ).trim();
      const initRes = await fetch(
        `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/gateway-init`,
        {
          method: 'POST',
          headers,
          body: JSON.stringify({
            gateway: 'MOMO',
            seller_id: targetSellerId,
            redirect_url: `${window.location.origin}/?gateway_return=momo&order_id=${encodeURIComponent(
              orderData.parent_order.id
            )}&seller_id=${encodeURIComponent(targetSellerId)}`,
          }),
          signal: AbortSignal.timeout(15000),
        }
      );
      const initData = await initRes.json().catch(() => ({}));
      if (!initRes.ok || !initData.success || !initData.pay_url) {
        setMomoErrorMsg(initData.error || t('sellerMomo.momoFallbackHint'));
        return;
      }
      const expiresAtMs = orderData.parent_order?.expires_at
        ? new Date(orderData.parent_order.expires_at).getTime()
        : Date.now() + 15 * 60 * 1000;
      setMomoSession({
        parentId: orderData.parent_order.id,
        orderRef: initData.order_ref,
        amount: Number(initData.amount_vnd || orderData.parent_order.total_amount || momoPayableAmount),
        payUrl: initData.pay_url,
        qrCodeUrl: initData.qr_code_url || null,
        fallbackMethods: Array.isArray(initData.fallback_methods) ? initData.fallback_methods : ['CORE'],
        sellerId: String(primaryGroup?.seller_id || sellerIdForLookup || '').trim() || undefined,
        payeeSellerId: primaryGroup?.payee_seller_id ? String(primaryGroup.payee_seller_id) : undefined,
        payeeSellerName: primaryGroup?.payee_seller_name ? String(primaryGroup.payee_seller_name) : undefined,
        displaySellerName: primaryGroup?.display_seller_name ? String(primaryGroup.display_seller_name) : undefined,
        affiliateSettlementMode: primaryGroup?.affiliate_settlement_mode
          ? String(primaryGroup.affiliate_settlement_mode)
          : undefined,
      });
      startQrPolling(orderData.parent_order.id, expiresAtMs, true);
    } catch {
      setMomoErrorMsg(t('sellerMomo.connectionError'));
    } finally {
      setCreatingMomo(false);
    }
  };

  const handleCreateQrOrder = async () => {
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      onShowToast(t('checkoutModal.toastLoginRequiredTitle'), t('checkoutModal.toastLoginRequiredDesc'), 'info');
      return;
    }
    if (maxStock <= 0) {
      onShowToast(t('checkoutModal.toastOutOfStockTitle'), t('checkoutModal.toastOutOfStockDesc'), 'error');
      return;
    }

    // Validate required recipient details for physical orders before generating a live VietQR on server
    if (isPhysical) {
      if (!shippingName.trim()) {
        onShowToast(t('checkoutModal.toastMissingNameTitle'), t('checkoutModal.toastMissingNameDesc'), 'error');
        return;
      }
      const cleanPhone = shippingPhone.trim().replace(/\s+/g, '');
      if (!cleanPhone || !/^(0|\+84)[3|5|7|8|9][0-9]{8}$/.test(cleanPhone)) {
        onShowToast(t('checkoutModal.toastInvalidPhoneTitle'), t('checkoutModal.toastInvalidPhoneDesc'), 'error');
        return;
      }
      if (!shippingAddress.trim() || shippingAddress.trim().length < 6) {
        onShowToast(t('checkoutModal.toastMissingAddressTitle'), t('checkoutModal.toastMissingAddressDesc'), 'error');
        return;
      }
      saveShippingCache(shippingName.trim(), shippingPhone.trim(), shippingAddress.trim());
    }

    if (isRiskChecking) return;
    if (isSellerProduct) {
      if (isRiskBlocked) {
        setQrStatus('idle');
        onShowToast(t('checkoutModal.toastQrCreateErrorTitle'), t('shopRisk.blockedGenericDesc'), 'error');
        return;
      }
      if (isRiskHighUnacked) {
        setQrStatus('idle');
        onShowToast(t('checkoutModal.toastQrCreateErrorTitle'), t('shopRisk.highAckRequiredHint'), 'error');
        return;
      }
    }
    const freshQrIdemKey = generateSecureIdempotencyKey();
    setIdempotencyKey(freshQrIdemKey);
    setQrStatus('creating');
    try {
      const token = user.session_token || localStorage.getItem('pine_auth_token') || '';

      if (isSellerProduct) {
        const res = await fetch('/api/seller-orders/multi', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'Idempotency-Key': freshQrIdemKey,
          },
          body: JSON.stringify({
            items: [
              {
                product_id: effectiveTargetId,
                quantity: safeQty,
                variant_id: selectedPackage?.id,
                variant_name: selectedPackage?.name,
              },
            ],
            voucher_code: selectedShopVoucher?.code || undefined,
            payment_preference: 'QR',
            sponsored_attributions: getActiveSponsoredAttributions(),
            acknowledge_high_risk: riskAckChecked,
            risk_acknowledged_seller_ids: riskAckChecked && sellerIdForLookup ? [sellerIdForLookup] : [],
            ...(isPhysical
              ? {
                  shipping_name: shippingName.trim(),
                  shipping_phone: shippingPhone.trim(),
                  shipping_address: shippingAddress.trim(),
                  shipping_note: shippingNote.trim(),
                  shipping_carrier: selectedCarrier,
                  shipping_fee: finalShippingFee,
                }
              : {}),
          }),
        });
        const data = await res.json().catch(() => ({}));
        const grp = Array.isArray(data?.shop_groups) ? data.shop_groups[0] : null;
        if (!res.ok || !data.success || !grp?.qr_allowed || !grp?.qr_payload) {
          setQrStatus('idle');
          onShowToast(
            t('checkoutModal.toastQrCreateErrorTitle'),
            data.error || t('checkoutModal.sellerCoreOnlyNote'),
            'error'
          );
          return;
        }
        const expiresAtMs = data.parent_order?.expires_at
          ? new Date(data.parent_order.expires_at).getTime()
          : Date.now() + 15 * 60 * 1000;
        setQrOrder({
          id: data.parent_order.id,
          parentOrderCode: data.parent_order.parent_order_code,
          isSellerDirectQr: true,
          hasApiToken: Boolean(grp.has_api_token),
          qrPayload: grp.qr_payload,
          expiresAt: data.parent_order.expires_at,
          bankInfo: {
            bankName: grp.bank_name,
            accountNumber: grp.account_number,
            bankAccount: grp.bank_account,
            amount: grp.total_amount,
            content: grp.qr_content,
          },
          qrUrls: {},
          sellerId: grp.seller_id ? String(grp.seller_id) : sellerIdForLookup || undefined,
          payeeSellerId: grp.payee_seller_id ? String(grp.payee_seller_id) : undefined,
          payeeSellerName: grp.payee_seller_name ? String(grp.payee_seller_name) : undefined,
          displaySellerName: grp.display_seller_name ? String(grp.display_seller_name) : undefined,
          affiliateSettlementMode: grp.affiliate_settlement_mode ? String(grp.affiliate_settlement_mode) : undefined,
        });
        setQrStatus('waiting');
        setQrSecondsLeft(Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000)));
        startQrPolling(data.parent_order.id, expiresAtMs, true);
        return;
      }

      const res = await fetch('/api/orders/create-qr', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${token}`,
          'Idempotency-Key': freshQrIdemKey,
        },
        body: JSON.stringify({
          productId: effectiveTargetId,
          productTitle: liveProduct?.title,
          quantity: safeQty,
          expected_price: finalGrandTotal,
          idempotencyKey: freshQrIdemKey,
          voucherCode: selectedPlatformVoucher?.code || undefined,
          variantId: selectedPackage?.id,
          ...(isPhysical
            ? {
                orderType: 'physical',
                shippingName: shippingName.trim(),
                shippingPhone: shippingPhone.trim(),
                shippingAddress: shippingAddress.trim(),
                shippingNote: shippingNote.trim(),
                carrier: selectedCarrier,
                shippingFee: finalShippingFee,
                variantId: selectedPackage?.id,
              }
            : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) {
        setQrStatus('idle');
        onShowToast(t('checkoutModal.toastQrCreateErrorTitle'), data.message || t('checkoutModal.toastQrCreateErrorDesc'), 'error');
        return;
      }
      const orderData = data.order || {};
      orderData.qrUrls = {
        ...(data.qrUrls || {}),
        ...(orderData.qrUrls || {}),
      };
      console.log('[ProductCheckoutModal] create-qr API succeeded:', {
        topLevelQrUrls: data.qrUrls,
        orderQrUrls: orderData.qrUrls,
        bankInfo: orderData.bankInfo,
      });
      setQrOrder(orderData);
      setQrStatus('waiting');
      const expiresAtMs = data.order?.expiresAt ? new Date(data.order.expiresAt).getTime() : Date.now() + 15 * 60 * 1000;
      setQrSecondsLeft(Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000)));

      startQrPolling(data.order.id, expiresAtMs);
    } catch (err: any) {
      setQrStatus('idle');
      onShowToast(t('checkoutModal.toastConnectionErrorTitle'), err?.message || t('checkoutModal.toastConnectionErrorDesc'), 'error');
    }
  };

  const handleDecreaseQty = () => {
    if (isEscalating || maxStock <= 0) return;
    setQuantity((prev) => Math.max(1, prev - 1));
  };

  const handleIncreaseQty = () => {
    if (isEscalating || maxStock <= 0 || quantity >= maxStock) return;
    setQuantity((prev) => Math.min(maxStock, prev + 1));
  };

  const handleQtyInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (isEscalating) return;
    if (maxStock <= 0) {
      setQuantity(0);
      return;
    }
    const val = parseInt(e.target.value, 10);
    if (isNaN(val) || val < 1) {
      setQuantity(1);
    } else {
      setQuantity(Math.min(maxStock, val));
    }
  };

  const handlePayWithWallet = async () => {
    if (!user) {
      if (onOpenAuth) onOpenAuth();
      onShowToast(t('checkoutModal.toastLoginRequiredTitle'), t('checkoutModal.toastLoginRequiredDesc'), 'info');
      return;
    }

    if (user.session_token && typeof localStorage !== 'undefined' && !localStorage.getItem('pine_auth_token')) {
      localStorage.setItem('pine_auth_token', user.session_token);
    }

    if (!isPriceValid) {
      onShowToast(
        t('checkoutModal.updatingPriceTitle'),
        t('checkoutModal.toastUpdatingPriceDesc'),
        'info'
      );
      return;
    }

    if (!isBalanceEnough) {
      onShowToast(
        t('checkoutModal.insufficientBalanceTitle'),
        t('checkoutModal.toastInsufficientDesc', {
          needed: formatOrderMoney(finalGrandTotal),
          balance: formatOrderMoney(userBalance),
        }),
        'error'
      );
      return;
    }

    if (realStock <= 0) {
      onShowToast(t('checkoutModal.toastOutOfStockTitle'), t('checkoutModal.toastOutOfStockDesc'), 'error');
      return;
    }

    if (isRiskChecking) return;
    if (isRiskBlocked) {
      onShowToast(t('checkoutModal.toastFailedTitle'), t('shopRisk.blockedGenericDesc'), 'error');
      return;
    }
    if (isRiskHighUnacked) {
      onShowToast(t('checkoutModal.toastFailedTitle'), t('shopRisk.highAckRequiredHint'), 'info');
      return;
    }

    // Validate shipping details for physical items
    if (isPhysical) {
      if (!shippingName.trim()) {
        onShowToast(t('checkoutModal.toastMissingNameTitle'), t('checkoutModal.toastMissingNameDesc'), 'error');
        return;
      }
      const cleanPhone = shippingPhone.trim().replace(/\s+/g, '');
      if (!cleanPhone || !/^(0|\+84)[3|5|7|8|9][0-9]{8}$/.test(cleanPhone)) {
        onShowToast(t('checkoutModal.toastInvalidPhoneTitle'), t('checkoutModal.toastInvalidPhoneDesc'), 'error');
        return;
      }
      if (!shippingAddress.trim() || shippingAddress.trim().length < 6) {
        onShowToast(t('checkoutModal.toastMissingAddressTitle'), t('checkoutModal.toastMissingAddressDesc'), 'error');
        return;
      }
      saveShippingCache(shippingName.trim(), shippingPhone.trim(), shippingAddress.trim());
    }

    const activeKey = idempotencyKey || generateSecureIdempotencyKey();
    if (!idempotencyKey) setIdempotencyKey(activeKey);

    setIsProcessing(true);

    try {
      const carrierInfo = CARRIERS[selectedCarrier] || CARRIERS.GHTK;
      const expectedProductPrice = Math.max(0, totalPrice - voucherStacking.productDiscount);

      const executeSellerWalletCheckout = async (): Promise<{
        success: boolean;
        order?: OrderRecord;
        serverOrderId?: string;
        message?: string;
        newBalance?: number;
      }> => {
        const token =
          user.session_token ||
          (typeof localStorage !== 'undefined' ? localStorage.getItem('pine_auth_token') || '' : '');
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          'Idempotency-Key': activeKey,
        };
        const orderRes = await fetch('/api/seller-orders/multi', {
          method: 'POST',
          headers,
          body: JSON.stringify({
            items: [
              {
                product_id: effectiveTargetId,
                quantity: safeQty,
                variant_id: selectedPackage?.id,
                variant_name: selectedPackage?.name,
              },
            ],
            voucher_code: selectedShopVoucher?.code || undefined,
            platform_voucher_code: selectedPlatformVoucher?.code || undefined,
            payment_preference: 'CORE',
            sponsored_attributions: getActiveSponsoredAttributions(),
            acknowledge_high_risk: riskAckChecked,
            risk_acknowledged_seller_ids: riskAckChecked && sellerIdForLookup ? [sellerIdForLookup] : [],
            ...(isPhysical
              ? {
                  shipping_name: shippingName.trim(),
                  shipping_phone: shippingPhone.trim(),
                  shipping_address: shippingAddress.trim(),
                  shipping_note: shippingNote.trim(),
                  shipping_carrier: selectedCarrier,
                  shipping_fee: finalShippingFee,
                }
              : {}),
          }),
          signal: AbortSignal.timeout(15000),
        });
        const orderData: any = await orderRes.json().catch(() => ({}));
        if (!orderRes.ok || !orderData?.success || !orderData?.parent_order?.id) {
          return {
            success: false,
            message: orderData?.error || orderData?.message || t('checkoutModal.toastOrderGenericFailed'),
          };
        }

        const payRes = await fetch(
          `/api/seller-orders/multi/${encodeURIComponent(orderData.parent_order.id)}/pay-core`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            signal: AbortSignal.timeout(15000),
          }
        );
        const payData: any = await payRes.json().catch(() => ({}));
        if (!payRes.ok || !payData?.success) {
          dataService.refreshCurrentUserBalance().catch(() => {});
          return {
            success: false,
            message: payData?.error || payData?.message || t('checkoutModal.toastOrderGenericFailed'),
          };
        }

        const childOrders: any[] = Array.isArray(payData.child_orders) ? payData.child_orders : [];
        const deliveredCodes: string[] = childOrders.map((c: any) => c?.delivered_code).filter(Boolean);
        const primaryChildId = String(
          childOrders[0]?.child_order_id ||
            childOrders[0]?.id ||
            orderData?.child_orders?.[0]?.id ||
            ''
        ).trim();
        const displayOrderCode =
          childOrders[0]?.order_code ||
          orderData?.child_orders?.[0]?.order_code ||
          orderData.parent_order.parent_order_code ||
          orderData.parent_order.id;
        return {
          success: true,
          serverOrderId: primaryChildId || displayOrderCode,
          newBalance: typeof payData.new_balance === 'number' ? payData.new_balance : undefined,
          order: {
            id: displayOrderCode,
            product_id: effectiveTargetId,
            product_title: effectiveTitle,
            game_name: (liveProduct as any)?.game_name || 'Universal Mall',
            amount: Number(payData.total_paid ?? finalGrandTotal),
            quantity: safeQty,
            unit_price: safeQty > 0 ? Math.round(totalPrice / safeQty) : effectiveRegularPrice,
            code_content:
              deliveredCodes[0] || (isPhysical ? t('checkoutModal.successPackingStatus') : ''),
            code_items: deliveredCodes,
            status: isPhysical ? 'pending' : 'completed',
            created_at: new Date().toISOString(),
            payment_method: 'wallet',
            order_type: isPhysical ? 'physical' : 'digital',
            shipping_name: isPhysical ? shippingName.trim() : undefined,
            shipping_phone: isPhysical ? shippingPhone.trim() : undefined,
            shipping_address: isPhysical ? shippingAddress.trim() : undefined,
            shipping_note: isPhysical ? shippingNote.trim() : undefined,
            shipping_fee: isPhysical ? finalShippingFee : 0,
            carrier: isPhysical ? selectedCarrier : undefined,
            carrier_name: isPhysical ? carrierInfo.name : undefined,
            tracking_code: '',
            estimated_delivery: isPhysical ? carrierInfo.estimatedDelivery : undefined,
            variant_id: selectedPackage?.id,
            variant_name: selectedPackage?.name,
            voucher_code: [selectedPlatformVoucher?.code, selectedShopVoucher?.code]
              .filter(Boolean)
              .join(', '),
            voucher_discount: voucherStacking.productDiscount,
          },
        };
      };

      const orderPromise = isSellerProduct
        ? executeSellerWalletCheckout()
        : dataService.createOrder(effectiveTargetId, safeQty, activeKey, {
        expectedTotalPrice: expectedProductPrice,
        orderType: isPhysical ? 'physical' : 'digital',
        paymentMethod: 'wallet',
        productFallback: liveProduct || product,
        shippingInfo: isPhysical ? {
          name: shippingName.trim(),
          phone: shippingPhone.trim(),
          address: shippingAddress.trim(),
          note: shippingNote.trim(),
        } : undefined,
        variantInfo: selectedPackage ? {
          id: selectedPackage.id,
          name: selectedPackage.name,
        } : undefined,
        shippingFee: isPhysical ? finalShippingFee : 0,
        carrier: isPhysical ? selectedCarrier : undefined,
        carrierName: isPhysical ? carrierInfo.name : undefined,
        trackingCode: undefined,
        estimatedDelivery: isPhysical ? carrierInfo.estimatedDelivery : undefined,
        voucherCode: [selectedPlatformVoucher?.code, selectedShopVoucher?.code].filter(Boolean).join(', ') || undefined,
        voucherDiscount: voucherStacking.productDiscount,
      });
      const timeoutPromise = new Promise<{ success: boolean; message: string }>((_, reject) =>
        setTimeout(() => reject(new Error(t('checkoutModal.serverTimeoutError'))), 15000)
      );

      const res: any = await Promise.race([orderPromise, timeoutPromise]);
      setIsProcessing(false);

      if (res.code === 'PRICE_ESCALATED') {
        setPriceEscalatedDialog({
          isOpen: true,
          oldPrice: res.old_price || totalPrice,
          newPrice: res.new_price,
          message: res.message || t('checkoutModal.priceEscalatedFallbackMsg', { price: formatOrderMoney(res.new_price) }),
        });
        return;
      }

      if (res.success && res.order) {
        let confirmedWaybillCode = '';
        if (isPhysical) {
          const targetShipOrderId = String(res.serverOrderId || res.order.id || '').trim();
          res.order.carrier = selectedCarrier;
          res.order.carrier_name = carrierInfo.name;
          res.order.tracking_code = '';
          res.order.estimated_delivery = carrierInfo.estimatedDelivery;
          res.order.shipping_fee = finalShippingFee;
          res.order.voucher_code = [selectedPlatformVoucher?.code, selectedShopVoucher?.code].filter(Boolean).join(', ');
          res.order.voucher_discount = voucherStacking.productDiscount;

          const shipRes = await shippingService.requestServerWaybill(targetShipOrderId, {
            carrierCode: selectedCarrier,
            shipmentOpId: `shipop_${activeKey}`,
          });
          if (shipRes.waybillCreated && shipRes.record?.trackingCode) {
            confirmedWaybillCode = shipRes.record.trackingCode;
            res.order.tracking_code = confirmedWaybillCode;
            setTrackingModalOrder(shipRes.record);
            setWaybillStatusState('CONFIRMED');
          } else {
            setTrackingModalOrder(
              shipRes.record || {
                id: `SHIP-PENDING-${res.order.id}`,
                orderId: String(res.order.id),
                carrier: selectedCarrier,
                carrierName: carrierInfo.name,
                trackingCode: '',
                status: 'CREATED',
                statusText: t('shopeePhysical.awaitingWaybillBadge'),
                shippingFee: finalShippingFee,
                estimatedDelivery: carrierInfo.estimatedDelivery,
                recipientName: shippingName.trim(),
                recipientPhone: shippingPhone.trim(),
                recipientAddress: shippingAddress.trim(),
                shippingNote: shippingNote.trim(),
                senderName: 'Universal Mall Fulfillment',
                senderAddress: 'Universal Mall Warehouse',
                timeline: [],
                createdAt: new Date().toISOString(),
                updatedAt: new Date().toISOString(),
              }
            );
            setWaybillStatusState(
              shipRes.code === 'CARRIER_TIMEOUT' ? 'TIMEOUT_UNVERIFIED' : 'AWAITING_WAYBILL'
            );
          }
        }

        if (selectedPlatformVoucher?.code || selectedShopVoucher?.code) {
          voucherService.fetchVouchersFromApi({ includeShop: true }).catch(() => {});
        }

        const activeUser = currentUser || (typeof window !== 'undefined' ? dataService.getCurrentUser() : null);
        marketingService.recordRealOrder(effectiveTitle, effectiveTargetId, finalGrandTotal, 'store', activeUser, safeQty);

        // Instantly notify React app state of new balance
        if (activeUser) {
          const newBal = res?.newBalance !== undefined
            ? Number(res.newBalance)
            : (res.order as any)?.balance_after !== undefined
              ? Number((res.order as any).balance_after)
              : res?.remainingBalance !== undefined
                ? Number(res.remainingBalance)
                : Math.max(0, (activeUser.wallet_balance || 0) - finalGrandTotal);
          const updatedUser: UserProfile = {
            ...activeUser,
            wallet_balance: newBal,
          };
          dataService.saveCurrentUser(updatedUser);
          if (onUpdateUser) {
            onUpdateUser(updatedUser);
          }
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: updatedUser }));
            window.dispatchEvent(new CustomEvent('pine_wallet_updated', { detail: { newBalance: newBal } }));
          }
        }

        setCompletedOrder(res.order);
        confetti({
          particleCount: 80,
          spread: 80,
          origin: { y: 0.6 },
          colors: ['#6366F1', '#10B981', '#F59E0B'],
        });
        onShowToast(
          isPhysical ? t('checkoutModal.toastPhysicalOrderSuccessTitle') : t('checkoutModal.toastDigitalOrderSuccessTitle'),
          isPhysical
            ? confirmedWaybillCode
              ? t('checkoutModal.toastPhysicalOrderSuccessWithTracking', {
                  orderId: res.order.id,
                  trackingCode: confirmedWaybillCode,
                })
              : t('shopeePhysical.toastAwaitingWaybillDesc', { orderId: res.order.id })
            : t('checkoutModal.toastDigitalOrderSuccessDesc', { qty: safeQty }),
          'success'
        );
      } else {
        const resAny = res as any;
        if (
          (resAny.code === 'UNAUTHORIZED' ||
            resAny.code === 'SESSION_EXPIRED' ||
            (res.message &&
              (normalizeAsciiLower(res.message).includes('phien dang nhap') ||
                /session|unauthorized/i.test(res.message)))) &&
          onOpenAuth
        ) {
          onOpenAuth();
        }
        onShowToast(t('checkoutModal.toastFailedTitle'), res.message || t('checkoutModal.toastOrderGenericFailed'), 'error');
      }
    } catch (err: any) {
      setIsProcessing(false);
      onShowToast(t('checkoutModal.toastErrorTitle'), err?.message || t('checkoutModal.toastOrderGenericFailed'), 'error');
    }
  };

  const handleAcceptNewEscalatedPrice = async (newPrice: number) => {
    setPriceEscalatedDialog(null);
    if (selectedPackage) {
      selectedPackage.escalating_current_price = newPrice;
      selectedPackage.price = newPrice;
    }
    const newKey = generateSecureIdempotencyKey();
    setIdempotencyKey(newKey);
    setIsProcessing(true);

    try {
      const res: any = await dataService.createOrder(effectiveTargetId, 1, newKey, { expectedPrice: newPrice });
      setIsProcessing(false);
      if (res.success && res.order) {
        const activeUser = currentUser || (typeof window !== 'undefined' ? dataService.getCurrentUser() : null);
        marketingService.recordRealOrder(effectiveTitle, effectiveTargetId, newPrice, 'store', activeUser, 1);
        if (activeUser) {
          const newBal = res?.newBalance !== undefined
            ? Number(res.newBalance)
            : Math.max(0, (activeUser.wallet_balance || 0) - newPrice);
          const updatedUser: UserProfile = { ...activeUser, wallet_balance: newBal };
          dataService.saveCurrentUser(updatedUser);
          if (onUpdateUser) onUpdateUser(updatedUser);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('pine_user_updated', { detail: updatedUser }));
            window.dispatchEvent(new CustomEvent('pine_wallet_updated', { detail: { newBalance: newBal } }));
          }
        }
        setCompletedOrder(res.order);
        confetti({ particleCount: 80, spread: 80, origin: { y: 0.6 }, colors: ['#6366F1', '#10B981', '#F59E0B'] });
        onShowToast(
          t('checkoutModal.toastDigitalOrderSuccessTitle'),
          t('checkoutModal.toastDigitalOrderSuccessDesc', { qty: 1 }),
          'success'
        );
      } else if (res.code === 'PRICE_ESCALATED') {
        setPriceEscalatedDialog({
          isOpen: true,
          oldPrice: res.old_price || newPrice,
          newPrice: res.new_price,
          message: res.message,
        });
      } else {
        onShowToast(t('checkoutModal.toastFailedTitle'), res.message || t('checkoutModal.toastOrderGenericFailed'), 'error');
      }
    } catch (err: any) {
      setIsProcessing(false);
      onShowToast(t('checkoutModal.toastErrorTitle'), err?.message || t('checkoutModal.toastOrderGenericFailed'), 'error');
    }
  };

  const handleCopySingleCode = (code: string, idx: number) => {
    navigator.clipboard.writeText(code);
    marketingService.recordRealCopy(effectiveTitle || t('checkoutModal.defaultProductLabel'), '', 1, user);
    setCopiedCodeIdx(idx);
    onShowToast(t('checkoutModal.toastCopiedSingleCode'), code, 'success');
    setTimeout(() => setCopiedCodeIdx(null), 2000);
  };

  const handleCopyAllCodes = () => {
    if (!completedOrder) return;
    navigator.clipboard.writeText(completedOrder.code_content);
    marketingService.recordRealCopy(effectiveTitle || t('checkoutModal.defaultProductLabel'), '', safeQty, user);
    setCopiedAll(true);
    onShowToast(t('checkoutModal.toastCopiedAllCodes'), completedOrder.code_content, 'success');
    setTimeout(() => setCopiedAll(false), 2000);
  };

  const handleOpenTopup = () => {
    if (!platformWalletEnabled) {
      onShowToast(t('pw.pausedTitle'), t('pw.errPlatformWalletDisabled'), 'error');
      return;
    }
    onClose();
    if (onOpenWallet) {
      onOpenWallet();
    } else if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('pine_open_wallet_modal'));
    }
  };

  const deliveredLines = completedOrder
    ? (completedOrder.code_items && completedOrder.code_items.length > 0)
      ? completedOrder.code_items
      : completedOrder.code_content.split('\n').filter((l) => l.trim())
    : [];

  if (typeof document === 'undefined') return null;

  const rawCheckoutImg = resolveProductCoverImage(product, '/package-placeholder.svg');
  const checkoutCoverSrc = rawCheckoutImg.includes('test-game.webp') ? '/package-placeholder.svg' : rawCheckoutImg;
  const isCheckoutImgPlaceholder = checkoutCoverSrc.includes('package-placeholder.svg');

  return createPortal(
    <>
      {isProcessing && (
        <CyberLoader
          isOverlay={true}
          title={t('checkoutModal.processingTitle')}
          subText={isPhysical ? t('checkoutModal.processingPhysicalSub') : t('checkoutModal.processingDigitalSub')}
        />
      )}
      <AccessibleModalShell
        isOpen={Boolean(product)}
        onClose={onClose}
        labelledBy="checkout-modal-title"
        backdropTone="dark"
        containerClassName="items-end sm:items-center justify-center p-0 sm:p-4 animate-fade-in"
        panelClassName="w-full max-w-lg bg-white dark:bg-slate-900 border-t sm:border border-slate-200 dark:border-slate-800 rounded-t-[24px] sm:rounded-2xl overflow-hidden shadow-2xl animate-scale-in flex flex-col h-[92dvh] sm:h-auto max-h-[92dvh] sm:max-h-[90dvh]"
      >
        {/* Header */}
        <div className="p-3.5 sm:p-4 border-b border-slate-200 dark:border-slate-800 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md shrink-0 sticky top-0 z-20">
          <div className="w-12 h-1.5 bg-slate-300 dark:bg-slate-600/60 rounded-full mx-auto mb-2 sm:hidden shrink-0" />

          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0 flex-1">
              <div className="p-2 sm:p-2.5 rounded-xl bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/20 shrink-0">
                <CreditCard className="w-5 h-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1">
                <h1 id="checkout-modal-title" className="font-heading font-bold text-sm sm:text-base text-slate-900 dark:text-slate-100 truncate">
                  {t('checkout.title')}
                </h1>
                <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{effectiveTitle}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="p-2 sm:p-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-white border border-slate-200 dark:border-slate-700 cursor-pointer transition-all active:scale-90 flex items-center justify-center shrink-0"
              aria-label={t('checkoutModal.closeBtn')}
              title={t('checkoutModal.closeBtn')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-4 sm:p-5 space-y-4">
          {!user ? (
            /* Auth Required */
            <div className="py-6 text-center space-y-5 animate-scale-in">
              <div className="w-16 h-16 rounded-2xl bg-[#ee4d2d]/10 text-[#ee4d2d] flex items-center justify-center mx-auto border border-[#ee4d2d]/25 shadow-xs">
                <Lock className="w-8 h-8" aria-hidden="true" />
              </div>

              <div className="space-y-1.5">
                <div className="p-3 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/20 text-rose-700 dark:text-rose-300 text-xs font-semibold flex items-center justify-center gap-2 max-w-sm mx-auto">
                  {isPhysical ? (
                    <Truck className="w-4 h-4 text-[#00bfa5] shrink-0" aria-hidden="true" />
                  ) : (
                    <Sparkles className="w-4 h-4 text-[#ee4d2d] shrink-0 animate-pulse" aria-hidden="true" />
                  )}
                  <span>
                    {isPhysical
                      ? t('checkoutModal.loginPromoPhysical')
                      : t('checkoutModal.loginPromoDigital')}
                  </span>
                </div>

                <h3 className="font-heading font-extrabold text-xl text-slate-900 dark:text-slate-100">
                  {t('checkoutModal.loginRequiredTitle')}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 max-w-sm mx-auto leading-relaxed">
                  {isPhysical
                    ? t('checkoutModal.loginRequiredPhysicalDesc')
                    : t('checkoutModal.loginRequiredDigitalDesc')}
                </p>
              </div>

              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between text-left gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-lg bg-white dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                    <img
                      src={checkoutCoverSrc}
                      alt={product.game_name || product.title}
                      className={`w-full h-full ${isCheckoutImgPlaceholder ? 'object-contain p-1.5' : 'object-cover'}`}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        console.warn('[CheckoutImageError]', {
                          failedSrc: target.currentSrc || target.src,
                          productId: product.id,
                          cover_image_url: product.cover_image_url,
                        });
                        if (isPhysical && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                          target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                          return;
                        }
                        target.onerror = null;
                        target.className = 'w-full h-full object-contain p-1.5';
                        target.src = '/package-placeholder.svg';
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-heading font-bold text-xs text-slate-900 dark:text-slate-100 truncate max-w-[180px]">
                      {effectiveTitle}
                    </h4>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{displayCheckoutCategory}</span>
                  </div>
                </div>
                <span className="font-display font-extrabold text-sm text-[#ee4d2d] shrink-0">
                  {formatOrderMoney(effectiveRegularPrice)}
                </span>
              </div>

              <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    if (onOpenAuth) onOpenAuth();
                  }}
                  className="w-full sm:w-auto px-6 py-3 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs shadow-sm cursor-pointer flex items-center justify-center gap-2 transition-colors"
                >
                  <LogIn className="w-4 h-4" aria-hidden="true" />
                  <span>{t('checkoutModal.loginOrRegisterNow')}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="w-full sm:w-auto px-4 py-3 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer transition-colors"
                >
                  {t('checkoutModal.laterBtn')}
                </button>
              </div>
            </div>
          ) : completedOrder ? (
            /* Order Success View */
            <div className="text-center py-3 space-y-4 animate-scale-in">
              <div className="w-16 h-16 rounded-full bg-emerald-50 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-500/40 flex items-center justify-center mx-auto shadow-glow-emerald">
                {completedOrder.order_type === 'physical' ? (
                  <Truck className="w-8 h-8" />
                ) : (
                  <CheckCircle2 className="w-8 h-8" />
                )}
              </div>

              <div>
                <h3 className="font-heading font-extrabold text-xl text-foreground">
                  {completedOrder.order_type === 'physical'
                    ? t('checkoutModal.successPhysicalHeading')
                    : t('checkoutModal.successDigitalHeading')}
                </h3>
                <p className="text-xs text-muted-foreground mt-1">
                  {t('checkoutModal.orderCodeLabel')} <strong className="text-foreground font-mono">{completedOrder.id}</strong> • {completedOrder.order_type === 'physical' ? (
                    <span className="text-emerald-700 dark:text-emerald-400 font-semibold">{t('checkoutModal.successPackingStatus')}</span>
                  ) : (
                    <>{t('checkoutModal.successDeliveredQtyLabel')} <strong className="text-emerald-700 dark:text-emerald-400">{t('checkoutModal.successCodeUnit', { count: deliveredLines.length })}</strong></>
                  )}
                </p>
              </div>

              {completedOrder.order_type === 'physical' ? (
                /* Physical Shipping Summary Box */
                <div className="p-4 rounded-2xl bg-muted/70 border border-border space-y-3 text-left text-xs">
                  <div className="flex items-center gap-2 pb-2 border-b border-border/80">
                    <Truck className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
                    <span className="font-bold text-foreground">{t('checkoutModal.shippingSummaryTitle')}</span>
                  </div>

                  <div className="space-y-2">
                    <div className="flex items-start gap-2">
                      <User className="w-3.5 h-3.5 text-muted-foreground shrink-0 mt-0.5" />
                      <div>
                        <span className="text-muted-foreground">{t('checkoutModal.recipientLabel')}</span>
                        <strong className="text-foreground font-semibold">{completedOrder.shipping_name || user?.displayName || user?.username}</strong>
                        {completedOrder.shipping_phone && (
                          <span className="text-muted-foreground ml-2 font-mono">({completedOrder.shipping_phone})</span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-start gap-2">
                      <MapPin className="w-3.5 h-3.5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
                      <div>
                        <span className="text-muted-foreground">{t('checkoutModal.shippingAddressLabel')}</span>
                        <span className="text-foreground font-medium">{completedOrder.shipping_address || t('checkoutModal.standardAddressFallback')}</span>
                      </div>
                    </div>

                    {completedOrder.shipping_note && (
                      <div className="flex items-start gap-2">
                        <FileText className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                        <div>
                          <span className="text-muted-foreground">{t('checkoutModal.deliveryNoteLabel')}</span>
                          <span className="text-amber-800 dark:text-amber-300 italic">{completedOrder.shipping_note}</span>
                        </div>
                      </div>
                    )}

                    {/* Carrier & Server Waybill Status Card (Confirmed OR Honest Awaiting Waybill) */}
                    <div className={`p-3 rounded-xl bg-card border space-y-2.5 mt-2 ${completedOrder.tracking_code ? 'border-emerald-500/40' : 'border-amber-500/40'}`}>
                      <div className="grid grid-cols-4 gap-1 pb-2 border-b border-border/70 text-center">
                        {[
                          { label: t('shopeePhysical.stepPlaced'), active: true },
                          { label: t('shopeePhysical.stepPickup'), active: Boolean(completedOrder.tracking_code) },
                          { label: t('shopeePhysical.stepTransit'), active: false },
                          { label: t('shopeePhysical.stepDone'), active: false },
                        ].map((st, idx) => (
                          <div key={idx} className="flex flex-col items-center gap-1">
                            <span className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center ${st.active ? 'bg-[#ee4d2d] text-white' : 'bg-muted text-muted-foreground'}`}>
                              {idx + 1}
                            </span>
                            <span className={`text-[9px] leading-tight font-semibold ${st.active ? 'text-[#ee4d2d]' : 'text-muted-foreground'}`}>
                              {st.label}
                            </span>
                          </div>
                        ))}
                      </div>

                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5">
                          <span className="text-sm">
                            {completedOrder.carrier === 'GHN' ? '🚚' : completedOrder.carrier === 'VTP' ? '🛡️' : '⚡'}
                          </span>
                          <span className="font-bold text-xs text-foreground">
                            {completedOrder.carrier_name || completedOrder.carrier || 'GHTK Express'}
                          </span>
                        </div>
                        <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-500 bg-emerald-50 dark:bg-emerald-500/10 px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-500/20">
                          {getLocalizedCarrierEta(completedOrder.carrier, completedOrder.estimated_delivery)}
                        </span>
                      </div>

                      {completedOrder.tracking_code ? (
                        <div className="flex items-center justify-between bg-muted/60 p-2 rounded-lg">
                          <div className="space-y-0.5">
                            <div className="text-[10px] text-muted-foreground uppercase font-semibold">{t('shopeePhysical.trackingAutoLabel')}:</div>
                            <div className="font-mono font-bold text-xs sm:text-sm text-foreground tracking-wide">
                              {completedOrder.tracking_code}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(completedOrder.tracking_code || '');
                              onShowToast(t('shopeePhysical.copiedToast'), completedOrder.tracking_code, 'success');
                            }}
                            className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground hover:text-foreground transition-colors cursor-pointer"
                            title={t('shopeePhysical.copyBtn')}
                          >
                            <Copy className="w-4 h-4" />
                          </button>
                        </div>
                      ) : (
                        <div className="p-2.5 rounded-lg bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                              <Clock className="w-3.5 h-3.5 shrink-0" />
                              {t('shopeePhysical.awaitingWaybillBadge')}
                            </span>
                          </div>
                          <p className="text-[11px] text-amber-800/90 dark:text-amber-300/90 leading-snug">
                            {waybillStatusState === 'TIMEOUT_UNVERIFIED'
                              ? t('shopeePhysical.waybillTimeoutDesc')
                              : t('shopeePhysical.awaitingWaybillDesc')}
                          </p>
                          <button
                            type="button"
                            disabled={isRecheckingWaybill}
                            onClick={async () => {
                              if (!completedOrder?.id) return;
                              setIsRecheckingWaybill(true);
                              try {
                                const stateRes = await shippingService.fetchOrderShipmentState(completedOrder.id);
                                if (stateRes.hasConfirmedWaybill && stateRes.record?.trackingCode) {
                                  const confirmed = stateRes.record.trackingCode;
                                  setCompletedOrder((prev) =>
                                    prev ? { ...prev, tracking_code: confirmed } : prev
                                  );
                                  setTrackingModalOrder(stateRes.record);
                                  setWaybillStatusState('CONFIRMED');
                                } else {
                                  setWaybillStatusState(stateRes.waybillState || 'AWAITING_WAYBILL');
                                }
                              } finally {
                                setIsRecheckingWaybill(false);
                              }
                            }}
                            className="w-full py-1.5 px-2.5 rounded-lg bg-amber-600/15 hover:bg-amber-600/25 text-amber-900 dark:text-amber-200 font-semibold text-[11px] transition-colors flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <RefreshCw className={`w-3 h-3 ${isRecheckingWaybill ? 'animate-spin' : ''}`} />
                            <span>
                              {isRecheckingWaybill
                                ? t('shopeePhysical.recheckingWaybillBtn')
                                : t('shopeePhysical.recheckWaybillBtn')}
                            </span>
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setIsTrackingModalOpen(true);
                        }}
                        className="w-full py-2 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs transition-colors flex items-center justify-center gap-1.5 shadow-sm cursor-pointer"
                      >
                        <Truck className="w-3.5 h-3.5" />
                        <span>{t('shopeePhysical.liveTrackingBtn')}</span>
                      </button>
                    </div>

                    {completedOrder.voucher_code && (
                      <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-between text-[11px]">
                        <span className="text-[#ee4d2d] font-semibold flex items-center gap-1">
                          <Ticket className="w-3.5 h-3.5" /> Voucher: {completedOrder.voucher_code}
                        </span>
                        <span className="text-[#ee4d2d] font-bold">
                          {t('checkoutModal.savedAmountPrefix')} -{formatCurrency(completedOrder.voucher_discount || 0)}
                        </span>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-border/80 text-[11px]">
                      <span className="text-muted-foreground">{t('checkoutModal.courierFeeLabel')}</span>
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {completedOrder.shipping_fee === 0 ? t('checkoutModal.freeNationwideLabel') : formatCurrency(completedOrder.shipping_fee)}
                      </span>
                    </div>

                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">{t('checkoutModal.totalPaidLabel')}</span>
                      <span className="font-bold font-mono text-[#ee4d2d] text-sm">
                        {formatCurrency(completedOrder.amount)}
                      </span>
                    </div>
                  </div>
                </div>
              ) : (
                /* Code List Box */
                <div className="p-3 sm:p-4 rounded-2xl bg-slate-50 dark:bg-muted/70 border border-slate-200 dark:border-border space-y-2.5 text-left">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-slate-600 dark:text-muted-foreground font-semibold">
                      {t('checkoutModal.deliveredCodeListTitle')}
                    </span>
                    {deliveredLines.length > 1 && (
                      <button
                        type="button"
                        onClick={handleCopyAllCodes}
                        className="px-2.5 py-1 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-bold transition-all cursor-pointer flex items-center gap-1"
                      >
                        {copiedAll ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                        <span>{copiedAll ? t('checkoutModal.copiedAllBtn') : t('checkoutModal.copyAllBtn')}</span>
                      </button>
                    )}
                  </div>

                  <div className="space-y-2 sm:max-h-48 sm:overflow-y-auto pr-1">
                    {deliveredLines.map((codeItem: string, idx: number) => (
                      <div
                        key={idx}
                        className="flex items-center justify-between gap-2 bg-white dark:bg-card p-2.5 sm:p-3 rounded-xl border border-slate-200 dark:border-border"
                      >
                        <div className="min-w-0 flex-1">
                          {deliveredLines.length > 1 && (
                            <span className="text-[10px] text-slate-500 dark:text-muted-foreground font-mono block">#{idx + 1}</span>
                          )}
                          <span className="font-mono font-bold text-xs sm:text-sm text-[#ee4d2d] dark:text-orange-300 break-all block">
                            {codeItem}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleCopySingleCode(codeItem, idx)}
                          className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold transition-all cursor-pointer shrink-0"
                        >
                          {copiedCodeIdx === idx ? (
                            <>
                              <Check className="w-3 h-3" />
                              <span className="hidden xs:inline">{t('checkoutModal.copiedShort')}</span>
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3" />
                              <span className="hidden xs:inline">{t('checkoutModal.copyShort')}</span>
                            </>
                          )}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Guide link if configured */}
              <GuideLinksBanner
                guideLinks={liveProduct.guide_links}
                guideUrl={liveProduct.guide_url}
                guideText={liveProduct.guide_text}
                showGuide={liveProduct.show_guide_link !== false}
                theme="indigo"
              />

              <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-center gap-2">
                <ShieldCheck className="w-4 h-4 shrink-0" />
                <span>{completedOrder.order_type === 'physical' ? t('shopeePhysical.orderSavedWarranty') : t('checkoutModal.orderSavedWarranty')}</span>
              </div>

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs shadow-sm cursor-pointer transition-colors"
              >
                {t('checkoutModal.finishClose')}
              </button>
            </div>
          ) : (
            /* Checkout Form */
            <div className="space-y-4">
              {/* Product Summary */}
              <div className="p-3.5 rounded-xl bg-[#fafafa] dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-12 h-12 rounded-lg bg-white dark:bg-slate-800 overflow-hidden border border-slate-200 dark:border-slate-700 shrink-0">
                    <img
                      src={checkoutCoverSrc}
                      alt={product.game_name || product.title}
                      className={`w-full h-full ${isCheckoutImgPlaceholder ? 'object-contain p-1.5' : 'object-cover'}`}
                      referrerPolicy="no-referrer"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        console.warn('[CheckoutImageError]', {
                          failedSrc: target.currentSrc || target.src,
                          productId: product.id,
                          cover_image_url: product.cover_image_url,
                        });
                        if (isPhysical && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                          target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                          return;
                        }
                        target.onerror = null;
                        target.className = 'w-full h-full object-contain p-1.5';
                        target.src = '/package-placeholder.svg';
                      }}
                    />
                  </div>
                  <div className="min-w-0">
                    <h4 className="font-heading font-bold text-sm text-slate-900 dark:text-slate-100 truncate max-w-[190px]">
                      {effectiveTitle}
                    </h4>
                    <span className="text-xs text-slate-500 dark:text-slate-400">{displayCheckoutCategory}</span>
                    {hasProductDistinctPayee && (
                      <div className="mt-1 inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300 max-w-full">
                        <ShieldCheck className="w-3 h-3 shrink-0" />
                        <span className="truncate">
                          {t('checkout.direct_supplier_payee', {
                            payee_seller_name: productPayeeSellerName || productPayeeSellerId,
                          })}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="flex items-center gap-1.5 justify-end">
                    {!isEscalating && isFirstPurchaseEligible && totalDiscountAmount > 0 && (
                      <span className="text-xs text-slate-500 dark:text-slate-400 line-through font-mono">
                        {formatOrderMoney(effectiveRegularPrice)}
                      </span>
                    )}
                    <span className="font-display font-extrabold text-base text-[#ee4d2d]">
                      {formatOrderMoney(isEscalating ? totalPrice : (isFirstPurchaseEligible ? firstItemActualPrice : effectiveRegularPrice))}
                    </span>
                  </div>
                  {isEscalating ? (
                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 uppercase tracking-wider">
                      ⚡ {t('productDetailModal.escalatingPrice', { step: formatOrderMoney(escalatingData.step) })}
                    </span>
                  ) : isFirstPurchaseEligible ? (
                    <span className="inline-block mt-0.5 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-[#ffe97a] text-[#ee4d2d] uppercase tracking-wider">
                      {t('checkoutModal.firstOrderDealBadge')}
                    </span>
                  ) : null}
                  <span className={`text-[10px] font-semibold flex items-center gap-1 justify-end font-sans mt-0.5 ${checkoutDisplayStock > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {checkoutDisplayStock > 0 ? (
                      <>
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                        <span>{isPhysical ? t('shopeePhysical.nationwideShip') : t('shopeePhysical.instant0s')}</span>
                      </>
                    ) : (
                      t('shopeePhysical.outOfStock')
                    )}
                  </span>
                </div>
              </div>

              {/* Quantity Selector */}
              {isEscalating ? (
                <div className="space-y-2">
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300/70 dark:border-amber-500/30 flex items-center justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-1.5 text-xs font-bold text-amber-800 dark:text-amber-300">
                        <Zap className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400" />
                        <span>{t('checkoutModal.escalatingModeTitle')}</span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-muted-foreground mt-0.5">
                        {t('checkoutModal.fixedOneItemHint')}
                      </p>
                    </div>
                    <span className="font-mono font-bold text-xs text-slate-900 dark:text-foreground px-3 py-1 bg-white dark:bg-muted rounded-lg border border-amber-200 dark:border-border shrink-0">
                      {t('productDetailModal.onePackage')}
                    </span>
                  </div>

                  <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-border/80 space-y-2 text-xs">
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-muted-foreground">{t('checkoutModal.yourPurchaseTurn')}</span>
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                        #{Number(escalatingData.completed_count) + 1}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-slate-600 dark:text-muted-foreground">{t('checkoutModal.completedPurchases')}</span>
                      <span className="font-mono font-bold text-slate-900 dark:text-foreground">
                        {escalatingData.completed_count}
                      </span>
                    </div>

                    {/* Visual 3-turn pricing ladder */}
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1.5">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-amber-700 dark:text-amber-400 font-bold flex items-center gap-1">
                          <TrendingUp className="w-3.5 h-3.5" />
                          {t('checkoutModal.priceLadderHeading')}
                        </span>
                        <span className="text-[#ee4d2d] font-mono font-bold text-[10px]">
                          +{formatOrderMoney(escalatingData.step)}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5 text-center">
                        <div className="p-1.5 rounded-lg bg-amber-100/80 dark:bg-amber-500/20 border border-amber-400/70 dark:border-amber-500/50">
                          <span className="text-[9px] text-amber-900 dark:text-amber-300 font-bold uppercase block">
                            {t('productDetailModal.escalatingTurn', { turn: Number(escalatingData.completed_count) + 1 })}
                          </span>
                          <span className="font-mono font-black text-xs text-[#ee4d2d] dark:text-amber-400 block mt-0.5">
                            {formatOrderMoney(totalPrice)}
                          </span>
                          <span className="text-[8px] text-emerald-700 dark:text-emerald-400 font-semibold block">{t('checkoutModal.thisUnitPrice')}</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-white dark:bg-muted/40 border border-slate-200 dark:border-border">
                          <span className="text-[9px] text-slate-600 dark:text-muted-foreground font-bold uppercase block">
                            #{Number(escalatingData.completed_count) + 2}
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-foreground block mt-0.5">
                            {formatOrderMoney(
                              escalatingData.max_price && (totalPrice + escalatingData.step) > escalatingData.max_price
                                ? escalatingData.max_price
                                : totalPrice + escalatingData.step
                            )}
                          </span>
                          <span className="text-[8px] text-slate-500 dark:text-muted-foreground block">{t('checkoutModal.nextTurn')}</span>
                        </div>
                        <div className="p-1.5 rounded-lg bg-white/70 dark:bg-muted/20 border border-slate-200/80 dark:border-border/60">
                          <span className="text-[9px] text-slate-600 dark:text-muted-foreground font-bold uppercase block">
                            #{Number(escalatingData.completed_count) + 3}
                          </span>
                          <span className="font-mono font-bold text-xs text-slate-900 dark:text-foreground block mt-0.5">
                            {formatOrderMoney(
                              escalatingData.max_price && (totalPrice + (escalatingData.step * 2)) > escalatingData.max_price
                                ? escalatingData.max_price
                                : totalPrice + (escalatingData.step * 2)
                            )}
                          </span>
                          <span className="text-[8px] text-slate-500 dark:text-muted-foreground block">{t('checkoutModal.laterTurn')}</span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between pt-1 border-t border-slate-200 dark:border-slate-800">
                      <span className="text-slate-600 dark:text-muted-foreground">{t('checkoutModal.priceIncreaseAfter')}</span>
                      <span className="font-mono font-bold text-[#ee4d2d]">
                        +{formatOrderMoney(escalatingData.step)}
                      </span>
                    </div>
                    {escalatingData.max_price ? (
                      <div className="flex items-center justify-between pt-1 border-t border-slate-200/70 dark:border-slate-800/60 text-[11px] text-slate-600 dark:text-muted-foreground">
                        <span>{t('checkoutModal.maxPriceCap')}</span>
                        <span className="font-mono text-slate-800 dark:text-slate-300">{formatOrderMoney(escalatingData.max_price)}</span>
                      </div>
                    ) : null}
                  </div>
                </div>
              ) : (
                <div className="p-3.5 rounded-2xl bg-card border border-border flex items-center justify-between gap-3">
                  <div>
                    <span className="text-xs font-bold text-foreground block">{t('checkoutModal.buyQuantityLabel')}</span>
                    {maxStock <= 0 && (
                      <span className="text-[10px] font-medium block text-rose-700 dark:text-rose-400 font-bold">
                        {t('shopeePhysical.outOfStock')}
                      </span>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDecreaseQty}
                      disabled={safeQty <= 1 || maxStock <= 0}
                      className="w-8 h-8 rounded-xl bg-muted hover:bg-muted/80 text-foreground flex items-center justify-center font-bold text-sm disabled:opacity-40 transition-all cursor-pointer"
                      aria-label={t('checkoutModal.decreaseQtyAria')}
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <input
                      type="number"
                      min={maxStock <= 0 ? 0 : 1}
                      max={maxStock}
                      value={safeQty}
                      disabled={maxStock <= 0}
                      onChange={handleQtyInputChange}
                      className="w-14 h-9 text-center font-black font-mono text-sm bg-white text-slate-950 border-2 border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-primary shadow-sm selection:bg-indigo-100 disabled:opacity-50"
                    />
                    <button
                      type="button"
                      onClick={handleIncreaseQty}
                      disabled={safeQty >= maxStock || maxStock <= 0}
                      className="w-8 h-8 rounded-xl bg-muted hover:bg-muted/80 text-foreground flex items-center justify-center font-bold text-sm disabled:opacity-40 transition-all cursor-pointer"
                      aria-label={t('checkoutModal.increaseQtyAria')}
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Shopee-Style Nationwide Shipping Address Section (Red-Blue Envelope Stripe + Autofill Form) */}
              {isPhysical && (
                <div className="rounded-2xl bg-card border border-border overflow-hidden shadow-xs animate-in fade-in">
                  {/* Signature Shopee Red-Blue Striped Address Divider */}
                  <div
                    aria-hidden="true"
                    className="h-1 w-full"
                    style={{
                      backgroundImage:
                        'repeating-linear-gradient(45deg, #6fa6d6, #6fa6d6 28px, transparent 0, transparent 36px, #f18d9b 0, #f18d9b 64px, transparent 0, transparent 72px)',
                    }}
                  />
                  <div className="p-4 space-y-3">
                    <div className="flex items-center justify-between pb-2 border-b border-border/80 flex-wrap gap-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="w-4 h-4 text-[#ee4d2d] shrink-0" />
                        <span className="text-xs font-extrabold text-[#ee4d2d] uppercase tracking-wider">
                          {t('shopeePhysical.addressHeader')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {currentUser && savedAddresses.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setShowAddressPicker(!showAddressPicker)}
                            className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#ee4d2d]/10 hover:bg-[#ee4d2d]/20 text-[#ee4d2d] text-[10px] font-bold border border-[#ee4d2d]/30 transition-all cursor-pointer"
                          >
                            <BookOpen className="w-3 h-3" />
                            <span>{t('shopeePhysical.addressBookBtn', { count: savedAddresses.length })}</span>
                          </button>
                        )}
                        <div className="inline-flex rounded-lg border border-border overflow-hidden text-[10px] font-bold">
                          <button
                            type="button"
                            onClick={() => setShippingAddressType('home')}
                            className={`px-2 py-0.5 cursor-pointer transition ${shippingAddressType === 'home' ? 'bg-[#ee4d2d] text-white' : 'bg-muted/40 text-muted-foreground hover:text-foreground'}`}
                          >
                            {t('shopeePhysical.addressTypeHome')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setShippingAddressType('office')}
                            className={`px-2 py-0.5 cursor-pointer transition ${shippingAddressType === 'office' ? 'bg-[#ee4d2d] text-white' : 'bg-muted/40 text-muted-foreground hover:text-foreground'}`}
                          >
                            {t('shopeePhysical.addressTypeOffice')}
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Address Book Dropdown Picker */}
                    {showAddressPicker && savedAddresses.length > 0 && (
                      <div className="p-3 rounded-xl bg-muted/70 border border-border space-y-2 animate-in fade-in">
                        <div className="flex items-center justify-between text-[11px] font-bold text-foreground">
                          <span className="flex items-center gap-1.5">
                            <BookOpen className="w-3.5 h-3.5 text-[#ee4d2d]" />
                            {t('shopeePhysical.addressSelectPrompt')}
                          </span>
                          <button
                            type="button"
                            onClick={() => setShowAddressPicker(false)}
                            className="text-[10px] text-muted-foreground hover:text-foreground cursor-pointer"
                          >
                            {t('shopeePhysical.closeBtn')}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-1.5 max-h-48 overflow-y-auto">
                          {savedAddresses.map((addr) => (
                            <button
                              key={addr.id}
                              type="button"
                              onClick={() => {
                                setShippingName(addr.recipient_name);
                                setShippingPhone(addr.phone_number);
                                setShippingAddress(addr.full_address || addr.detail_address);
                                setShowAddressPicker(false);
                              }}
                              className="w-full p-2.5 rounded-lg bg-card hover:bg-[#ee4d2d]/5 border border-border/80 hover:border-[#ee4d2d]/50 flex items-center justify-between gap-2 cursor-pointer transition-all text-left"
                            >
                              <div className="min-w-0 truncate">
                                <div className="text-xs font-bold text-foreground flex items-center gap-1.5">
                                  <span>{addr.recipient_name}</span>
                                  <span className="font-mono text-[11px] text-muted-foreground font-normal">({addr.phone_number})</span>
                                  {addr.is_default === 1 && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-[#ee4d2d]/10 text-[#ee4d2d] border border-[#ee4d2d]/30">
                                      {t('shopeePhysical.addressDefaultBadge')}
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-muted-foreground truncate" title={addr.full_address || addr.detail_address}>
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

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <div>
                        <label htmlFor="checkout-shipping-name" className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          {t('checkout.fullName')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-shipping-name"
                            name="full_name"
                            type="text"
                            autoComplete="name"
                            enterKeyHint="next"
                            required
                            value={shippingName}
                            onChange={(e) => setShippingName(e.target.value)}
                            placeholder={t('checkout.fullNamePlaceholder')}
                            className="w-full min-h-[42px] px-3 py-2 pl-8 rounded-xl bg-muted/40 border border-border text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-[#ee4d2d]"
                          />
                          <User className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>

                      <div>
                        <label htmlFor="checkout-shipping-phone" className="text-[11px] font-semibold text-muted-foreground block mb-1">
                          {t('checkout.phone')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                        </label>
                        <div className="relative">
                          <input
                            id="checkout-shipping-phone"
                            name="phone"
                            type="tel"
                            inputMode="tel"
                            autoComplete="tel"
                            enterKeyHint="next"
                            required
                            value={shippingPhone}
                            onChange={(e) => setShippingPhone(e.target.value)}
                            placeholder={t('checkout.phonePlaceholder')}
                            className="w-full min-h-[42px] px-3 py-2 pl-8 rounded-xl bg-muted/40 border border-border text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-[#ee4d2d]"
                          />
                          <Phone className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                        </div>
                      </div>
                    </div>

                    <div>
                      <label htmlFor="checkout-shipping-address" className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        {t('checkout.address')} <span className="text-rose-600 dark:text-rose-400" aria-hidden="true">*</span>
                      </label>
                      <div className="relative">
                        <textarea
                          id="checkout-shipping-address"
                          name="street_address"
                          rows={2}
                          autoComplete="street-address"
                          enterKeyHint="next"
                          required
                          value={shippingAddress}
                          onChange={(e) => setShippingAddress(e.target.value)}
                          placeholder={t('checkout.addressPlaceholder')}
                          className="w-full px-3 py-2 pl-8 rounded-xl bg-muted/40 border border-border text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-[#ee4d2d] resize-y"
                        />
                        <MapPin className="w-3.5 h-3.5 text-[#ee4d2d] absolute left-2.5 top-3 pointer-events-none" />
                      </div>
                    </div>

                    <div>
                      <label htmlFor="checkout-shipping-note" className="text-[11px] font-semibold text-muted-foreground block mb-1">
                        {t('shopeePhysical.sellerMessageLabel')}
                      </label>
                      <div className="relative">
                        <input
                          id="checkout-shipping-note"
                          name="delivery_note"
                          type="text"
                          enterKeyHint="done"
                          value={shippingNote}
                          onChange={(e) => setShippingNote(e.target.value)}
                          placeholder={t('shopeePhysical.sellerMessagePlaceholder')}
                          className="w-full min-h-[42px] px-3 py-2 pl-8 rounded-xl bg-muted/40 border border-border text-base sm:text-xs text-foreground placeholder:text-muted-foreground/60 focus:outline-none focus:border-[#ee4d2d]"
                        />
                        <FileText className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      </div>
                    </div>

                    {/* Automatic Shipping Carrier Selector (GHTK, GHN, Viettel Post) using <fieldset> + <legend> */}
                    <fieldset className="space-y-2 pt-1">
                      <legend className="w-full text-[11px] font-bold text-foreground flex items-center justify-between mb-1.5">
                        <span className="flex items-center gap-1.5">
                          <Truck className="w-3.5 h-3.5 text-[#00bfa5]" />
                          <span>{t('shopeePhysical.shippingMethodLegend')}</span>
                        </span>
                        <span className="text-[10px] text-[#00bfa5] font-bold">
                          ⚡ {t('shopeePhysical.shippingAutoApi')}
                        </span>
                      </legend>

                      {/* Shipping fee calculation inputs: Origin warehouse & Weight (#28) */}
                      <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <MapPin className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                          <span>
                            {t('shopeePhysical.shippingBasisOrigin')}:{' '}
                            <strong className="text-slate-900 dark:text-slate-100 font-semibold">{physicalShipFrom}</strong>
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
                          <Package className="w-3.5 h-3.5 text-[#00bfa5] shrink-0" aria-hidden="true" />
                          <span>
                            {t('shopeePhysical.shippingBasisWeight')}:{' '}
                            <strong className="text-slate-900 dark:text-slate-100 font-mono font-semibold">
                              {unitWeightGrams > 0
                                ? (safeQty > 1
                                    ? t('shopeePhysical.shippingWeightMulti', {
                                        unit: `${unitWeightGrams}g`,
                                        qty: safeQty,
                                        total: `${totalWeightGrams}g`,
                                      })
                                    : `${unitWeightGrams}g`)
                                : t('shopeePhysical.shippingWeightStandard')}
                            </strong>
                          </span>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                        {(['GHTK', 'GHN', 'VTP'] as CarrierCode[]).map((cCode) => {
                          const c = CARRIERS[cCode];
                          const isSelected = selectedCarrier === cCode;
                          const cFee = shippingService.calculateFee(cCode, shippingAddress);
                          return (
                            <button
                              key={cCode}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => setSelectedCarrier(cCode)}
                              className={`p-2.5 rounded-xl border text-left transition-all relative flex flex-col justify-between cursor-pointer ${
                                isSelected
                                  ? 'border-[#00bfa5] bg-[#00bfa5]/10 shadow-xs ring-1 ring-[#00bfa5]'
                                  : 'border-border/80 bg-muted/30 hover:border-[#00bfa5]/50'
                              }`}
                            >
                              <div className="flex items-center justify-between">
                                <span className="text-base">{c.logoIcon}</span>
                                <span className="font-mono text-[11px] font-bold text-foreground">
                                  {formatCurrency(cFee)}
                                </span>
                              </div>
                              <div className="mt-1">
                                <div className="font-bold text-xs text-foreground flex items-center gap-1">
                                  {c.shortName}
                                  {isSelected && <Check className="w-3 h-3 text-[#00bfa5] stroke-[3]" />}
                                </div>
                                <div className="text-[10px] text-muted-foreground truncate">
                                  {getLocalizedCarrierEta(cCode, c.estimatedDelivery)}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                      <p className="text-[10px] text-emerald-600 dark:text-emerald-400 flex items-center gap-1 font-medium">
                        <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                        <span>{t('shopeePhysical.shippingProtectionNote')}</span>
                      </p>
                    </fieldset>
                  </div>
                </div>
              )}

              {/* Shopee Voucher Stacking Trigger Card */}
              <button
                type="button"
                onClick={() => setIsCouponModalOpen(true)}
                className="w-full text-left p-3 rounded-2xl bg-gradient-to-r from-orange-500/10 via-amber-500/10 to-rose-500/10 border border-[#ee4d2d]/30 hover:border-[#ee4d2d]/60 cursor-pointer transition-all flex items-center justify-between group"
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-xl bg-[#ee4d2d] text-white flex items-center justify-center shrink-0 shadow-sm shadow-orange-500/30">
                    <Ticket className="w-4 h-4" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-xs font-bold text-foreground">{t('shopeePhysical.voucherSectionTitle')}</span>
                      {selectedPlatformVoucher && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#ee4d2d]/15 text-[#ee4d2d] border border-[#ee4d2d]/30">
                          ⚡ -{formatCurrency(voucherStacking.platformDiscount)}
                        </span>
                      )}
                      {selectedShopVoucher && (
                        <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                          🛍️ -{formatCurrency(voucherStacking.shopDiscount)}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground truncate">
                      {selectedPlatformVoucher || selectedShopVoucher
                        ? t('shopeePhysical.voucherAppliedDesc', { amount: formatCurrency(voucherStacking.totalSavings) })
                        : t('shopeePhysical.voucherSelectDesc')}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 text-xs text-[#ee4d2d] font-semibold shrink-0 group-hover:translate-x-0.5 transition-transform">
                  <span>{selectedPlatformVoucher || selectedShopVoucher ? t('shopeePhysical.voucherChangeBtn') : t('shopeePhysical.voucherChooseBtn')}</span>
                  <ChevronRight className="w-4 h-4" />
                </div>
              </button>

              {/* Shop Risk Warning / Blocking Banner */}
              {riskCheckFailed && <ShopRiskRetry onRetry={retryRiskCheck} />}
              {isSellerProduct && shopRisk && (isRiskBlocked || shopRisk.risk_tier !== 'SAFE') && (
                <ShopRiskBanner
                  risk={shopRisk}
                  shopName={(liveProduct as any)?.seller_name || (product as any)?.seller_name}
                  checked={riskAckChecked}
                  onToggleChecked={setRiskAckChecked}
                />
              )}

              {/* Hide the payment selector and all payment details when checkout is blocked. */}
              {!isRiskBlocked && !isRiskChecking && (<>
              {platformWalletEnabled && isSellerProduct && !sellerQrEligible && !sellerMomoEligible && !sellerCryptoEligible && !sellerAlipayEligible && storeUniversalQrGateways.length === 0 && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-300 flex items-center justify-between gap-2 flex-wrap">
                  <div className="flex items-center gap-2 min-w-0">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{t('checkoutModal.sellerCoreOnlyNote')}</span>
                  </div>
                </div>
              )}

              {(isQrAvailable || sellerMomoEligible || sellerCryptoEligible || sellerAlipayEligible || storeUniversalQrGateways.length > 0) && (() => {
                const methodCount =
                  (platformWalletEnabled ? 1 : 0) +
                  (isQrAvailable ? 1 : 0) +
                  (sellerMomoEligible ? 1 : 0) +
                  (sellerCryptoEligible ? 1 : 0) +
                  (sellerAlipayEligible ? 1 : 0) +
                  (storeUniversalQrGateways.length > 0 ? 1 : 0);
                const gridColsClass =
                  methodCount >= 4
                    ? 'grid-cols-2 sm:grid-cols-3'
                    : methodCount === 3
                      ? 'grid-cols-1 sm:grid-cols-3'
                      : methodCount === 2
                        ? 'grid-cols-2'
                        : 'grid-cols-1';
                return (
                <fieldset className="space-y-1.5">
                  <legend className="text-[11px] font-bold text-muted-foreground uppercase tracking-wider block mb-1.5">
                    {t('shopeePhysical.paymentMethodLegend')}
                  </legend>
                  {autoPreselectedCountry && (
                    <div
                      data-testid="checkout-auto-preselected-hint"
                      className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-orange-50 dark:bg-orange-500/15 text-[#c53719] dark:text-orange-300 border border-orange-200/80 dark:border-orange-500/30 text-[10.5px] font-semibold"
                    >
                      <CountryFlagSvg code={autoPreselectedCountry} size="xs" decorative />
                      <span>
                        {tWithFallback(
                          t,
                          'paymentCountry.autoPreselectedHint',
                          'Auto-selected for your payment country'
                        )}
                      </span>
                    </div>
                  )}
                  <div className={`grid ${gridColsClass} gap-2 p-1 bg-muted/50 border border-border/80 rounded-2xl`}>
                    {platformWalletEnabled && (
                      <button
                        type="button"
                        aria-pressed={paymentMethod === 'wallet'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setPaymentMethod('wallet');
                        }}
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all cursor-pointer ${
                          paymentMethod === 'wallet'
                            ? 'bg-card text-foreground shadow-sm border border-[#ee4d2d]/60 font-black'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <Wallet className="w-4 h-4 text-[#ee4d2d] shrink-0" />
                        <span className="truncate">{t('shopeePhysical.paymentWalletLabel')} ({formatOrderMoney(userBalance)})</span>
                      </button>
                    )}
                    {isQrAvailable && (
                      <button
                        type="button"
                        aria-pressed={paymentMethod === 'vietqr'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setPaymentMethod('vietqr');
                        }}
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all cursor-pointer ${
                          paymentMethod === 'vietqr'
                            ? 'bg-gradient-to-r from-emerald-600 to-teal-600 text-white shadow-sm font-black'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <QrCode className={`w-4 h-4 shrink-0 ${paymentMethod === 'vietqr' ? 'text-white' : 'text-emerald-600 dark:text-emerald-400'}`} />
                        <span className="truncate">{t('shopeePhysical.paymentVietqrLabel')} ({formatCurrency(finalGrandTotal)})</span>
                      </button>
                    )}
                    {sellerMomoEligible && (
                      <button
                        type="button"
                        disabled={isMomoBelowMin}
                        aria-pressed={paymentMethod === 'momo'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setPaymentMethod('momo');
                        }}
                        title={isMomoBelowMin ? t('sellerMomo.momoMinAmountHint') : t('sellerMomo.payWithShopMomoBtn')}
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                          isMomoBelowMin
                            ? 'bg-slate-200/70 dark:bg-muted/60 text-slate-400 dark:text-muted-foreground opacity-75 cursor-not-allowed'
                            : paymentMethod === 'momo'
                              ? 'bg-gradient-to-r from-fuchsia-600 to-pink-600 text-white shadow-sm font-black cursor-pointer'
                              : 'text-muted-foreground hover:text-foreground cursor-pointer'
                        }`}
                      >
                        <Smartphone className={`w-4 h-4 shrink-0 ${isMomoBelowMin ? 'text-slate-400' : paymentMethod === 'momo' ? 'text-white' : 'text-fuchsia-600 dark:text-fuchsia-400'}`} />
                        <span className="truncate">{t('sellerMomo.tabLabel')} ({formatCurrency(momoPayableAmount)})</span>
                      </button>
                    )}
                    {sellerCryptoEligible && (
                      <button
                        type="button"
                        disabled={isCryptoBelowMin}
                        aria-pressed={paymentMethod === 'crypto'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setDirectGatewaySession(null);
                          setDirectGatewayErrorMsg('');
                          setPaymentMethod('crypto');
                        }}
                        title={
                          isCryptoBelowMin
                            ? t('sellerCrypto.minHint', { minVnd: formatCurrency(cryptoMinVnd), minUsd: storeCryptoMinUsd })
                            : t('sellerCrypto.payBtn')
                        }
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                          isCryptoBelowMin
                            ? 'bg-slate-200/70 dark:bg-muted/60 text-slate-400 dark:text-muted-foreground opacity-75 cursor-not-allowed'
                            : paymentMethod === 'crypto'
                              ? 'bg-gradient-to-r from-amber-500 to-orange-600 text-white shadow-sm font-black cursor-pointer'
                              : 'text-muted-foreground hover:text-foreground cursor-pointer'
                        }`}
                      >
                        <Coins className={`w-4 h-4 shrink-0 ${isCryptoBelowMin ? 'text-slate-400' : paymentMethod === 'crypto' ? 'text-white' : 'text-amber-600 dark:text-amber-400'}`} />
                        <span className="truncate">{t('sellerCrypto.checkoutLabel')} ({estCryptoUsdText})</span>
                      </button>
                    )}
                    {sellerAlipayEligible && (
                      <button
                        type="button"
                        disabled={isAlipayBelowMin}
                        aria-pressed={paymentMethod === 'alipay'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setDirectGatewaySession(null);
                          setDirectGatewayErrorMsg('');
                          setPaymentMethod('alipay');
                        }}
                        title={
                          isAlipayBelowMin
                            ? t('sellerAlipay.minHint', { minVnd: formatCurrency(alipayMinVnd) })
                            : t('sellerAlipay.payBtn')
                        }
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all ${
                          isAlipayBelowMin
                            ? 'bg-slate-200/70 dark:bg-muted/60 text-slate-400 dark:text-muted-foreground opacity-75 cursor-not-allowed'
                            : paymentMethod === 'alipay'
                              ? 'bg-gradient-to-r from-sky-600 to-blue-600 text-white shadow-sm font-black cursor-pointer'
                              : 'text-muted-foreground hover:text-foreground cursor-pointer'
                        }`}
                      >
                        <Globe className={`w-4 h-4 shrink-0 ${isAlipayBelowMin ? 'text-slate-400' : paymentMethod === 'alipay' ? 'text-white' : 'text-sky-600 dark:text-sky-400'}`} />
                        <span className="truncate">{t('sellerAlipay.checkoutLabel')} ({estAlipayCnyText})</span>
                      </button>
                    )}
                    {storeUniversalQrGateways.length > 0 && (
                      <button
                        type="button"
                        aria-pressed={paymentMethod === 'universal_qr'}
                        onClick={() => {
                          userManuallyPickedMethodRef.current = true;
                          setAutoPreselectedCountry(null);
                          setDirectGatewaySession(null);
                          setDirectGatewayErrorMsg('');
                          setPaymentMethod('universal_qr');
                        }}
                        className={`py-2.5 px-3 rounded-xl flex items-center justify-center gap-2 font-bold text-xs transition-all cursor-pointer ${
                          paymentMethod === 'universal_qr'
                            ? 'bg-gradient-to-r from-indigo-600 to-violet-600 text-white shadow-sm font-black'
                            : 'text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        <QrCode className={`w-4 h-4 shrink-0 ${paymentMethod === 'universal_qr' ? 'text-white' : 'text-indigo-600 dark:text-indigo-400'}`} />
                        <span className="truncate">{t('universalQrCheckout.methodLabel')}</span>
                      </button>
                    )}
                  </div>
                  {sellerMomoEligible && isMomoBelowMin && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium px-1">
                      {t('sellerMomo.momoMinAmountHint')}
                    </p>
                  )}
                  {sellerCryptoEligible && isCryptoBelowMin && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium px-1">
                      {t('sellerCrypto.minHint', { minVnd: formatCurrency(cryptoMinVnd), minUsd: storeCryptoMinUsd })}
                    </p>
                  )}
                  {sellerAlipayEligible && isAlipayBelowMin && (
                    <p className="text-[11px] text-amber-700 dark:text-amber-400 font-medium px-1">
                      {t('sellerAlipay.minHint', { minVnd: formatCurrency(alipayMinVnd) })}
                    </p>
                  )}
                </fieldset>
                );
              })()}

              {!platformWalletEnabled &&
              !isQrAvailable &&
              (!sellerMomoEligible || isMomoBelowMin) &&
              (!sellerCryptoEligible || isCryptoBelowMin) &&
              (!sellerAlipayEligible || isAlipayBelowMin) &&
              storeUniversalQrGateways.length === 0 ? (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 space-y-2.5 text-xs">
                  <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{t('pw.noGatewayTitle')}</span>
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {sellerMomoEligible && isMomoBelowMin ? t('sellerMomo.momoMinAmountHint') : t('pw.noGatewayDesc')}
                  </p>
                  {sellerIdForLookup && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        dispatchOpenChatIntent({
                          sellerId: sellerIdForLookup,
                          sellerSlug: sellerSlugForLookup || undefined,
                          productId: String((liveProduct as any)?.id || ''),
                          openFullPage: true,
                        });
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-xs cursor-pointer"
                    >
                      <MessageCircle className="w-4 h-4" />
                      <span>{t('pw.chatShopBtn')}</span>
                    </button>
                  )}
                </div>
              ) : paymentMethod === 'vietqr' ? (
                <div className="space-y-3.5">
                  {/* Summary Box */}
                  <div className="p-4 rounded-2xl bg-card border border-border space-y-3">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <div className="p-2 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-foreground block">{t('checkoutModal.payWithVietqrTitle')}</span>
                          <span className="text-[11px] text-muted-foreground">{t('checkoutModal.autoVerifySepay')}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">{t('checkoutModal.exchangeRateLabel')}</span>
                        <span className="text-xs font-bold font-mono text-emerald-700 dark:text-emerald-400">1 VND = 1 Core</span>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <div className="p-2.5 rounded-xl bg-muted/40 border border-border flex items-center justify-between text-xs">
                        <span className="text-muted-foreground">{t('checkoutModal.buyQtyRow')}</span>
                        <span className="font-mono font-bold text-foreground">{safeQty}</span>
                      </div>
                      <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 flex items-center justify-between text-xs">
                        <span className="font-bold text-foreground">{t('checkoutModal.paymentAmountRow')}</span>
                        <span className="font-display font-black text-base text-emerald-700 dark:text-emerald-400">
                          {formatCurrency(isPhysical ? finalGrandTotal : totalPrice)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* QR States Container */}
                  {(qrStatus === 'idle' || qrStatus === 'error') && (
                    <div className="p-4 rounded-2xl bg-card border border-emerald-200 dark:border-emerald-500/30 space-y-3 text-xs">
                      <div className="flex items-start gap-3">
                        <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shrink-0 border border-emerald-200 dark:border-emerald-500/30">
                          <QrCode className="w-5 h-5" />
                        </div>
                        <div className="space-y-1">
                          <p className="font-bold text-foreground text-sm">{t('checkoutModal.directPayTitle')}</p>
                          <p className="text-muted-foreground leading-relaxed">
                            {isPhysical
                              ? t('shopeePhysical.paymentVietqrPhysicalDesc', { amount: formatCurrency(finalGrandTotal) })
                              : t('checkoutModal.qrDigitalPayDesc', { amount: formatCurrency(totalPrice) })}
                          </p>
                        </div>
                      </div>

                      <div className="p-2.5 rounded-xl bg-muted/40 border border-border/80 flex items-center justify-between font-mono text-[11px]">
                        <span className="text-muted-foreground">{isPhysical ? t('checkoutModal.qrHoldPhysicalLabel') : t('checkoutModal.qrHoldDigitalLabel')}</span>
                        <span className="font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" /> {t('checkoutModal.minutes15')}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={handleCreateQrOrder}
                        disabled={maxStock <= 0 || !isPriceValid || isRiskGateClosed}
                        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:opacity-95 text-slate-950 font-black text-sm transition-all cursor-pointer disabled:opacity-50 shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>{t('checkoutModal.createVietqrBtn', { amount: formatCurrency(isPhysical ? finalGrandTotal : totalPrice) })}</span>
                      </button>
                    </div>
                  )}

                  {qrStatus === 'creating' && (
                    <div className="p-6 rounded-2xl bg-card border border-emerald-500/30 text-center space-y-3">
                      <CyberLoader
                        isOverlay={false}
                        title={t('checkoutModal.qrCreatingTitle')}
                        subText={isPhysical ? t('checkoutModal.qrCreatingPhysicalSub') : t('checkoutModal.qrCreatingDigitalSub')}
                      />
                    </div>
                  )}

                  {qrStatus === 'waiting' && qrOrder && (
                    <div className="p-4 rounded-2xl bg-card border border-emerald-500/40 space-y-4 text-xs animate-scale-in">
                      {/* Countdown Header */}
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-amber-800 dark:text-amber-400 font-bold">
                          <Clock className="w-4 h-4 animate-pulse" />
                          <span>{t('checkoutModal.expiresInLabel')}</span>
                        </div>
                        <span className="font-mono font-black text-base text-[#ee4d2d] dark:text-amber-300">
                          {formatCountdown(qrSecondsLeft)}
                        </span>
                      </div>

                      {qrOrder.payeeSellerId && qrOrder.payeeSellerId !== (qrOrder.sellerId || sellerIdForLookup) && (
                        <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                          <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                          <span>
                            {t('checkout.direct_supplier_payee', {
                              payee_seller_name: qrOrder.payeeSellerName || qrOrder.payeeSellerId,
                            })}
                          </span>
                        </div>
                      )}

                      {/* VietQR Image with Automatic Multi-tier Fallback & Local QR (§4.2) */}
                      <div className="text-center space-y-2.5">
                        <div className="inline-block p-2 rounded-2xl bg-white border-2 border-emerald-500/50 shadow-xl shadow-emerald-500/10 min-w-[200px] min-h-[200px]">
                          {qrImageLoadFailed ? (
                            <div className="w-52 sm:w-60 mx-auto flex flex-col items-center justify-center p-3.5 rounded-xl bg-slate-900 border border-amber-500/30 text-center space-y-2.5">
                              <AlertCircle className="w-8 h-8 text-amber-400 shrink-0" />
                              <p className="text-[11px] text-amber-200 font-medium leading-tight">
                                {t('checkoutModal.qrAllTiersFailedDesc')}
                              </p>
                              <div className="flex flex-col sm:flex-row items-center gap-2 w-full pt-1">
                                <button
                                  type="button"
                                  onClick={handleReloadQrImage}
                                  className="w-full sm:w-1/2 px-2.5 py-2 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/40 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-all active:scale-95"
                                  title={t('checkoutModal.qrRetryTier0Title')}
                                >
                                  <RefreshCw className="w-3.5 h-3.5" />
                                  <span>{t('checkoutModal.reloadQrBtn')}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={handleCycleQrTier}
                                  className="w-full sm:w-1/2 px-2.5 py-2 rounded-lg bg-secondary/20 hover:bg-secondary/30 text-secondary border border-secondary/40 text-[11px] font-bold flex items-center justify-center gap-1 cursor-pointer transition-all active:scale-95"
                                  title={t('checkoutModal.cycleQrTierTitle')}
                                >
                                  <span>QR ({qrAttemptStep + 1}/4)</span>
                                </button>
                              </div>

                              {currentQrImageSrc && !currentQrImageSrc.startsWith('data:') && (
                                <a
                                  href={currentQrImageSrc}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 font-semibold underline pt-1"
                                >
                                  <ExternalLink className="w-3.5 h-3.5" />
                                  <span>{t('checkoutModal.openQrNewTab')}</span>
                                </a>
                              )}

                              {/* Toggle technical / debug diagnostics details (§3) */}
                              <div className="w-full pt-1.5 border-t border-slate-300 dark:border-slate-800 text-left">
                                <button
                                  type="button"
                                  onClick={() => setShowQrDiagnostics(!showQrDiagnostics)}
                                  className="text-[10px] text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-300 underline cursor-pointer"
                                >
                                  {showQrDiagnostics ? '▲ Debug' : '▼ Debug'}
                                </button>
                                {showQrDiagnostics && (
                                  <div className="mt-1.5 p-2 rounded-lg bg-slate-100 dark:bg-black/60 border border-slate-300 dark:border-slate-800 text-[10px] font-mono space-y-1 text-slate-700 dark:text-slate-300 overflow-x-auto">
                                    <div className="text-amber-700 dark:text-amber-400 font-bold">Tier: {qrAttemptStep + 1}/4 ({QR_TIER_CONFIG[qrAttemptStep]?.short})</div>
                                    <div><strong>{t('checkoutModal.localTierLabel')}</strong> {qrAttemptStep === 0 ? '✅ Local Data URL' : '🌐 CDN'}</div>
                                    <div><strong>qrPayload:</strong> {qrOrder.qrPayload ? `✅ (${qrOrder.qrPayload.length})` : '❌ Empty'}</div>
                                    <div><strong>{t('checkoutModal.localGenStatusLabel')}</strong> {localQrGenStatus}</div>
                                    <div className="break-all"><strong>URL/Data preview:</strong> {currentQrImageSrc.substring(0, 100)}...</div>
                                    {domErrorSnapshot && (
                                      <div className="text-amber-700 dark:text-amber-300 border-t border-slate-300 dark:border-slate-700/60 pt-1 mt-1">
                                        <div><strong>{t('checkoutModal.domErrorSnapshotLabel')}</strong></div>
                                        <div>- Size: {domErrorSnapshot.naturalWidth}x{domErrorSnapshot.naturalHeight}</div>
                                        <div>- complete: {String(domErrorSnapshot.complete)} | isConnected: {String(domErrorSnapshot.isConnected)}</div>
                                        <div>- Event: {domErrorSnapshot.errorMessage}</div>
                                      </div>
                                    )}
                                    {qrLastErrorMsg && <div className="text-rose-700 dark:text-rose-300"><strong>{t('checkoutModal.errorDetailsLabel')}</strong> {qrLastErrorMsg}</div>}

                                    {/* Bare image probe for adblocker testing (§3 item 4) */}
                                    <div className="pt-2 border-t border-slate-300 dark:border-slate-700/60">
                                      <div className="text-amber-700 dark:text-amber-200 font-bold mb-1">{t('checkoutModal.testPlainImgLabel')}</div>
                                      <img
                                        src={getClientQrFallbackUrl(qrOrder, 'compact2')}
                                        alt="Test Plain Img"
                                        style={{ width: '64px', height: '64px', display: 'inline-block', border: '1px dashed #f59e0b', background: '#fff' }}
                                      />
                                      <div className="text-[9px] text-slate-600 dark:text-slate-400 mt-0.5">VietQR SVG</div>
                                    </div>
                                  </div>
                                )}
                              </div>
                            </div>
                          ) : (
                            <div className="relative w-48 h-48 sm:w-56 sm:h-56 mx-auto flex items-center justify-center">
                              {isQrImageLoading && (
                                <div className="absolute inset-0 flex items-center justify-center bg-white/90 rounded-xl z-10">
                                  <div className="flex flex-col items-center gap-1.5 text-slate-700">
                                    <RefreshCw className="w-5 h-5 animate-spin text-emerald-600" />
                                    <span className="text-[10px] font-semibold text-muted-foreground">{t('checkoutModal.loadingQrLabel')}</span>
                                  </div>
                                </div>
                              )}
                              {currentQrImageSrc && (
                                <img
                                  ref={qrImgRef}
                                  src={currentQrImageSrc}
                                  alt="VietQR Payment"
                                  referrerPolicy="no-referrer"
                                  onLoad={() => {
                                    setIsQrImageLoading(false);
                                    setQrImageLoadFailed(false);
                                  }}
                                  onError={handleQrImageError}
                                  className="w-full h-full object-contain rounded-xl"
                                />
                              )}
                            </div>
                          )}
                        </div>

                        {/* Toolbar below QR image: Guide, Switch QR source & Open in new tab */}
                        <div className="space-y-1 text-center">
                          <p className="text-[11px] text-slate-600 dark:text-muted-foreground italic">
                            {qrImageLoadFailed
                              ? t('checkoutModal.qrManualTransferHint')
                              : t('checkoutModal.qrScanAppHint')}
                          </p>

                          <div className="flex items-center justify-center gap-3 pt-0.5 flex-wrap">
                            <button
                              type="button"
                              onClick={handleCycleQrTier}
                              className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 hover:text-emerald-800 dark:hover:text-emerald-300 underline cursor-pointer inline-flex items-center gap-1"
                              title={t('checkoutModal.cycleQrHintTitle')}
                            >
                              <RefreshCw className="w-3 h-3" />
                              <span>QR: {QR_TIER_CONFIG[qrAttemptStep]?.short} ({qrAttemptStep + 1}/4)</span>
                            </button>

                            {currentQrImageSrc && !currentQrImageSrc.startsWith('data:') && (
                              <a
                                href={currentQrImageSrc}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-foreground underline inline-flex items-center gap-1"
                                title={t('checkoutModal.openQrDirectTitle')}
                              >
                                <ExternalLink className="w-3 h-3" />
                                <span>{t('checkoutModal.openNewTabShort')}</span>
                              </a>
                            )}

                            <button
                              type="button"
                              onClick={() => setShowQrDiagnostics(!showQrDiagnostics)}
                              className="text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-300 underline cursor-pointer"
                              title={t('checkoutModal.toggleQrDebugTitle')}
                            >
                              {showQrDiagnostics ? 'Hide debug' : 'Debug QR'}
                            </button>
                          </div>

                          {showQrDiagnostics && !qrImageLoadFailed && (
                            <div className="mt-2 p-2 rounded-lg bg-slate-100 dark:bg-black/80 border border-slate-300 dark:border-slate-800 text-[10px] font-mono space-y-1 text-slate-700 dark:text-slate-300 text-left max-w-sm mx-auto">
                              <div className="text-emerald-700 dark:text-emerald-400 font-bold">QR Status: OK ({qrAttemptStep + 1}/4 - {QR_TIER_CONFIG[qrAttemptStep]?.short})</div>
                              <div><strong>{t('checkoutModal.localTierLabel')}</strong> {qrAttemptStep === 0 ? '✅ Local Data URL' : '🌐 CDN'}</div>
                              <div><strong>qrPayload:</strong> {qrOrder.qrPayload ? `✅ (${qrOrder.qrPayload.length})` : '❌ Empty'}</div>
                              <div><strong>{t('checkoutModal.localGenStatusLabel')}</strong> {localQrGenStatus}</div>
                              <div className="break-all"><strong>URL/Data:</strong> {currentQrImageSrc.substring(0, 80)}...</div>
                              {/* Bare image probe for adblocker testing (§3 item 4) */}
                              <div className="pt-1.5 border-t border-slate-300 dark:border-slate-700/60 flex items-center gap-2">
                                <img
                                  src={getClientQrFallbackUrl(qrOrder, 'compact2')}
                                  alt="Test Plain Img"
                                  style={{ width: '40px', height: '40px', display: 'inline-block', border: '1px dashed #f59e0b', background: '#fff' }}
                                />
                                <span className="text-[9px] text-slate-600 dark:text-slate-400">VietQR SVG</span>
                              </div>
                            </div>
                          )}
                        </div>
                      </div>

                      {/* Bank Details Table with Fast Copy */}
                      <div className="p-3 rounded-xl bg-muted/60 border border-border/80 space-y-2 text-xs">
                        <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
                          <span className="text-muted-foreground">{t('checkoutModal.bankLabel')}</span>
                          <span className="font-bold text-foreground">{qrOrder.bankInfo?.bankName}</span>
                        </div>

                        <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
                          <span className="text-muted-foreground">{t('checkoutModal.accountNumberLabel')}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-slate-900 dark:text-slate-100">{qrOrder.bankInfo?.accountNumber}</span>
                            <button
                              type="button"
                              onClick={() => handleCopyQrField(qrOrder.bankInfo?.accountNumber, 'acc')}
                              className="p-1 rounded bg-muted hover:bg-muted-foreground/20 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                              title={t('checkoutModal.copyAccountTitle')}
                            >
                              {qrCopiedField === 'acc' ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
                          <span className="text-muted-foreground">{t('checkoutModal.accountHolderLabel')}</span>
                          <span className="font-bold text-foreground">{qrOrder.bankInfo?.bankAccount}</span>
                        </div>

                        <div className="flex items-center justify-between pb-1.5 border-b border-border/50">
                          <span className="text-muted-foreground">{t('checkoutModal.amountLabel')}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-black text-emerald-700 dark:text-emerald-400 text-sm">
                              {formatCurrency(Number(qrOrder.bankInfo?.amount))}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyQrField(String(qrOrder.bankInfo?.amount), 'amt')}
                              className="p-1 rounded bg-muted hover:bg-muted-foreground/20 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                              title={t('checkoutModal.copyAmountTitle')}
                            >
                              {qrCopiedField === 'amt' ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center justify-between pt-0.5">
                          <span className="text-muted-foreground">{t('checkoutModal.transferMemoLabel')}</span>
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-amber-800 dark:text-amber-300 bg-amber-50 dark:bg-amber-500/10 px-2 py-0.5 rounded border border-amber-300 dark:border-amber-500/20">
                              {qrOrder.bankInfo?.content}
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopyQrField(qrOrder.bankInfo?.content, 'memo')}
                              className="p-1 rounded bg-muted hover:bg-muted-foreground/20 text-muted-foreground hover:text-foreground transition-all cursor-pointer"
                              title={t('checkoutModal.copyMemoTitle')}
                            >
                              {qrCopiedField === 'memo' ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                            </button>
                          </div>
                        </div>
                      </div>

                      {/* Listening Indicator */}
                      <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/25 flex items-center justify-center gap-2 text-emerald-700 dark:text-emerald-400 font-semibold text-xs animate-pulse">
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                        <span>{isPhysical ? t('checkoutModal.qrWaitingPhysical') : t('checkoutModal.qrWaitingDigital')}</span>
                      </div>

                      {qrOrder?.isSellerDirectQr && qrOrder?.hasApiToken && (
                        <button
                          type="button"
                          disabled={verifyingSellerQr}
                          onClick={async () => {
                            setVerifyingSellerQr(true);
                            try {
                              const token = user?.session_token || localStorage.getItem('pine_auth_token') || '';
                              const res = await fetch(`/api/seller-orders/multi/${encodeURIComponent(qrOrder.id)}/verify-sepay`, {
                                method: 'POST',
                                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
                              });
                              const d = await res.json().catch(() => ({}));
                              onShowToast(
                                d.matched ? t('checkoutModal.qrSuccessTitle') : t('checkoutModal.verifySepayPendingTitle'),
                                d.message || t('checkoutModal.verifySepayPendingDesc'),
                                d.matched ? 'success' : 'info'
                              );
                            } catch {
                              onShowToast(t('checkoutModal.toastConnectionErrorTitle'), t('checkoutModal.toastConnectionErrorDesc'), 'error');
                            } finally {
                              setVerifyingSellerQr(false);
                            }
                          }}
                          className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer"
                        >
                          <RefreshCw className={`w-3.5 h-3.5 ${verifyingSellerQr ? 'animate-spin' : ''}`} />
                          <span>{verifyingSellerQr ? t('cart.verifyingSepayBtn') : t('cart.verifySepayNowBtn')}</span>
                        </button>
                      )}

                      <div className="flex items-center justify-between text-[11px] text-muted-foreground pt-1">
                        <span>{t('checkoutModal.orderCodeLabel')} <strong className="font-mono text-foreground">{qrOrder.id}</strong></span>
                        <button
                          type="button"
                          onClick={handleCreateQrOrder}
                          className="text-secondary hover:underline cursor-pointer flex items-center gap-1 font-semibold"
                        >
                          <RefreshCw className="w-3 h-3" /> {t('checkoutModal.createNewQrBtn')}
                        </button>
                      </div>
                    </div>
                  )}

                  {qrStatus === 'expired' && (
                    <div className="p-4 rounded-2xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-center space-y-3 text-xs animate-scale-in">
                      <div className="w-10 h-10 rounded-xl bg-rose-100 dark:bg-rose-500/20 text-rose-700 dark:text-rose-400 flex items-center justify-center mx-auto border border-rose-200 dark:border-rose-500/30">
                        <AlertCircle className="w-5 h-5" />
                      </div>
                      <div className="space-y-1">
                        <p className="font-bold text-foreground text-sm">{t('checkoutModal.qrExpiredTitle')}</p>
                        <p className="text-muted-foreground leading-relaxed">
                          {isPhysical ? t('checkoutModal.qrExpiredPhysicalDesc') : t('checkoutModal.qrExpiredDigitalDesc')}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={handleCreateQrOrder}
                        className="w-full py-3 rounded-xl bg-gradient-to-r from-secondary to-primary hover:opacity-95 text-white font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>{t('checkoutModal.createNewQrBtn')}</span>
                      </button>
                    </div>
                  )}

                  {/* Guarantees */}
                  <div className="grid grid-cols-2 gap-2.5 text-[11px] text-muted-foreground">
                    <div className="p-2.5 rounded-xl bg-muted/30 border border-border flex items-center gap-1.5">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400 shrink-0" />
                      <span>{t('checkoutModal.warranty100')}</span>
                    </div>
                    <div className="p-2.5 rounded-xl bg-muted/30 border border-border flex items-center gap-1.5">
                      {isPhysical ? (
                        <Truck className="w-3.5 h-3.5 text-secondary shrink-0" />
                      ) : (
                        <Zap className="w-3.5 h-3.5 text-secondary shrink-0" />
                      )}
                      <span>{isPhysical ? t('shopeePhysical.nationwideShip') : t('checkoutModal.instantDelivery')}</span>
                    </div>
                  </div>
                </div>
              ) : paymentMethod === 'universal_qr' ? (
                <div className="space-y-3.5">
                  {storeUniversalQrGateways.length > 1 && !universalQrSession && (
                    <div className="p-3 rounded-xl bg-card border border-border space-y-1.5 text-xs">
                      <label className="block font-bold text-foreground">
                        {t('universalQrCheckout.chooseGatewayLabel')}
                      </label>
                      <select
                        value={selectedUniversalQrGatewayId}
                        onChange={(e) => setSelectedUniversalQrGatewayId(e.target.value)}
                        className="w-full px-3 py-2 rounded-lg border border-border bg-background text-xs font-semibold"
                      >
                        {storeUniversalQrGateways.map((g: any) => (
                          <option key={g.id} value={g.id}>
                            {g.display_label} ({g.settlement_currency})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  {directGatewayErrorMsg && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                      {directGatewayErrorMsg}
                    </div>
                  )}
                  {universalQrSession ? (
                    <UniversalQrPaymentBox
                      session={universalQrSession}
                      getHeaders={() => ({
                        Authorization: `Bearer ${user?.session_token || localStorage.getItem('pine_auth_token') || ''}`,
                      })}
                      onPaid={() => {
                        void handleUniversalQrPaidConfirmed(universalQrSession.parent_order_id);
                      }}
                    />
                  ) : (
                    <button
                      type="button"
                      onClick={handleCreateUniversalQrOrder}
                      disabled={creatingUniversalQr || maxStock <= 0 || isRiskGateClosed}
                      className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-violet-600 text-white font-black text-sm shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                    >
                      <QrCode className="w-4 h-4" />
                      <span>
                        {creatingUniversalQr ? t('universalQrCheckout.creatingBtn') : t('universalQrCheckout.payBtn')}
                      </span>
                    </button>
                  )}
                </div>
              ) : (paymentMethod === 'crypto' || paymentMethod === 'alipay') ? (
                <div className="space-y-3.5">
                  <div className={`p-4 rounded-2xl bg-card border space-y-3 text-xs ${
                    paymentMethod === 'crypto' ? 'border-amber-200 dark:border-amber-500/30' : 'border-sky-200 dark:border-sky-500/30'
                  }`}>
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className={`p-2 rounded-xl ${
                          paymentMethod === 'crypto'
                            ? 'bg-amber-50 dark:bg-amber-500/15 text-amber-700 dark:text-amber-400'
                            : 'bg-sky-50 dark:bg-sky-500/15 text-sky-700 dark:text-sky-400'
                        }`}>
                          {paymentMethod === 'crypto' ? <Coins className="w-5 h-5" /> : <Globe className="w-5 h-5" />}
                        </div>
                        <div>
                          <span className="text-xs font-bold text-foreground block">
                            {paymentMethod === 'crypto' ? t('sellerCrypto.payBtn') : t('sellerAlipay.payBtn')}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {paymentMethod === 'crypto'
                              ? t('sellerCrypto.fxEstimate', { foreign: estCryptoUsdText, rate: effectiveUsdRate.toLocaleString(getStorefrontLocaleTag(language)) })
                              : t('sellerAlipay.fxEstimate', { foreign: estAlipayCnyText, rate: effectiveAlipayRate.toLocaleString(getStorefrontLocaleTag(language)) })}
                          </span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">
                          {t('checkoutModal.paymentAmountRow')}
                        </span>
                        <span className={`text-sm font-black font-mono ${
                          paymentMethod === 'crypto' ? 'text-amber-600 dark:text-amber-400' : 'text-sky-600 dark:text-sky-400'
                        }`}>
                          {formatCurrency(momoPayableAmount)}
                        </span>
                      </div>
                    </div>

                    {paymentMethod === 'crypto' && !directGatewaySession && storeCryptoCurrencies.length > 0 && (
                      <div className="flex items-center justify-between gap-2 pt-1">
                        <span className="text-[11px] font-semibold text-muted-foreground">{t('sellerCrypto.coinSelectLabel')}</span>
                        <div className="flex flex-wrap gap-1">
                          {storeCryptoCurrencies.slice(0, 6).map((coin) => (
                            <button
                              key={coin}
                              type="button"
                              onClick={() => setSelectedCryptoCurrency(coin)}
                              className={`px-2 py-0.5 rounded-lg text-[11px] font-bold border cursor-pointer ${
                                selectedCryptoCurrency === coin
                                  ? 'bg-amber-600 text-white border-amber-600'
                                  : 'bg-background border-border text-muted-foreground'
                              }`}
                            >
                              {coin}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {selectedPlatformVoucher?.code && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
                        {paymentMethod === 'crypto' ? t('sellerCrypto.platformVoucherBlocked') : t('sellerAlipay.platformVoucherBlocked')}
                      </div>
                    )}

                    {directGatewayErrorMsg && (
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                        {directGatewayErrorMsg}
                      </div>
                    )}

                    {directGatewaySession && directGatewaySession.gateway === (paymentMethod === 'crypto' ? 'CRYPTO' : 'ALIPAY') ? (
                      <div className={`p-3.5 rounded-xl border space-y-2.5 text-center ${
                        paymentMethod === 'crypto'
                          ? 'bg-amber-50 dark:bg-amber-500/10 border-amber-200 dark:border-amber-500/30'
                          : 'bg-sky-50 dark:bg-sky-500/10 border-sky-200 dark:border-sky-500/30'
                      }`}>
                        <div className="flex items-center justify-between gap-2 text-xs font-extrabold">
                          <span>
                            {paymentMethod === 'crypto' ? t('sellerCrypto.readyTitle') : t('sellerAlipay.readyTitle')}
                          </span>
                          <span className="font-mono text-[#ee4d2d]">{formatCountdown(qrSecondsLeft)}</span>
                        </div>

                        {directGatewaySession.payeeSellerId &&
                          directGatewaySession.payeeSellerId !== (directGatewaySession.sellerId || sellerIdForLookup) && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {t('checkout.direct_supplier_payee', {
                                  payee_seller_name:
                                    directGatewaySession.payeeSellerName || directGatewaySession.payeeSellerId,
                                })}
                              </span>
                            </div>
                          )}

                        {(directGatewaySession.qrCodeUrl || directGatewaySession.localQrDataUrl) && (
                          <div className="inline-block p-2 rounded-xl bg-white border border-slate-200">
                            <img
                              src={directGatewaySession.qrCodeUrl || directGatewaySession.localQrDataUrl || ''}
                              alt={directGatewaySession.provider}
                              className="w-40 h-40 object-contain"
                              onError={(e) => {
                                const img = e.currentTarget;
                                if (directGatewaySession.localQrDataUrl && img.src !== directGatewaySession.localQrDataUrl) {
                                  img.src = directGatewaySession.localQrDataUrl;
                                }
                              }}
                            />
                          </div>
                        )}

                        {directGatewaySession.payAmountCrypto && (
                          <div className="p-2 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">{t('sellerCrypto.amountDueLabel')}</span>
                            <strong className="font-mono text-amber-600 dark:text-amber-400">
                              {directGatewaySession.payAmountCrypto} {directGatewaySession.payCurrency || selectedCryptoCurrency}
                            </strong>
                          </div>
                        )}

                        {directGatewaySession.amountForeign && !directGatewaySession.payAmountCrypto && (
                          <div className="p-2 rounded-lg bg-background border border-border flex items-center justify-between text-xs">
                            <span className="text-muted-foreground">{t('checkoutModal.paymentAmountRow')}</span>
                            <strong className="font-mono text-sky-600 dark:text-sky-400">
                              {directGatewaySession.currencyForeign === 'USD' ? '$' : '¥'}
                              {directGatewaySession.amountForeign} {directGatewaySession.currencyForeign}
                            </strong>
                          </div>
                        )}

                        {directGatewaySession.payAddress && (
                          <div className="p-2 rounded-lg bg-background border border-border text-left space-y-1">
                            <div className="text-[10px] text-muted-foreground">{t('sellerCrypto.addressLabel')}</div>
                            <div className="flex items-center gap-1.5">
                              <code className="flex-1 font-mono text-[11px] font-bold truncate select-all">
                                {directGatewaySession.payAddress}
                              </code>
                              <button
                                type="button"
                                onClick={() => handleCopyQrField(directGatewaySession.payAddress || '', 'crypto_addr')}
                                className="px-2 py-1 rounded border border-border text-[10px] font-bold inline-flex items-center gap-1 cursor-pointer shrink-0"
                              >
                                {qrCopiedField === 'crypto_addr' ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                                <span>{qrCopiedField === 'crypto_addr' ? t('sellerCrypto.copiedBtn') : t('sellerCrypto.copyBtn')}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {directGatewaySession.payUrl && (
                          <a
                            href={directGatewaySession.payUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={`w-full py-2.5 rounded-xl text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 ${
                              paymentMethod === 'crypto' ? 'bg-amber-600 hover:bg-amber-700' : 'bg-sky-600 hover:bg-sky-700'
                            }`}
                          >
                            <ExternalLink className="w-3.5 h-3.5" />
                            <span>
                              {paymentMethod === 'crypto' ? t('sellerCrypto.openPayBtn') : t('sellerAlipay.openPayBtn')}
                            </span>
                          </a>
                        )}

                        {directGatewaySession.provider === 'X402_DIRECT' && directGatewaySession.parentId && (
                          <X402TxVerifyBox
                            parentOrderId={directGatewaySession.parentId}
                            sellerId={directGatewaySession.payeeSellerId || directGatewaySession.sellerId || sellerIdForLookup || undefined}
                            payCurrency={directGatewaySession.payCurrency}
                            getHeaders={() => ({
                              Authorization: `Bearer ${user?.session_token || localStorage.getItem('pine_auth_token') || ''}`,
                            })}
                            onVerified={() => {
                              void handleUniversalQrPaidConfirmed(directGatewaySession.parentId);
                            }}
                          />
                        )}

                        {qrStatus === 'expired' ? (
                          <button
                            type="button"
                            onClick={() => handleCreateDirectGatewayOrder(paymentMethod === 'crypto' ? 'CRYPTO' : 'ALIPAY')}
                            className="w-full py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer"
                          >
                            {t('checkoutModal.createNewQrBtn')}
                          </button>
                        ) : (
                          <div className="text-[11px] font-semibold flex items-center justify-center gap-1.5 text-muted-foreground">
                            <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                            <span>
                              {paymentMethod === 'crypto' ? t('sellerCrypto.waitIpnHint') : t('sellerAlipay.waitIpnHint')}
                            </span>
                          </div>
                        )}

                        <div className="flex flex-wrap items-center justify-center gap-2 pt-1.5 border-t border-border/70">
                          {platformWalletEnabled && (
                            <button
                              type="button"
                              onClick={() => {
                                setDirectGatewaySession(null);
                                setPaymentMethod('wallet');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold cursor-pointer"
                            >
                              {t('sellerMomo.fallbackCoreBtn')}
                            </button>
                          )}
                          {isQrAvailable && (
                            <button
                              type="button"
                              onClick={() => {
                                setDirectGatewaySession(null);
                                setPaymentMethod('vietqr');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {t('sellerMomo.fallbackSepayBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleCreateDirectGatewayOrder(paymentMethod === 'crypto' ? 'CRYPTO' : 'ALIPAY')}
                        disabled={
                          Boolean(creatingDirectGateway) ||
                          maxStock <= 0 ||
                          (paymentMethod === 'crypto' ? isCryptoBelowMin : isAlipayBelowMin) ||
                          isRiskGateClosed
                        }
                        className={`w-full py-3.5 rounded-2xl text-white font-black text-sm transition-all cursor-pointer shadow-lg flex items-center justify-center gap-2 disabled:opacity-50 ${
                          paymentMethod === 'crypto'
                            ? 'bg-gradient-to-r from-amber-500 to-orange-600 shadow-amber-500/20'
                            : 'bg-gradient-to-r from-sky-600 to-blue-600 shadow-sky-500/20'
                        }`}
                      >
                        {paymentMethod === 'crypto' ? <Coins className="w-4 h-4" /> : <Globe className="w-4 h-4" />}
                        <span>
                          {creatingDirectGateway
                            ? paymentMethod === 'crypto'
                              ? t('sellerCrypto.creatingBtn')
                              : t('sellerAlipay.creatingBtn')
                            : paymentMethod === 'crypto'
                              ? `${t('sellerCrypto.payBtn')} (${estCryptoUsdText})`
                              : `${t('sellerAlipay.payBtn')} (${estAlipayCnyText})`}
                        </span>
                      </button>
                    )}
                  </div>
                </div>
              ) : paymentMethod === 'momo' ? (
                <div className="space-y-3.5">
                  <div className="p-4 rounded-2xl bg-card border border-fuchsia-200 dark:border-fuchsia-500/30 space-y-3 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <div className="p-2 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-500/15 text-fuchsia-700 dark:text-fuchsia-400">
                          <Smartphone className="w-5 h-5" />
                        </div>
                        <div>
                          <span className="text-xs font-bold text-foreground block">{t('sellerMomo.payWithShopMomoBtn')}</span>
                          <span className="text-[11px] text-muted-foreground">{t('sellerMomo.momoWaitIpnHint')}</span>
                        </div>
                      </div>
                      <div className="text-right">
                        <span className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider block">{t('checkoutModal.paymentAmountRow')}</span>
                        <span className="text-sm font-black font-mono text-fuchsia-700 dark:text-fuchsia-400">
                          {formatCurrency(momoPayableAmount)}
                        </span>
                      </div>
                    </div>

                    {selectedPlatformVoucher?.code && (
                      <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-300 font-semibold">
                        {t('sellerMomo.platformVoucherBlockedNote')}
                      </div>
                    )}

                    {momoErrorMsg && (
                      <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/30 text-[11px] text-rose-700 dark:text-rose-300 font-semibold">
                        {momoErrorMsg}
                      </div>
                    )}

                    {momoSession ? (
                      <div className="p-3.5 rounded-xl bg-fuchsia-50 dark:bg-fuchsia-500/10 border border-fuchsia-200 dark:border-fuchsia-500/30 space-y-2.5 text-center">
                        <div className="text-xs font-extrabold text-fuchsia-800 dark:text-fuchsia-300 flex items-center justify-center gap-1.5">
                          <Smartphone className="w-4 h-4" />
                          <span>{t('sellerMomo.momoReadyTitle')}</span>
                        </div>
                        {momoSession.payeeSellerId &&
                          momoSession.payeeSellerId !== (momoSession.sellerId || sellerIdForLookup) && (
                            <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                              <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>
                                {t('checkout.direct_supplier_payee', {
                                  payee_seller_name: momoSession.payeeSellerName || momoSession.payeeSellerId,
                                })}
                              </span>
                            </div>
                          )}
                        <div className="text-xs bg-background p-2.5 rounded-lg border border-border flex justify-between">
                          <span className="text-muted-foreground font-mono">{momoSession.orderRef}</span>
                          <strong className="font-mono text-fuchsia-600 dark:text-fuchsia-400">
                            {formatCurrency(momoSession.amount)}
                          </strong>
                        </div>
                        <a
                          href={momoSession.payUrl}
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
                              onClick={() => {
                                setMomoSession(null);
                                setPaymentMethod('wallet');
                              }}
                              className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-[11px] font-bold cursor-pointer"
                            >
                              {t('sellerMomo.fallbackCoreBtn')}
                            </button>
                          )}
                          {isQrAvailable && (
                            <button
                              type="button"
                              onClick={() => {
                                setMomoSession(null);
                                setPaymentMethod('vietqr');
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              {t('sellerMomo.fallbackSepayBtn')}
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={handleCreateMomoOrder}
                        disabled={creatingMomo || maxStock <= 0 || isMomoBelowMin || isRiskGateClosed}
                        className="w-full py-3.5 rounded-2xl bg-gradient-to-r from-fuchsia-600 to-pink-600 hover:opacity-95 text-white font-black text-sm transition-all cursor-pointer shadow-lg shadow-fuchsia-500/20 flex items-center justify-center gap-2 disabled:opacity-50"
                      >
                        <Smartphone className="w-4 h-4" />
                        <span>{creatingMomo ? t('sellerMomo.momoCreatingBtn') : t('sellerMomo.payWithShopMomoBtn')}</span>
                      </button>
                    )}
                  </div>
                </div>
              ) : platformWalletEnabled ? (
                <>
{/* Wallet Method & Balance Box */}
              <div className="p-4 rounded-xl bg-white dark:bg-card border border-slate-200 dark:border-border space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <div className="p-2 rounded-xl bg-[#ee4d2d]/10 text-[#ee4d2d]">
                      <Wallet className="w-5 h-5" aria-hidden="true" />
                    </div>
                    <div>
                      <span className="text-xs font-bold text-slate-900 dark:text-foreground block">{t('shopeePhysical.paymentWalletLabel')}</span>
                      <span className="text-[11px] text-slate-500 dark:text-muted-foreground">{t('checkoutModal.autoPayment')}</span>
                    </div>
                  </div>
                  <div className="text-right">
                    <span className="text-[10px] text-slate-500 dark:text-muted-foreground uppercase font-bold tracking-wider block">{t('checkoutModal.currentBalance')}</span>
                    <span className="text-sm font-black font-display text-[#ee4d2d]">{formatOrderMoney(userBalance)}</span>
                  </div>
                </div>

                {/* Total Calculation Row */}
                <div className="space-y-2">
                  {isEscalating ? (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-muted/40 border border-slate-200 dark:border-border flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-muted-foreground">
                        {t('checkoutModal.turnPriceRow', { turn: Number(escalatingData.completed_count) + 1 })}
                      </span>
                      <span className="font-mono font-bold text-amber-700 dark:text-amber-300">
                        {formatOrderMoney(totalPrice)}
                      </span>
                    </div>
                  ) : (
                    <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-muted/40 border border-slate-200 dark:border-border flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-muted-foreground">
                        {isPhysical
                          ? t('checkoutModal.listedPricePhysical', { qty: safeQty, unitPrice: formatCurrency(effectiveRegularPrice) })
                          : t('checkoutModal.listedPriceDigital', { qty: safeQty, unitPrice: formatCore(effectiveRegularPrice) })}
                      </span>
                      <span className="font-mono font-bold text-slate-900 dark:text-foreground">
                        {formatOrderMoney(effectiveRegularPrice * safeQty)}
                      </span>
                    </div>
                  )}

                  {!isEscalating && isFirstPurchaseEligible && totalDiscountAmount > 0 && (
                    <div className="p-2.5 rounded-xl bg-rose-50 dark:bg-rose-500/10 border border-rose-200 dark:border-rose-500/25 flex flex-col gap-1 text-xs">
                      <div className="flex items-center justify-between text-rose-700 dark:text-rose-400 font-bold">
                        <div className="flex items-center gap-1.5">
                          <Sparkles className="w-3.5 h-3.5 text-[#ee4d2d] animate-pulse" aria-hidden="true" />
                          <span>{t('checkoutModal.firstPurchaseOfferLabel')}</span>
                        </div>
                        <span>−{formatOrderMoney(totalDiscountAmount)}</span>
                      </div>
                      <p className="text-[10px] text-slate-600 dark:text-muted-foreground italic">
                        {t('checkoutModal.firstPurchaseOnceNote')}
                      </p>
                    </div>
                  )}

                  {isPhysical && (
                    <div className="pt-1 border-t border-slate-200 dark:border-border/70 space-y-1.5 text-xs">
                      <div className="text-[11px] font-bold text-slate-900 dark:text-foreground uppercase tracking-wider">
                        {t('shopeePhysical.paymentDetailsTitle')}
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-muted-foreground">
                        <span>{t('shopeePhysical.subtotalProducts')} ({safeQty})</span>
                        <span className="font-mono text-slate-900 dark:text-foreground">{formatCurrency(effectiveRegularPrice * safeQty)}</span>
                      </div>
                      <div className="flex items-center justify-between text-slate-600 dark:text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Truck className="w-3.5 h-3.5 text-[#00bfa5]" aria-hidden="true" />
                          {t('shopeePhysical.subtotalShipping')} ({CARRIERS[selectedCarrier]?.shortName})
                        </span>
                        <span className="font-mono text-slate-900 dark:text-foreground">
                          {rawShippingFee === 0 ? t('shopeePhysical.zeroShippingLabel') : formatCurrency(rawShippingFee)}
                        </span>
                      </div>
                      {voucherStacking.productDiscount > 0 && (
                        <div className="flex items-center justify-between text-[#ee4d2d]">
                          <span>{t('shopeePhysical.discountVoucher')}</span>
                          <span className="font-mono font-semibold">-{formatCurrency(voucherStacking.productDiscount)}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {!isPhysical && voucherStacking.totalSavings > 0 && (
                    <div className="p-2.5 rounded-xl bg-orange-50 dark:bg-orange-500/10 border border-orange-200 dark:border-orange-500/20 flex items-center justify-between text-xs">
                      <span className="text-[#ee4d2d] font-semibold flex items-center gap-1.5">
                        <Ticket className="w-3.5 h-3.5" aria-hidden="true" /> {t('shopeePhysical.voucherSectionTitle')}:
                      </span>
                      <span className="font-mono font-bold text-[#ee4d2d]">
                        -{formatCore(voucherStacking.totalSavings)}
                      </span>
                    </div>
                  )}

                  <div className="p-3 rounded-xl border flex items-center justify-between text-xs bg-[#ee4d2d]/8 border-[#ee4d2d]/30">
                    <span className="font-bold text-slate-900 dark:text-foreground">{t('shopeePhysical.grandTotalLabel')}:</span>
                    <span className="font-display font-black text-lg text-[#ee4d2d]">
                      {formatOrderMoney(finalGrandTotal)}
                    </span>
                  </div>
                </div>

                {!isPriceValid ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300/70 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-400 space-y-2">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold">{t('checkoutModal.updatingPriceTitle')}</p>
                        <p className="text-[11px] text-slate-600 dark:text-muted-foreground mt-0.5 leading-relaxed">
                          {t('checkoutModal.updatingPriceHint')}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : !isBalanceEnough ? (
                  <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-500/10 border border-amber-300/70 dark:border-amber-500/30 text-xs text-amber-800 dark:text-amber-400 space-y-2.5">
                    <div className="flex items-start gap-2">
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <div>
                        <p className="font-bold">{t('checkoutModal.insufficientBalanceTitle')}</p>
                        <p className="text-[11px] text-slate-600 dark:text-muted-foreground mt-0.5 leading-relaxed">
                          {t('checkoutModal.insufficientNeedLabel')}{' '}
                          <strong className="text-slate-900 dark:text-foreground font-bold">{formatOrderMoney(finalGrandTotal)}</strong>,{' '}
                          {t('checkoutModal.insufficientCurrentLabel')}{' '}
                          <strong className="text-slate-900 dark:text-foreground font-bold">{formatOrderMoney(userBalance)}</strong>.{' '}
                          {t('checkoutModal.insufficientShortLabel')}{' '}
                          <strong className="text-[#ee4d2d] font-bold">{formatOrderMoney(finalGrandTotal - userBalance)}</strong>.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={handleOpenTopup}
                      className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:opacity-95 text-slate-950 font-bold text-xs transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-xs"
                    >
                      <PlusCircle className="w-4 h-4" aria-hidden="true" />
                      <span>{t('checkoutModal.topupNowBtn')}</span>
                    </button>
                  </div>
                ) : (
                  <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-200 dark:border-emerald-500/20 text-xs text-emerald-700 dark:text-emerald-400 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <CheckCircle2 className="w-4 h-4 shrink-0" aria-hidden="true" />
                      <span className="font-semibold">{t('checkoutModal.balanceSufficient')}</span>
                    </div>
                    <span className="text-[11px] text-slate-600 dark:text-muted-foreground font-mono shrink-0">
                      {t('checkoutModal.afterOrderBalance', { amount: formatOrderMoney(userBalance - finalGrandTotal) })}
                    </span>
                  </div>
                )}
              </div>

              {/* Guarantees */}
              <div className="grid grid-cols-2 gap-2.5 text-[11px] text-slate-600 dark:text-muted-foreground">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-muted/30 border border-slate-200 dark:border-border flex items-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>{t('checkoutModal.warranty100')}</span>
                </div>
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-muted/30 border border-slate-200 dark:border-border flex items-center gap-1.5">
                  {isPhysical ? (
                    <Truck className="w-3.5 h-3.5 text-[#00bfa5] shrink-0" aria-hidden="true" />
                  ) : (
                    <Zap className="w-3.5 h-3.5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                  )}
                  <span>{isPhysical ? t('shopeePhysical.nationwideShip') : t('shopeePhysical.instant0s')}</span>
                </div>
              </div>

              {isRiskHighUnacked && isBalanceEnough && (
                <p className="text-[11px] font-semibold text-orange-600 dark:text-orange-400 text-center">
                  {t('shopRisk.highAckRequiredHint')}
                </p>
              )}

              {/* Action Button */}
              <button
                type="button"
                onClick={!isBalanceEnough ? handleOpenTopup : handlePayWithWallet}
                disabled={isProcessing || maxStock <= 0 || !isPriceValid || isRiskChecking || isRiskBlocked || (isBalanceEnough && isRiskHighUnacked)}
                className={`w-full min-h-[48px] py-3.5 rounded-xl font-display font-bold text-sm transition-all cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 ${
                  !isBalanceEnough
                    ? 'bg-gradient-to-r from-amber-500 via-amber-600 to-orange-500 hover:opacity-95 text-slate-950 font-black shadow-sm'
                    : isEscalating
                    ? 'bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 hover:from-amber-400 hover:to-orange-500 text-slate-950 font-black shadow-sm'
                    : 'bg-[#ee4d2d] hover:bg-[#d73211] text-white shadow-md shadow-orange-500/20'
                }`}
              >
                {!isBalanceEnough ? (
                  <PlusCircle className="w-4 h-4 text-slate-950" aria-hidden="true" />
                ) : isEscalating ? (
                  <Zap className="w-4 h-4 fill-slate-950 text-slate-950" aria-hidden="true" />
                ) : isPhysical ? (
                  <Truck className="w-4 h-4 text-white" aria-hidden="true" />
                ) : (
                  <Sparkles className="w-4 h-4 text-[#ffe97a]" aria-hidden="true" />
                )}
                <span>
                  {isProcessing
                    ? t('checkoutModal.btnProcessingOrder')
                    : maxStock <= 0
                    ? t('shopeePhysical.outOfStock')
                    : !isPriceValid
                    ? t('checkoutModal.btnUpdatingPrice')
                    : !isBalanceEnough
                    ? t('checkoutModal.btnInsufficientTopup', { shortage: formatOrderMoney(finalGrandTotal - userBalance) })
                    : isEscalating
                    ? t('checkoutModal.btnConfirmTierPrice', { amount: formatOrderMoney(finalGrandTotal) })
                    : isPhysical
                    ? t('shopeePhysical.placeOrderPhysical', { amount: formatCurrency(finalGrandTotal) })
                    : (safeQty > 1
                        ? t('checkoutModal.btnConfirmDigitalMulti', { qty: safeQty, amount: formatCore(finalGrandTotal) })
                        : t('checkoutModal.btnConfirmDigitalSingle', { amount: formatCore(finalGrandTotal) }))}
                </span>
              </button>
              {isPhysical && (
                <p className="text-[10px] text-center text-slate-500 dark:text-muted-foreground">
                  {t('shopeePhysical.placeOrderNote')}
                </p>
              )}
                </>
              ) : (
                <div className="p-4 rounded-2xl bg-amber-50 dark:bg-amber-500/10 border border-amber-200 dark:border-amber-500/25 space-y-2 text-xs">
                  <div className="font-bold text-amber-900 dark:text-amber-300 flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{t('pw.noGatewayTitle')}</span>
                  </div>
                  <p className="text-[11px] text-slate-700 dark:text-slate-300 leading-relaxed">
                    {t('pw.noGatewayDesc')}
                  </p>
                </div>
              )}
              </>)}
            </div>
          )}
        </div>
      </AccessibleModalShell>

    {/* Slippage Protection Dialog (Nested Top Layer <dialog>) */}
    {priceEscalatedDialog && (
      <AccessibleModalShell
        isOpen={Boolean(priceEscalatedDialog)}
        onClose={() => setPriceEscalatedDialog(null)}
        labelledBy="slippage-protection-title"
        backdropTone="dark"
        containerClassName="items-center justify-center p-4 animate-fade-in"
        panelClassName="w-full max-w-md bg-white dark:bg-card border border-amber-400/70 dark:border-amber-500/50 rounded-2xl p-5 sm:p-6 shadow-2xl animate-scale-in space-y-4"
      >
          <div className="w-12 h-12 rounded-2xl bg-amber-100 dark:bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center mx-auto border border-amber-300 dark:border-amber-500/40">
            <Zap className="w-6 h-6 animate-pulse" aria-hidden="true" />
          </div>
          <div className="text-center space-y-1">
            <h1 id="slippage-protection-title" className="font-heading font-extrabold text-base sm:text-lg text-slate-900 dark:text-foreground">
              {t('checkoutModal.escalatedDialogTitle')}
            </h1>
            <p className="text-xs text-slate-600 dark:text-muted-foreground leading-relaxed">
              {t('checkoutModal.escalatedDialogBody', {
                oldPrice: formatOrderMoney(priceEscalatedDialog.oldPrice),
                newPrice: formatOrderMoney(priceEscalatedDialog.newPrice),
              })}
            </p>
          </div>
          <div className="p-3 rounded-xl bg-orange-50 dark:bg-muted/50 border border-orange-200 dark:border-border text-center space-y-1">
            <span className="text-[11px] text-slate-600 dark:text-muted-foreground uppercase font-bold tracking-wider">{t('checkoutModal.newTurnPriceLabel')}</span>
            <p className="font-display font-black text-2xl text-[#ee4d2d]">
              {formatOrderMoney(priceEscalatedDialog.newPrice)}
            </p>
          </div>
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => setPriceEscalatedDialog(null)}
              className="flex-1 min-h-[44px] py-3 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-muted dark:hover:bg-muted/80 text-slate-800 dark:text-foreground text-xs font-semibold cursor-pointer transition-all"
            >
              {t('common.cancel')}
            </button>
            <button
              type="button"
              onClick={() => handleAcceptNewEscalatedPrice(priceEscalatedDialog.newPrice)}
              className="flex-1 min-h-[44px] py-3 px-3 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white font-bold text-xs shadow-sm cursor-pointer transition-all"
            >
              {t('checkoutModal.acceptNewPriceBtn')}
            </button>
          </div>
      </AccessibleModalShell>
    )}

    {isCouponModalOpen && (
      <ShopeeCouponModal
        isOpen={isCouponModalOpen}
        onClose={() => setIsCouponModalOpen(false)}
        productTotal={totalPrice}
        isPhysical={isPhysical}
        sellerId={isSellerProduct ? String((liveProduct as any)?.seller_id || (product as any)?.seller_id || '') : undefined}
        initialPlatformVoucher={selectedPlatformVoucher}
        initialShopVoucher={selectedShopVoucher}
        onApply={(pv, sv) => {
          setSelectedPlatformVoucher(pv);
          setSelectedShopVoucher(sv);
        }}
      />
    )}

    {isTrackingModalOpen && (
      <ShippingTrackingModal
        isOpen={isTrackingModalOpen}
        onClose={() => setIsTrackingModalOpen(false)}
        initialShippingOrder={trackingModalOrder}
        trackingCode={trackingModalOrder?.trackingCode || completedOrder?.tracking_code}
        orderId={trackingModalOrder?.orderId || completedOrder?.id}
      />
    )}
  </>,
  document.body
);
};
