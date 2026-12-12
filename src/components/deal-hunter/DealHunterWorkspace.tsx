import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowUpRight,
  Award,
  Check,
  ClipboardPaste,
  Copy,
  ExternalLink,
  History,
  Lock,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Store,
  Tag,
  TrendingDown,
  Video,
  Wallet,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { formatCurrency, formatDateTime, formatNumber } from '../../utils/formatUtils';
import { PHYSICAL_DEFAULT_IMAGE_URL, applyImageFallback, sanitizeImageUrl } from '../../utils/safeImageUrl';

export interface DealHunterMechanisms {
  internal_shop_match: boolean;
  cross_platform_compare: boolean;
  core_cashback: boolean;
  hidden_vouchers: boolean;
  video_live_deals: boolean;
}

export interface DealHunterSampleLink {
  url: string;
  platform: 'SHOPEE' | 'TIKTOK';
  label?: string;
}

export interface DealHunterConfigState {
  surface_enabled: boolean;
  master_enabled: boolean;
  public_page_enabled: boolean;
  credential_mode: 'PLATFORM_POOL' | 'SELLER_CUSTOM';
  seller_name: string;
  seller_slug: string;
  effective_mechanisms: DealHunterMechanisms;
  sample_links: DealHunterSampleLink[];
}

export interface NormalizedDealOffer {
  id: string;
  platform: 'SHOPEE' | 'TIKTOK' | 'INTERNAL';
  title: string;
  imageUrl: string;
  shopName: string;
  sellerSlug: string;
  internalProductId: string;
  isMall: boolean;
  ratingStar: number;
  soldCount: number;
  listedPriceVnd: number;
  originalPriceVnd: number;
  voucherDiscountVnd: number;
  videoLiveDiscountVnd: number;
  estimatedCashbackCore: number;
  netEffectivePriceVnd: number;
  outboundUrl: string;
  videoLiveDealUrl: string;
}

export interface NormalizedDealVoucher {
  id: string;
  platform: 'SHOPEE' | 'TIKTOK';
  code: string;
  title: string;
  discountType: 'PERCENT' | 'FIXED';
  discountValue: number;
  maxDiscountVnd: number;
  minOrderVnd: number;
  estimatedDiscountVnd: number;
}

export interface DealHunterResolveState {
  clickCode: string;
  inputPlatform: 'SHOPEE' | 'TIKTOK';
  credentialMode: 'PLATFORM_POOL' | 'SELLER_CUSTOM';
  effectiveMechanisms: DealHunterMechanisms;
  sourceOffer: NormalizedDealOffer | null;
  internalMatches: NormalizedDealOffer[];
  crossPlatformOffers: NormalizedDealOffer[];
  matchedVouchers: NormalizedDealVoucher[];
  videoLiveDeals: NormalizedDealOffer[];
}

export interface DealHunterWorkspaceProps {
  sellerSlug?: string;
  sellerNameOverride?: string;
  currentUser?: any;
  onOpenLogin?: () => void;
  onNavigateHome?: () => void;
  onNavigateStore?: () => void;
  onNavigateInternalStoreSlug?: (slug: string, productId?: string) => void;
  embeddedInShop?: boolean;
}

const DEFAULT_MECHANISMS: DealHunterMechanisms = {
  internal_shop_match: false,
  cross_platform_compare: false,
  core_cashback: false,
  hidden_vouchers: false,
  video_live_deals: false,
};

function readStoredAuthToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return (
      window.localStorage.getItem('pine_auth_token') ||
      window.sessionStorage.getItem('pine_auth_token') ||
      ''
    );
  } catch {
    return '';
  }
}

const ALLOWED_DEAL_OUTBOUND_HOSTS = new Set<string>([
  'shopee.vn',
  'www.shopee.vn',
  's.shopee.vn',
  'shp.ee',
  'vn.shp.ee',
  'sv.shopee.vn',
  'tiktok.com',
  'www.tiktok.com',
  'vt.tiktok.com',
  'vm.tiktok.com',
  'shop.tiktok.com',
  'fast.accesstrade.com.vn',
  'go.isclix.com',
  'pub.accesstrade.vn',
  'affiliate.shopee.vn',
]);

export function sanitizeSafeDealOutboundUrl(rawInput: unknown): string {
  const raw = typeof rawInput === 'string' ? rawInput.trim() : '';
  if (!raw) return '';
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return '';
    if (parsed.username || parsed.password || parsed.port) return '';
    const host = parsed.hostname.toLowerCase();
    if (!ALLOWED_DEAL_OUTBOUND_HOSTS.has(host)) {
      return '';
    }
    return parsed.toString();
  } catch {
    return '';
  }
}

function normalizePlatformTag(raw: unknown): 'SHOPEE' | 'TIKTOK' | 'INTERNAL' {
  const up = String(raw || '').trim().toUpperCase();
  if (up.includes('TIKTOK')) return 'TIKTOK';
  if (up.includes('INTERNAL') || up.includes('MALL') || up.includes('SELLER')) return 'INTERNAL';
  return 'SHOPEE';
}

function normalizeMechanisms(raw: any): DealHunterMechanisms {
  if (!raw || typeof raw !== 'object') return { ...DEFAULT_MECHANISMS };
  return {
    internal_shop_match: Boolean(raw.internal_shop_match ?? raw.mech_internal_shop_match),
    cross_platform_compare: Boolean(raw.cross_platform_compare ?? raw.mech_cross_platform_compare),
    core_cashback: Boolean(raw.core_cashback ?? raw.mech_core_cashback),
    hidden_vouchers: Boolean(raw.hidden_vouchers ?? raw.mech_hidden_vouchers),
    video_live_deals: Boolean(raw.video_live_deals ?? raw.mech_video_live_deals),
  };
}

function normalizeSampleLinks(rawList: unknown): DealHunterSampleLink[] {
  if (!Array.isArray(rawList)) return [];
  const out: DealHunterSampleLink[] = [];
  for (const entry of rawList) {
    if (typeof entry === 'string') {
      const safe = sanitizeSafeDealOutboundUrl(entry);
      if (safe) {
        out.push({
          url: safe,
          platform: safe.toLowerCase().includes('tiktok') ? 'TIKTOK' : 'SHOPEE',
        });
      }
    } else if (entry && typeof entry === 'object') {
      const obj = entry as Record<string, unknown>;
      const safe = sanitizeSafeDealOutboundUrl(obj.url || obj.target_url || obj.sample_url);
      if (safe) {
        const plat =
          String(obj.platform || '').toUpperCase().includes('TIKTOK') ||
          safe.toLowerCase().includes('tiktok')
            ? 'TIKTOK'
            : 'SHOPEE';
        out.push({
          url: safe,
          platform: plat,
          label: typeof obj.label === 'string' && obj.label.trim() ? obj.label.trim() : undefined,
        });
      }
    }
  }
  return out.slice(0, 6);
}

function normalizeOfferRecord(
  raw: any,
  idx: number,
  defaultPlatform: 'SHOPEE' | 'TIKTOK' | 'INTERNAL',
  mechs: DealHunterMechanisms,
  credentialMode: 'PLATFORM_POOL' | 'SELLER_CUSTOM'
): NormalizedDealOffer | null {
  if (!raw || typeof raw !== 'object') return null;
  const platform =
    defaultPlatform === 'INTERNAL'
      ? 'INTERNAL'
      : normalizePlatformTag(raw.platform || defaultPlatform);

  const listedPriceVnd = Math.max(
    0,
    Math.round(
      Number(
        raw.listed_price_vnd ??
          raw.price_vnd ??
          raw.price_core ??
          raw.listedPriceVnd ??
          0
      ) || 0
    )
  );
  const originalPriceVnd = Math.max(
    listedPriceVnd,
    Math.round(
      Number(
        raw.original_price_vnd ??
          raw.original_price_core ??
          raw.originalPriceVnd ??
          listedPriceVnd
      ) || listedPriceVnd
    )
  );
  const voucherDiscountVnd = mechs.hidden_vouchers
    ? Math.max(
        0,
        Math.round(
          Number(
            raw.matched_voucher_discount_vnd ??
              raw.voucher_discount_vnd ??
              raw.voucherDiscountVnd ??
              0
          ) || 0
        )
      )
    : 0;
  const videoLiveDiscountVnd = mechs.video_live_deals
    ? Math.max(
        0,
        Math.round(
          Number(raw.video_live_discount_vnd ?? raw.videoLiveDiscountVnd ?? 0) || 0
        )
      )
    : 0;
  const estimatedCashbackCore =
    mechs.core_cashback && credentialMode !== 'SELLER_CUSTOM'
      ? Math.max(
          0,
          Math.round(
            Number(
              raw.estimated_cashback_core ??
                raw.buyer_cashback_core ??
                raw.cashback_core ??
                0
            ) || 0
          )
        )
      : 0;

  const explicitNet = Number(raw.net_effective_price_vnd ?? raw.netEffectivePriceVnd);
  const computedNet = Math.max(0, listedPriceVnd - voucherDiscountVnd - estimatedCashbackCore);
  const netEffectivePriceVnd =
    Number.isFinite(explicitNet) && explicitNet >= 0 && listedPriceVnd > 0
      ? Math.round(explicitNet)
      : computedNet;

  const rawImg = sanitizeImageUrl(
    typeof (raw.image_url ?? raw.cover_url ?? raw.imageUrl) === 'string'
      ? String(raw.image_url ?? raw.cover_url ?? raw.imageUrl)
      : ''
  );

  return {
    id: String(raw.id || raw.offer_id || raw.product_id || raw.external_item_id || `${platform}_${idx}`),
    platform,
    title: String(raw.title || raw.name || raw.extracted_title || '').trim(),
    imageUrl: rawImg || PHYSICAL_DEFAULT_IMAGE_URL,
    shopName: String(raw.shop_name || raw.seller_name || raw.store_name || '').trim(),
    sellerSlug: String(raw.seller_slug || raw.store_slug || '').trim(),
    internalProductId: String(raw.product_id || raw.linked_internal_product_id || raw.id || '').trim(),
    isMall: Boolean(raw.is_mall || raw.is_official || raw.seller_verified),
    ratingStar: Math.min(5, Math.max(0, Number(raw.rating_star ?? raw.avg_rating ?? 4.9) || 4.9)),
    soldCount: Math.max(0, Math.round(Number(raw.sold_count ?? raw.sales_count ?? 0) || 0)),
    listedPriceVnd,
    originalPriceVnd,
    voucherDiscountVnd,
    videoLiveDiscountVnd,
    estimatedCashbackCore,
    netEffectivePriceVnd,
    outboundUrl: sanitizeSafeDealOutboundUrl(
      raw.outbound_url || raw.affiliate_url || raw.target_url || raw.custom_affiliate_url || raw.url
    ),
    videoLiveDealUrl: mechs.video_live_deals
      ? sanitizeSafeDealOutboundUrl(raw.video_live_deal_url || raw.video_url)
      : '',
  };
}

function normalizeVoucherRecord(raw: any, idx: number): NormalizedDealVoucher | null {
  if (!raw || typeof raw !== 'object') return null;
  const code = String(raw.code || '').trim();
  if (!code) return null;
  const plat = String(raw.platform || '').toUpperCase().includes('TIKTOK') ? 'TIKTOK' : 'SHOPEE';
  const discountType = String(raw.discount_type || 'PERCENT').toUpperCase() === 'FIXED' ? 'FIXED' : 'PERCENT';
  return {
    id: String(raw.id || `v_${idx}_${code}`),
    platform: plat,
    code,
    title: String(raw.title || code).trim(),
    discountType,
    discountValue: Math.max(0, Math.round(Number(raw.discount_value || 0))),
    maxDiscountVnd: Math.max(0, Math.round(Number(raw.max_discount_vnd || 0))),
    minOrderVnd: Math.max(0, Math.round(Number(raw.min_order_vnd || 0))),
    estimatedDiscountVnd: Math.max(
      0,
      Math.round(
        Number(
          raw.computed_discount_vnd ??
            raw.estimated_discount_vnd ??
            raw.discount_amount_vnd ??
            0
        )
      )
    ),
  };
}

export const DealHunterWorkspace: React.FC<DealHunterWorkspaceProps> = ({
  sellerSlug,
  sellerNameOverride,
  currentUser,
  onOpenLogin,
  onNavigateHome,
  onNavigateStore,
  onNavigateInternalStoreSlug,
  embeddedInShop = false,
}) => {
  const { t, language } = useLanguage();
  const { brand, platformWalletEnabled } = useBrand();
  const coreUnit = brand?.coreUnitName || 'Core';
  const brandName = brand?.brandName || 'Universal Mall';
  const langPrefix = getStorefrontLangPrefix(language);

  const [configStatus, setConfigStatus] = useState<'loading' | 'ready' | 'disabled'>('loading');
  const [configState, setConfigState] = useState<DealHunterConfigState | null>(null);
  const [activePanel, setActivePanel] = useState<'hunt' | 'cashback'>('hunt');

  const [inputText, setInputText] = useState<string>('');
  const [pasteFeedback, setPasteFeedback] = useState<string>('');
  const [resolving, setResolving] = useState<boolean>(false);
  const [resolveError, setResolveError] = useState<string>('');
  const [resolveResult, setResolveResult] = useState<DealHunterResolveState | null>(null);
  const [copiedVoucherId, setCopiedVoucherId] = useState<string>('');

  const [cashbackLoading, setCashbackLoading] = useState<boolean>(false);
  const [cashbackData, setCashbackData] = useState<{
    pending_core: number;
    approved_core: number;
    total_clicks: number;
    conversions: any[];
    clicks: any[];
  } | null>(null);

  const resolveSeqRef = useRef<number>(0);
  const resolveAbortRef = useRef<AbortController | null>(null);
  const cashbackSeqRef = useRef<number>(0);
  const pasteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Clean up timers & in-flight requests on unmount
  useEffect(() => {
    if (!platformWalletEnabled && activePanel === 'cashback') {
      setActivePanel('hunt');
    }
  }, [platformWalletEnabled, activePanel]);

  useEffect(() => {
    return () => {
      if (resolveAbortRef.current) resolveAbortRef.current.abort();
      if (pasteTimerRef.current) clearTimeout(pasteTimerRef.current);
    };
  }, []);

  // 1. Load public/sub-shop Deal Hunter configuration (no-store, fail-closed)
  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    setConfigStatus('loading');
    setResolveResult(null);
    setResolveError('');

    const qs = sellerSlug ? `?seller_slug=${encodeURIComponent(sellerSlug)}` : '';
    fetch(`/api/deal-hunter/config${qs}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (!active) return;
        if (!payload?.success || payload.surface_enabled !== true) {
          setConfigState(null);
          setConfigStatus('disabled');
          return;
        }
        const sellerObj = payload.seller && typeof payload.seller === 'object' ? payload.seller : null;
        const credMode =
          String(sellerObj?.credential_mode || payload.credential_mode || 'PLATFORM_POOL').toUpperCase() ===
          'SELLER_CUSTOM'
            ? 'SELLER_CUSTOM'
            : 'PLATFORM_POOL';
        const mechs = normalizeMechanisms(payload.effective_mechanisms);
        if (credMode === 'SELLER_CUSTOM' || !platformWalletEnabled) {
          mechs.core_cashback = false;
        }
        setConfigState({
          surface_enabled: true,
          master_enabled: payload.master_enabled !== false,
          public_page_enabled: payload.public_page_enabled !== false,
          credential_mode: credMode,
          seller_name: String(sellerObj?.name || sellerNameOverride || '').trim(),
          seller_slug: String(sellerObj?.slug || sellerSlug || '').trim(),
          effective_mechanisms: mechs,
          sample_links: normalizeSampleLinks(payload.sample_links),
        });
        setConfigStatus('ready');
      })
      .catch((err: any) => {
        if (!active || err?.name === 'AbortError') return;
        setConfigState(null);
        setConfigStatus('disabled');
      });

    return () => {
      active = false;
      controller.abort();
    };
  }, [sellerSlug, sellerNameOverride]);

  // 2. Load buyer's pending & approved Core cashback when tab is selected and token exists
  const loadMyCashback = useCallback(() => {
    const token = readStoredAuthToken();
    if (!token && !currentUser) {
      setCashbackData(null);
      return;
    }
    const seq = ++cashbackSeqRef.current;
    setCashbackLoading(true);
    const headers: Record<string, string> = {};
    if (token) headers.Authorization = `Bearer ${token}`;

    fetch('/api/deal-hunter/my-cashback', {
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(10000),
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload: any) => {
        if (seq !== cashbackSeqRef.current) return;
        if (!payload?.success) {
          setCashbackData(null);
          return;
        }
        setCashbackData({
          pending_core: Math.max(0, Math.round(Number(payload.summary?.pending_core || 0))),
          approved_core: Math.max(0, Math.round(Number(payload.summary?.approved_core || 0))),
          total_clicks: Math.max(0, Math.round(Number(payload.summary?.total_clicks || 0))),
          conversions: Array.isArray(payload.conversions) ? payload.conversions : [],
          clicks: Array.isArray(payload.clicks) ? payload.clicks : [],
        });
      })
      .catch(() => {
        if (seq !== cashbackSeqRef.current) return;
        setCashbackData(null);
      })
      .finally(() => {
        if (seq === cashbackSeqRef.current) {
          setCashbackLoading(false);
        }
      });
  }, [currentUser]);

  useEffect(() => {
    if (activePanel === 'cashback') {
      loadMyCashback();
    }
  }, [activePanel, loadMyCashback]);

  // 3. Resolve Shopee / TikTok URL
  const executeResolve = useCallback(
    async (rawText: string) => {
      const trimmed = String(rawText || '').trim();
      if (!trimmed) {
        setResolveError(t('dealHunter.errEmptyInput'));
        return;
      }

      if (resolveAbortRef.current) {
        resolveAbortRef.current.abort();
      }
      const controller = new AbortController();
      resolveAbortRef.current = controller;
      const seq = ++resolveSeqRef.current;

      setResolving(true);
      setResolveError('');

      try {
        const token = readStoredAuthToken();
        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
        };
        if (token) headers.Authorization = `Bearer ${token}`;

        const res = await fetch('/api/deal-hunter/resolve', {
          method: 'POST',
          headers,
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify({
            input_text: trimmed,
            ...(sellerSlug ? { seller_slug: sellerSlug } : {}),
          }),
        });

        const payload: any = await res.json().catch(() => null);
        if (seq !== resolveSeqRef.current) return;

        if (!res.ok || !payload?.success) {
          if (res.status === 429) {
            setResolveError(t('dealHunter.errRateLimited'));
          } else if (res.status === 403 || payload?.code === 'SURFACE_DISABLED' || payload?.code === 'DEAL_HUNTER_DISABLED') {
            setResolveError(t('dealHunter.errSurfaceDisabled'));
            setConfigStatus('disabled');
          } else if (res.status === 400) {
            setResolveError(t('dealHunter.errInvalidUrl'));
          } else {
            setResolveError(t('dealHunter.errResolveFailed'));
          }
          return;
        }

        const credMode: 'PLATFORM_POOL' | 'SELLER_CUSTOM' =
          String(payload.credential_mode || configState?.credential_mode || 'PLATFORM_POOL').toUpperCase() ===
          'SELLER_CUSTOM'
            ? 'SELLER_CUSTOM'
            : 'PLATFORM_POOL';

        const effMechs = normalizeMechanisms(
          payload.effective_mechanisms || configState?.effective_mechanisms
        );
        if (credMode === 'SELLER_CUSTOM' || !platformWalletEnabled) {
          effMechs.core_cashback = false;
        }

        const inputPlatform: 'SHOPEE' | 'TIKTOK' =
          String(payload.parsed?.platform || payload.source_offer?.platform || '').toUpperCase() === 'TIKTOK'
            ? 'TIKTOK'
            : 'SHOPEE';

        const sourceOffer = payload.source_offer
          ? normalizeOfferRecord(payload.source_offer, 0, inputPlatform, effMechs, credMode)
          : payload.parsed
          ? normalizeOfferRecord(
              {
                id: payload.parsed.external_item_id || 'source_parsed',
                platform: inputPlatform,
                title:
                  payload.parsed.extracted_title ||
                  payload.parsed.normalized_query ||
                  (Array.isArray(payload.parsed.extracted_keywords)
                    ? payload.parsed.extracted_keywords.join(' ')
                    : payload.parsed.extracted_keywords) ||
                  payload.parsed.resolved_url ||
                  payload.parsed.canonical_url ||
                  trimmed,
                outbound_url:
                  payload.parsed.outbound_url ||
                  payload.parsed.resolved_url ||
                  payload.parsed.canonical_url,
                listed_price_vnd: 0,
              },
              0,
              inputPlatform,
              effMechs,
              credMode
            )
          : null;

        const internalMatches = effMechs.internal_shop_match && Array.isArray(payload.internal_matches)
          ? payload.internal_matches
              .map((item: any, idx: number) =>
                normalizeOfferRecord(item, idx, 'INTERNAL', effMechs, credMode)
              )
              .filter((x: NormalizedDealOffer | null): x is NormalizedDealOffer => Boolean(x && x.title))
          : [];

        const crossPlatformOffers =
          effMechs.cross_platform_compare && Array.isArray(payload.cross_platform_offers)
            ? payload.cross_platform_offers
                .map((item: any, idx: number) =>
                  normalizeOfferRecord(item, idx, inputPlatform, effMechs, credMode)
                )
                .filter((x: NormalizedDealOffer | null): x is NormalizedDealOffer => Boolean(x && x.title))
            : [];

        const matchedVouchers = effMechs.hidden_vouchers && Array.isArray(payload.matched_vouchers)
          ? payload.matched_vouchers
              .map((item: any, idx: number) => normalizeVoucherRecord(item, idx))
              .filter((x: NormalizedDealVoucher | null): x is NormalizedDealVoucher => Boolean(x))
          : [];

        const videoLiveDeals = effMechs.video_live_deals && Array.isArray(payload.video_live_deals)
          ? payload.video_live_deals
              .map((item: any, idx: number) =>
                normalizeOfferRecord(item, idx, inputPlatform, effMechs, credMode)
              )
              .filter(
                (x: NormalizedDealOffer | null): x is NormalizedDealOffer =>
                  Boolean(x && x.title && (x.videoLiveDealUrl || x.outboundUrl))
              )
          : [];

        setResolveResult({
          clickCode: String(payload.click_code || '').trim(),
          inputPlatform,
          credentialMode: credMode,
          effectiveMechanisms: effMechs,
          sourceOffer,
          internalMatches,
          crossPlatformOffers,
          matchedVouchers,
          videoLiveDeals,
        });
      } catch (err: any) {
        if (err?.name === 'AbortError' || seq !== resolveSeqRef.current) return;
        setResolveError(t('dealHunter.errResolveFailed'));
      } finally {
        if (seq === resolveSeqRef.current) {
          setResolving(false);
        }
      }
    },
    [sellerSlug, configState, t]
  );

  const handleQuickPaste = async () => {
    if (pasteTimerRef.current) clearTimeout(pasteTimerRef.current);
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
        const clip = await navigator.clipboard.readText();
        if (clip && clip.trim()) {
          setInputText(clip.trim());
          setResolveError('');
          setPasteFeedback(t('dealHunter.pastedToast'));
          pasteTimerRef.current = setTimeout(() => setPasteFeedback(''), 2500);
          return;
        }
      }
      setPasteFeedback(t('dealHunter.pasteDeniedToast'));
    } catch {
      setPasteFeedback(t('dealHunter.pasteDeniedToast'));
    }
    pasteTimerRef.current = setTimeout(() => setPasteFeedback(''), 3200);
  };

  const handleCopyVoucher = (voucher: NormalizedDealVoucher) => {
    try {
      navigator.clipboard?.writeText(voucher.code);
    } catch {}
    setCopiedVoucherId(voucher.id);
    setTimeout(() => {
      setCopiedVoucherId((prev) => (prev === voucher.id ? '' : prev));
    }, 2000);
  };

  // ISSUE-409: Include `t` in ALL useMemo hooks that compute localized strings!
  const activeMechanismPills = useMemo(() => {
    const mechs = resolveResult?.effectiveMechanisms || configState?.effective_mechanisms;
    if (!mechs) return [];
    const pills: { id: string; label: string; toneClass: string }[] = [];
    if (mechs.internal_shop_match) {
      pills.push({
        id: 'internal',
        label: t('dealHunter.mechInternalMatch'),
        toneClass: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
      });
    }
    if (mechs.cross_platform_compare) {
      pills.push({
        id: 'cross',
        label: t('dealHunter.mechCrossPlatform'),
        toneClass: 'bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 border-indigo-500/25',
      });
    }
    if (platformWalletEnabled && mechs.core_cashback) {
      pills.push({
        id: 'cashback',
        label: t('dealHunter.mechCoreCashback', { coreUnit }),
        toneClass: 'bg-orange-500/10 text-[#ee4d2d] dark:text-orange-300 border-orange-500/25',
      });
    }
    if (mechs.hidden_vouchers) {
      pills.push({
        id: 'vouchers',
        label: t('dealHunter.mechHiddenVouchers'),
        toneClass: 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25',
      });
    }
    if (mechs.video_live_deals) {
      pills.push({
        id: 'video',
        label: t('dealHunter.mechVideoLive'),
        toneClass: 'bg-rose-500/10 text-rose-700 dark:text-rose-300 border-rose-500/25',
      });
    }
    return pills;
  }, [resolveResult, configState, coreUnit, platformWalletEnabled, t]);

  const sampleChipViewModels = useMemo(() => {
    const list = configState?.sample_links || [];
    let shopeeIdx = 0;
    let tiktokIdx = 0;
    return list.map((item) => {
      const isTiktok = item.platform === 'TIKTOK';
      const nextIndex = isTiktok ? ++tiktokIdx : ++shopeeIdx;
      const localizedLabel = isTiktok
        ? t('dealHunter.sampleChipTiktok', { index: nextIndex })
        : t('dealHunter.sampleChipShopee', { index: nextIndex });
      return {
        url: item.url,
        platform: item.platform,
        displayLabel: localizedLabel,
      };
    });
  }, [configState, t]);

  // Determine global lowest net effective price across all visible offers (> 0 VND)
  const lowestNetEffectivePriceVnd = useMemo(() => {
    if (!resolveResult) return 0;
    const candidates: number[] = [];
    if (resolveResult.sourceOffer && resolveResult.sourceOffer.netEffectivePriceVnd > 0) {
      candidates.push(resolveResult.sourceOffer.netEffectivePriceVnd);
    }
    for (const item of resolveResult.internalMatches) {
      if (item.netEffectivePriceVnd > 0) candidates.push(item.netEffectivePriceVnd);
    }
    for (const item of resolveResult.crossPlatformOffers) {
      if (item.netEffectivePriceVnd > 0) candidates.push(item.netEffectivePriceVnd);
    }
    if (candidates.length === 0) return 0;
    return Math.min(...candidates);
  }, [resolveResult, t]);

  const renderPlatformBadge = (platform: 'SHOPEE' | 'TIKTOK' | 'INTERNAL') => {
    if (platform === 'TIKTOK') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900">
          <span>{t('dealHunter.platformTiktok')}</span>
        </span>
      );
    }
    if (platform === 'INTERNAL') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-emerald-600 text-white">
          <Store className="w-3 h-3" aria-hidden="true" />
          <span>{t('dealHunter.platformInternal', { brandName })}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-extrabold bg-[#ee4d2d] text-white">
        <span>{t('dealHunter.platformShopee')}</span>
      </span>
    );
  };

  // Loading Skeleton
  if (configStatus === 'loading') {
    return (
      <div
        data-testid="deal-hunter-loading"
        aria-busy="true"
        className="p-6 sm:p-10 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4 animate-pulse"
      >
        <div className="h-5 w-52 rounded-lg bg-slate-200 dark:bg-slate-800" />
        <div className="h-11 w-full rounded-xl bg-slate-100 dark:bg-slate-800/80" />
        <div className="flex flex-wrap gap-2">
          <div className="h-7 w-28 rounded-full bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-7 w-32 rounded-full bg-slate-100 dark:bg-slate-800/70" />
          <div className="h-7 w-28 rounded-full bg-slate-100 dark:bg-slate-800/70" />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {t('dealHunter.loadingConfig')}
        </p>
      </div>
    );
  }

  // Disabled Surface Notice
  if (configStatus === 'disabled' || !configState) {
    return (
      <div
        data-testid="deal-hunter-disabled-notice"
        className="p-8 sm:p-12 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-4 max-w-xl mx-auto"
      >
        <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-500 dark:text-slate-400">
          <Lock className="w-7 h-7" aria-hidden="true" />
        </div>
        <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
          {t('dealHunter.disabledTitle')}
        </h2>
        <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
          {t('dealHunter.disabledDesc')}
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          {onNavigateHome && (
            <button
              type="button"
              onClick={onNavigateHome}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-bold cursor-pointer transition-colors"
            >
              {t('dealHunter.backToMallBtn')}
            </button>
          )}
          {onNavigateStore && (
            <button
              type="button"
              onClick={onNavigateStore}
              className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-bold cursor-pointer transition-colors"
            >
              {t('dealHunter.browseInternalStoreBtn')}
            </button>
          )}
        </div>
      </div>
    );
  }

  const isBuyerLoggedIn = Boolean(currentUser || readStoredAuthToken());
  const sourceBaselineListedVnd = resolveResult?.sourceOffer?.listedPriceVnd || 0;

  return (
    <div data-testid="deal-hunter-workspace" className="w-full max-w-full min-w-0 space-y-5">
      {/* Sub-shop banner & mode notice when embedded inside a partner shop */}
      {(embeddedInShop || sellerSlug) && (
        <div className="p-4 rounded-2xl bg-gradient-to-r from-orange-500/10 via-amber-500/5 to-transparent border border-orange-500/20 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="inline-flex items-center gap-1.5 text-xs font-extrabold text-[#ee4d2d] dark:text-orange-300">
              <Sparkles className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {t('dealHunter.shopContextBadge', {
                  shopName: configState.seller_name || sellerNameOverride || sellerSlug || brandName,
                })}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-300 m-0">
              {t('dealHunter.shopContextDesc')}
            </p>
          </div>
        </div>
      )}

      {configState.credential_mode === 'SELLER_CUSTOM' && (
        <div
          data-testid="deal-hunter-custom-key-notice"
          className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-800 dark:text-amber-300 text-xs font-medium flex items-center gap-2"
        >
          <ShieldCheck className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{t('dealHunter.customKeyNoCashbackNotice', { coreUnit })}</span>
        </div>
      )}

      {/* Top Panel Switcher (Deal Hunter vs My Pending & Approved Core Cashback) & Active Mechanisms */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-3 sm:p-4">
        <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800/90 self-start">
          <button
            type="button"
            data-testid="deal-hunter-tab-hunt"
            onClick={() => setActivePanel('hunt')}
            className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
              activePanel === 'hunt'
                ? 'bg-white dark:bg-slate-900 text-[#ee4d2d] shadow-2xs'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <Search className="w-3.5 h-3.5" aria-hidden="true" />
            <span>{t('dealHunter.tabHuntDeal')}</span>
          </button>

          {platformWalletEnabled && configState.credential_mode !== 'SELLER_CUSTOM' && (
            <button
              type="button"
              data-testid="deal-hunter-tab-cashback"
              onClick={() => setActivePanel('cashback')}
              className={`px-3.5 py-2 rounded-lg text-xs font-extrabold transition-colors cursor-pointer inline-flex items-center gap-1.5 ${
                activePanel === 'cashback'
                  ? 'bg-white dark:bg-slate-900 text-[#ee4d2d] shadow-2xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{t('dealHunter.tabMyCashback', { coreUnit })}</span>
            </button>
          )}
        </div>

        {activeMechanismPills.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 min-w-0">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
              {t('dealHunter.activeMechsLabel')}
            </span>
            {activeMechanismPills.map((pill) => (
              <span
                key={pill.id}
                className={`inline-flex items-center px-2.5 py-1 rounded-full text-[11px] font-bold border ${pill.toneClass}`}
              >
                {pill.label}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* ========================================================================
          PANEL A: PASTE LINK & COMPARE NET EFFECTIVE PRICE
         ======================================================================== */}
      {activePanel === 'hunt' && (
        <div className="space-y-5">
          {/* Dedicated URL Input Card (isolated from main Mall/Shop product search bars) */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void executeResolve(inputText);
            }}
            className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xs space-y-3.5"
          >
            <label
              htmlFor="deal-hunter-dedicated-url-input"
              className="block text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white"
            >
              {t('dealHunter.inputLabel')}
            </label>

            <div className="flex flex-col sm:flex-row items-stretch gap-2.5">
              <div className="relative flex-1 min-w-0">
                <input
                  id="deal-hunter-dedicated-url-input"
                  data-testid="deal-hunter-url-input"
                  type="text"
                  value={inputText}
                  onChange={(e) => {
                    setInputText(e.target.value);
                    if (resolveError) setResolveError('');
                  }}
                  placeholder={t('dealHunter.inputPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full h-12 pl-3.5 pr-20 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#ee4d2d] focus:border-transparent"
                />
                <div className="absolute inset-y-0 right-1.5 flex items-center gap-1">
                  {inputText.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setInputText('');
                        setResolveError('');
                      }}
                      aria-label={t('dealHunter.clearBtn')}
                      title={t('dealHunter.clearBtn')}
                      className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      <X className="w-4 h-4" aria-hidden="true" />
                    </button>
                  )}
                  <button
                    type="button"
                    data-testid="deal-hunter-paste-btn"
                    onClick={handleQuickPaste}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-200/80 hover:bg-slate-300/80 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>{t('dealHunter.pasteBtn')}</span>
                  </button>
                </div>
              </div>

              <button
                type="submit"
                data-testid="deal-hunter-submit-btn"
                disabled={resolving}
                className="h-12 px-5 sm:px-6 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 shrink-0 cursor-pointer transition-colors shadow-sm"
              >
                {resolving ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin" aria-hidden="true" />
                    <span>{t('dealHunter.resolvingBtn')}</span>
                  </>
                ) : (
                  <>
                    <TrendingDown className="w-4 h-4" aria-hidden="true" />
                    <span>{t('dealHunter.resolveBtn')}</span>
                  </>
                )}
              </button>
            </div>

            {pasteFeedback && (
              <p className="text-xs font-semibold text-emerald-700 dark:text-emerald-400 m-0">
                {pasteFeedback}
              </p>
            )}

            {resolveError && (
              <div
                role="alert"
                data-testid="deal-hunter-error"
                className="p-3 rounded-xl bg-red-500/10 border border-red-500/25 text-red-700 dark:text-red-300 text-xs font-semibold flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
                <span>{resolveError}</span>
              </div>
            )}

            {/* Quick Sample Link Chips */}
            {sampleChipViewModels.length > 0 && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {t('dealHunter.sampleLinksLabel')}
                </span>
                {sampleChipViewModels.map((sample, idx) => (
                  <button
                    key={`${sample.platform}_${idx}`}
                    type="button"
                    data-testid={`deal-hunter-sample-chip-${idx}`}
                    onClick={() => {
                      setInputText(sample.url);
                      void executeResolve(sample.url);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-[11px] font-bold bg-slate-100 hover:bg-orange-500/10 dark:bg-slate-800 dark:hover:bg-orange-500/15 text-slate-700 hover:text-[#ee4d2d] dark:text-slate-200 dark:hover:text-orange-300 border border-slate-200 dark:border-slate-700 cursor-pointer transition-colors"
                  >
                    <span
                      className={`w-2 h-2 rounded-full ${
                        sample.platform === 'TIKTOK' ? 'bg-cyan-500' : 'bg-[#ee4d2d]'
                      }`}
                    />
                    <span>{sample.displayLabel}</span>
                  </button>
                ))}
              </div>
            )}

            <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" aria-hidden="true" />
              <span>{t('dealHunter.securityNote')}</span>
            </div>
          </form>

          {/* ====================================================================
              RESOLUTION RESULTS (1-Screen Multi-Platform Price Comparison)
             ==================================================================== */}
          {resolveResult && (
            <div data-testid="deal-hunter-results" className="space-y-5">
              {/* Result Header Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 px-1">
                <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
                  <Sparkles className="w-5 h-5 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                  <span>{t('dealHunter.resultHeaderTitle')}</span>
                </h2>
                {resolveResult.clickCode && (
                  <span className="text-[11px] font-mono font-semibold text-slate-500 dark:text-slate-400 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-lg self-start sm:self-auto">
                    {t('dealHunter.trackingCodeLabel', { code: resolveResult.clickCode })}
                  </span>
                )}
              </div>

              {/* 1. Source Product Card */}
              {resolveResult.sourceOffer && (
                <section
                  data-testid="deal-hunter-source-card"
                  className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border-2 border-[#ee4d2d]/35 shadow-sm space-y-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {renderPlatformBadge(resolveResult.sourceOffer.platform)}
                      {resolveResult.sourceOffer.isMall && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-bold bg-red-500/10 text-red-700 dark:text-red-300 border border-red-500/20">
                          <Check className="w-3 h-3" aria-hidden="true" />
                          <span>{t('dealHunter.mallVerifiedBadge')}</span>
                        </span>
                      )}
                      <span className="text-xs font-bold text-slate-500 dark:text-slate-400">
                        {t('dealHunter.sourceCardHeading')}
                      </span>
                    </div>

                    {lowestNetEffectivePriceVnd > 0 &&
                      resolveResult.sourceOffer.netEffectivePriceVnd === lowestNetEffectivePriceVnd && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-black bg-amber-400/20 text-amber-800 dark:text-amber-300 border border-amber-500/40">
                          <Award className="w-3.5 h-3.5" aria-hidden="true" />
                          <span>🏆 {t('dealHunter.bestDealBadge')}</span>
                        </span>
                      )}
                  </div>

                  <div className="flex flex-col md:flex-row gap-4 items-start">
                    <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                      <img
                        src={resolveResult.sourceOffer.imageUrl}
                        alt={resolveResult.sourceOffer.title}
                        width={96}
                        height={96}
                        loading="lazy"
                        decoding="async"
                        onError={(e) => applyImageFallback(e.currentTarget, PHYSICAL_DEFAULT_IMAGE_URL)}
                        className="w-full h-full object-cover"
                      />
                    </div>

                    <div className="flex-1 min-w-0 space-y-2">
                      <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug break-words m-0">
                        {resolveResult.sourceOffer.title}
                      </h3>

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
                        {resolveResult.sourceOffer.shopName && (
                          <span className="font-semibold">{resolveResult.sourceOffer.shopName}</span>
                        )}
                        {resolveResult.sourceOffer.soldCount > 0 && (
                          <span>
                            {t('dealHunter.ratingAndSold', {
                              rating: resolveResult.sourceOffer.ratingStar.toFixed(1),
                              sold: formatNumber(resolveResult.sourceOffer.soldCount, language),
                            })}
                          </span>
                        )}
                      </div>

                      {resolveResult.sourceOffer.listedPriceVnd > 0 ? (
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 pt-1">
                          <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                            <div className="text-[11px] text-slate-500 dark:text-slate-400">
                              {t('dealHunter.listedPriceLabel')}
                            </div>
                            <div className="text-sm font-bold text-slate-900 dark:text-white">
                              {formatCurrency(resolveResult.sourceOffer.listedPriceVnd, language)}
                            </div>
                            {resolveResult.sourceOffer.originalPriceVnd >
                              resolveResult.sourceOffer.listedPriceVnd && (
                              <div className="text-[11px] text-slate-400 line-through">
                                {formatCurrency(resolveResult.sourceOffer.originalPriceVnd, language)}
                              </div>
                            )}
                          </div>

                          {resolveResult.effectiveMechanisms.hidden_vouchers &&
                            resolveResult.sourceOffer.voucherDiscountVnd > 0 && (
                              <div className="p-2.5 rounded-xl bg-amber-500/5 border border-amber-500/20">
                                <div className="text-[11px] text-amber-700 dark:text-amber-300">
                                  {t('dealHunter.voucherDiscountLabel')}
                                </div>
                                <div className="text-sm font-extrabold text-amber-700 dark:text-amber-300">
                                  -{formatCurrency(resolveResult.sourceOffer.voucherDiscountVnd, language)}
                                </div>
                              </div>
                            )}

                          {platformWalletEnabled && resolveResult.effectiveMechanisms.core_cashback &&
                            resolveResult.sourceOffer.estimatedCashbackCore > 0 && (
                              <div className="p-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20">
                                <div className="text-[11px] text-emerald-700 dark:text-emerald-300">
                                  {t('dealHunter.estCashbackLabel')}
                                </div>
                                <div className="text-sm font-extrabold text-emerald-700 dark:text-emerald-300">
                                  {t('dealHunter.estCashbackValue', {
                                    amount: formatNumber(
                                      resolveResult.sourceOffer.estimatedCashbackCore,
                                      language
                                    ),
                                    coreUnit,
                                  })}
                                </div>
                              </div>
                            )}

                          <div className="p-2.5 rounded-xl bg-[#ee4d2d]/10 border border-[#ee4d2d]/30">
                            <div className="text-[11px] font-bold text-[#ee4d2d] dark:text-orange-300">
                              {t('dealHunter.netEffectivePriceLabel')}
                            </div>
                            <div className="text-base font-black text-[#ee4d2d] dark:text-orange-300">
                              {formatCurrency(resolveResult.sourceOffer.netEffectivePriceVnd, language)}
                            </div>
                            {resolveResult.sourceOffer.listedPriceVnd >
                              resolveResult.sourceOffer.netEffectivePriceVnd && (
                              <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                                {t('dealHunter.youSaveLabel', {
                                  amount: formatCurrency(
                                    resolveResult.sourceOffer.listedPriceVnd -
                                      resolveResult.sourceOffer.netEffectivePriceVnd,
                                    language
                                  ),
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-slate-600 dark:text-slate-300 m-0">
                          {t('dealHunter.noSourcePriceNote')}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2.5 pt-2">
                        {resolveResult.sourceOffer.outboundUrl && (
                          <a
                            href={resolveResult.sourceOffer.outboundUrl}
                            target="_blank"
                            rel="noopener noreferrer nofollow sponsored"
                            data-testid="deal-hunter-source-outbound-link"
                            className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold transition-colors shadow-xs"
                          >
                            <span>{t('dealHunter.openOptimizedDealBtn')}</span>
                            <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                          </a>
                        )}

                        {resolveResult.effectiveMechanisms.video_live_deals &&
                          resolveResult.sourceOffer.videoLiveDealUrl && (
                            <a
                              href={resolveResult.sourceOffer.videoLiveDealUrl}
                              target="_blank"
                              rel="noopener noreferrer nofollow sponsored"
                              data-testid="deal-hunter-source-video-link"
                              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold transition-colors shadow-xs"
                            >
                              <Video className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>
                                {resolveResult.sourceOffer.videoLiveDiscountVnd > 0
                                  ? t('dealHunter.openVideoLiveDealBtn', {
                                      amount: formatCurrency(
                                        resolveResult.sourceOffer.videoLiveDiscountVnd,
                                        language
                                      ),
                                    })
                                  : t('dealHunter.openVideoLiveGenericBtn')}
                              </span>
                            </a>
                          )}
                      </div>
                    </div>
                  </div>
                </section>
              )}

              {/* 2. Matched Vouchers 1-Click Copy Strip */}
              {resolveResult.effectiveMechanisms.hidden_vouchers &&
                resolveResult.matchedVouchers.length > 0 && (
                  <section
                    data-testid="deal-hunter-vouchers-section"
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3"
                  >
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
                        <Tag className="w-4 h-4 text-amber-500 shrink-0" aria-hidden="true" />
                        <span>
                          {t('dealHunter.vouchersSectionTitle', {
                            count: resolveResult.matchedVouchers.length,
                          })}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
                        {t('dealHunter.vouchersSectionDesc')}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                      {resolveResult.matchedVouchers.map((voucher) => {
                        const isCopied = copiedVoucherId === voucher.id;
                        return (
                          <div
                            key={voucher.id}
                            className="p-3 rounded-xl bg-amber-500/5 border border-dashed border-amber-500/40 flex items-center justify-between gap-3 min-w-0"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5">
                                {renderPlatformBadge(voucher.platform)}
                                <span className="font-mono text-xs font-black text-slate-900 dark:text-white truncate">
                                  {voucher.code}
                                </span>
                              </div>
                              <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate">
                                {voucher.title}
                              </div>
                              <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap gap-x-2">
                                {voucher.minOrderVnd > 0 && (
                                  <span>
                                    {t('dealHunter.voucherMinOrder', {
                                      amount: formatCurrency(voucher.minOrderVnd, language),
                                    })}
                                  </span>
                                )}
                                {voucher.maxDiscountVnd > 0 && (
                                  <span>
                                    {t('dealHunter.voucherMaxCap', {
                                      amount: formatCurrency(voucher.maxDiscountVnd, language),
                                    })}
                                  </span>
                                )}
                              </div>
                            </div>

                            <button
                              type="button"
                              onClick={() => handleCopyVoucher(voucher)}
                              className={`px-3 py-2 rounded-lg text-xs font-extrabold shrink-0 inline-flex items-center gap-1 cursor-pointer transition-colors ${
                                isCopied
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-amber-500 hover:bg-amber-600 text-slate-950'
                              }`}
                            >
                              {isCopied ? (
                                <>
                                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('dealHunter.voucherCopiedBtn')}</span>
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                                  <span>{t('dealHunter.voucherCopyBtn')}</span>
                                </>
                              )}
                            </button>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* 3. Internal Shop / Universal Mall Cheaper Matches Section */}
              {resolveResult.effectiveMechanisms.internal_shop_match &&
                resolveResult.internalMatches.length > 0 && (
                  <section
                    data-testid="deal-hunter-internal-section"
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-emerald-500/30 space-y-3.5"
                  >
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
                        <Store className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                        <span>
                          {t('dealHunter.internalSectionTitle', {
                            count: resolveResult.internalMatches.length,
                          })}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
                        {t('dealHunter.internalSectionDesc')}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {resolveResult.internalMatches.map((offer) => {
                        const isBest =
                          lowestNetEffectivePriceVnd > 0 &&
                          offer.netEffectivePriceVnd === lowestNetEffectivePriceVnd;
                        const savedVsSource =
                          sourceBaselineListedVnd > offer.netEffectivePriceVnd &&
                          offer.netEffectivePriceVnd > 0
                            ? sourceBaselineListedVnd - offer.netEffectivePriceVnd
                            : 0;
                        const internalHref = offer.sellerSlug
                          ? `${langPrefix}/gian-hang/${encodeURIComponent(offer.sellerSlug)}${
                              offer.internalProductId
                                ? `?pkg=${encodeURIComponent(offer.internalProductId)}`
                                : ''
                            }`
                          : offer.internalProductId
                          ? `${langPrefix}/store?pkg=${encodeURIComponent(offer.internalProductId)}`
                          : `${langPrefix}/store`;

                        return (
                          <article
                            key={offer.id}
                            className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 min-w-0 ${
                              isBest
                                ? 'bg-emerald-500/5 border-emerald-500/50 ring-1 ring-emerald-500/30'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="space-y-2.5 min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                {renderPlatformBadge('INTERNAL')}
                                {isBest && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400/25 text-amber-800 dark:text-amber-300 border border-amber-500/40">
                                    🏆 {t('dealHunter.bestDealBadge')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-start gap-3">
                                <img
                                  src={offer.imageUrl}
                                  alt={offer.title}
                                  width={64}
                                  height={64}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) =>
                                    applyImageFallback(e.currentTarget, PHYSICAL_DEFAULT_IMAGE_URL)
                                  }
                                  className="w-16 h-16 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2 break-words m-0">
                                    {offer.title}
                                  </h4>
                                  {offer.shopName && (
                                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                      {offer.shopName}
                                    </div>
                                  )}
                                </div>
                              </div>
                            </div>

                            <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 flex items-end justify-between gap-2">
                              <div>
                                <div className="text-sm font-black text-emerald-700 dark:text-emerald-400">
                                  {formatCurrency(offer.netEffectivePriceVnd, language)}
                                </div>
                                {savedVsSource > 0 && (
                                  <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                                    {t('dealHunter.cheaperByLabel', {
                                      amount: formatCurrency(savedVsSource, language),
                                    })}
                                  </div>
                                )}
                              </div>

                              <a
                                href={internalHref}
                                onClick={(e) => {
                                  if (
                                    onNavigateInternalStoreSlug &&
                                    (offer.sellerSlug || offer.internalProductId) &&
                                    !e.metaKey &&
                                    !e.ctrlKey &&
                                    !e.shiftKey &&
                                    e.button === 0
                                  ) {
                                    e.preventDefault();
                                    onNavigateInternalStoreSlug(
                                      offer.sellerSlug,
                                      offer.internalProductId || undefined
                                    );
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-extrabold shrink-0 transition-colors"
                              >
                                <span>{t('dealHunter.viewOnInternalMallBtn')}</span>
                                <ArrowUpRight className="w-3.5 h-3.5" aria-hidden="true" />
                              </a>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* 4. Cross-Platform Shopee <-> TikTok Verified Offers Grid */}
              {resolveResult.effectiveMechanisms.cross_platform_compare &&
                resolveResult.crossPlatformOffers.length > 0 && (
                  <section
                    data-testid="deal-hunter-cross-section"
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5"
                  >
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
                        <TrendingDown className="w-4 h-4 text-[#ee4d2d] shrink-0" aria-hidden="true" />
                        <span>
                          {t('dealHunter.crossSectionTitle', {
                            count: resolveResult.crossPlatformOffers.length,
                          })}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
                        {t('dealHunter.crossSectionDesc')}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {resolveResult.crossPlatformOffers.map((offer) => {
                        const isBest =
                          lowestNetEffectivePriceVnd > 0 &&
                          offer.netEffectivePriceVnd === lowestNetEffectivePriceVnd;
                        const savedVsSource =
                          sourceBaselineListedVnd > offer.netEffectivePriceVnd &&
                          offer.netEffectivePriceVnd > 0
                            ? sourceBaselineListedVnd - offer.netEffectivePriceVnd
                            : offer.listedPriceVnd > offer.netEffectivePriceVnd
                            ? offer.listedPriceVnd - offer.netEffectivePriceVnd
                            : 0;
                        const platformLabel =
                          offer.platform === 'TIKTOK'
                            ? t('dealHunter.platformTiktok')
                            : t('dealHunter.platformShopee');

                        return (
                          <article
                            key={offer.id}
                            className={`p-3.5 rounded-xl border flex flex-col justify-between gap-3 min-w-0 ${
                              isBest
                                ? 'bg-orange-500/5 border-[#ee4d2d]/60 ring-1 ring-[#ee4d2d]/30'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <div className="space-y-2.5 min-w-0">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <div className="flex items-center gap-1.5">
                                  {renderPlatformBadge(offer.platform)}
                                  {offer.isMall && (
                                    <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-red-500/10 text-red-700 dark:text-red-300">
                                      {t('dealHunter.mallVerifiedBadge')}
                                    </span>
                                  )}
                                </div>
                                {isBest && (
                                  <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-black bg-amber-400/25 text-amber-800 dark:text-amber-300 border border-amber-500/40">
                                    🏆 {t('dealHunter.bestDealBadge')}
                                  </span>
                                )}
                              </div>

                              <div className="flex items-start gap-3">
                                <img
                                  src={offer.imageUrl}
                                  alt={offer.title}
                                  width={64}
                                  height={64}
                                  loading="lazy"
                                  decoding="async"
                                  onError={(e) =>
                                    applyImageFallback(e.currentTarget, PHYSICAL_DEFAULT_IMAGE_URL)
                                  }
                                  className="w-16 h-16 rounded-lg object-cover bg-slate-200 dark:bg-slate-800 shrink-0"
                                />
                                <div className="min-w-0 flex-1 space-y-1">
                                  <h4 className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-2 break-words m-0">
                                    {offer.title}
                                  </h4>
                                  <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                                    {offer.shopName}
                                    {offer.soldCount > 0
                                      ? ` · ${t('dealHunter.ratingAndSold', {
                                          rating: offer.ratingStar.toFixed(1),
                                          sold: formatNumber(offer.soldCount, language),
                                        })}`
                                      : ''}
                                  </div>
                                </div>
                              </div>

                              {/* Savings Tags */}
                              <div className="flex flex-wrap gap-1.5">
                                {resolveResult.effectiveMechanisms.hidden_vouchers &&
                                  offer.voucherDiscountVnd > 0 && (
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                      {t('dealHunter.voucherDiscountLabel')}: -
                                      {formatCurrency(offer.voucherDiscountVnd, language)}
                                    </span>
                                  )}
                                {platformWalletEnabled && resolveResult.effectiveMechanisms.core_cashback &&
                                  offer.estimatedCashbackCore > 0 && (
                                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                                      {t('dealHunter.estCashbackValue', {
                                        amount: formatNumber(offer.estimatedCashbackCore, language),
                                        coreUnit,
                                      })}
                                    </span>
                                  )}
                              </div>
                            </div>

                            <div className="pt-2.5 border-t border-slate-200/70 dark:border-slate-800 space-y-2">
                              <div className="flex items-baseline justify-between gap-2">
                                <div>
                                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                    {t('dealHunter.netEffectivePriceLabel')}
                                  </div>
                                  <div className="text-base font-black text-[#ee4d2d] dark:text-orange-300">
                                    {formatCurrency(offer.netEffectivePriceVnd, language)}
                                  </div>
                                </div>
                                <div className="text-right">
                                  {offer.listedPriceVnd > offer.netEffectivePriceVnd && (
                                    <div className="text-[11px] text-slate-400 line-through">
                                      {formatCurrency(offer.listedPriceVnd, language)}
                                    </div>
                                  )}
                                  {savedVsSource > 0 && (
                                    <div className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                                      {t('dealHunter.cheaperByLabel', {
                                        amount: formatCurrency(savedVsSource, language),
                                      })}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex flex-wrap gap-1.5">
                                {offer.outboundUrl && (
                                  <a
                                    href={offer.outboundUrl}
                                    target="_blank"
                                    rel="noopener noreferrer nofollow sponsored"
                                    className="flex-1 inline-flex items-center justify-center gap-1 px-3 py-2 rounded-lg bg-[#ee4d2d] hover:bg-[#d73211] text-white text-[11px] font-extrabold transition-colors"
                                  >
                                    <span>
                                      {t('dealHunter.buyAtPlatformBtn', { platform: platformLabel })}
                                    </span>
                                    <ExternalLink className="w-3 h-3 shrink-0" aria-hidden="true" />
                                  </a>
                                )}
                                {resolveResult.effectiveMechanisms.video_live_deals &&
                                  offer.videoLiveDealUrl && (
                                    <a
                                      href={offer.videoLiveDealUrl}
                                      target="_blank"
                                      rel="noopener noreferrer nofollow sponsored"
                                      className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-extrabold transition-colors"
                                      title={t('dealHunter.openVideoLiveGenericBtn')}
                                    >
                                      <Video className="w-3.5 h-3.5" aria-hidden="true" />
                                    </a>
                                  )}
                              </div>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </section>
                )}

              {/* 5. Extra Curated Shopee Video & TikTok Live Deals Strip */}
              {resolveResult.effectiveMechanisms.video_live_deals &&
                resolveResult.videoLiveDeals.length > 0 && (
                  <section
                    data-testid="deal-hunter-video-section"
                    className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-rose-500/25 space-y-3"
                  >
                    <div>
                      <h3 className="text-sm font-extrabold text-slate-900 dark:text-white m-0 flex items-center gap-2">
                        <Video className="w-4 h-4 text-rose-600 shrink-0" aria-hidden="true" />
                        <span>
                          {t('dealHunter.videoDealsSectionTitle', {
                            count: resolveResult.videoLiveDeals.length,
                          })}
                        </span>
                      </h3>
                      <p className="text-xs text-slate-500 dark:text-slate-400 m-0 mt-0.5">
                        {t('dealHunter.videoDealsSectionDesc')}
                      </p>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {resolveResult.videoLiveDeals.map((vd) => {
                        const targetHref = vd.videoLiveDealUrl || vd.outboundUrl;
                        if (!targetHref) return null;
                        return (
                          <div
                            key={vd.id}
                            className="p-3 rounded-xl bg-rose-500/5 border border-rose-500/20 flex items-center justify-between gap-3 min-w-0"
                          >
                            <div className="min-w-0 space-y-1">
                              <div className="flex items-center gap-1.5">
                                {renderPlatformBadge(vd.platform)}
                                {vd.videoLiveDiscountVnd > 0 && (
                                  <span className="text-[11px] font-extrabold text-rose-600 dark:text-rose-300">
                                    -{formatCurrency(vd.videoLiveDiscountVnd, language)}
                                  </span>
                                )}
                              </div>
                              <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                {vd.title}
                              </div>
                            </div>

                            <a
                              href={targetHref}
                              target="_blank"
                              rel="noopener noreferrer nofollow sponsored"
                              className="px-3 py-2 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold shrink-0 inline-flex items-center gap-1 transition-colors"
                            >
                              <Video className="w-3.5 h-3.5" aria-hidden="true" />
                              <span>{t('dealHunter.openVideoLiveGenericBtn')}</span>
                            </a>
                          </div>
                        );
                      })}
                    </div>
                  </section>
                )}

              {resolveResult.internalMatches.length === 0 &&
                resolveResult.crossPlatformOffers.length === 0 && (
                  <p className="text-xs text-center text-slate-500 dark:text-slate-400 py-2">
                    {t('dealHunter.noExtraMatchesNote')}
                  </p>
                )}
            </div>
          )}
        </div>
      )}

      {/* ========================================================================
          PANEL B: LOGGED-IN BUYER PENDING & APPROVED CORE CASHBACK
         ======================================================================== */}
      {activePanel === 'cashback' && (
        <section
          data-testid="deal-hunter-cashback-panel"
          className="p-4 sm:p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-5"
        >
          {!isBuyerLoggedIn ? (
            <div className="py-8 text-center space-y-3 max-w-lg mx-auto">
              <div className="w-12 h-12 mx-auto rounded-2xl bg-orange-500/10 text-[#ee4d2d] flex items-center justify-center">
                <Wallet className="w-6 h-6" aria-hidden="true" />
              </div>
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white m-0">
                {t('dealHunter.cashbackGuestTitle', { coreUnit })}
              </h3>
              <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed m-0">
                {t('dealHunter.cashbackGuestDesc', { coreUnit })}
              </p>
              {onOpenLogin && (
                <button
                  type="button"
                  onClick={onOpenLogin}
                  className="inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#ee4d2d] hover:bg-[#d73211] text-white text-xs font-extrabold cursor-pointer transition-colors"
                >
                  {t('dealHunter.cashbackSignInBtn')}
                </button>
              )}
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 shrink-0" aria-hidden="true" />
                  <span>{t('dealHunter.twoStepRuleNote', { coreUnit })}</span>
                </div>
                <button
                  type="button"
                  onClick={loadMyCashback}
                  disabled={cashbackLoading}
                  className="px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${cashbackLoading ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{t('dealHunter.cashbackRefreshBtn')}</span>
                </button>
              </div>

              {/* 3 KPI Summary Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dealHunter.cashbackKpiPending')}
                  </div>
                  <div className="text-lg font-black text-amber-700 dark:text-amber-300 mt-0.5">
                    {formatNumber(cashbackData?.pending_core || 0, language)} {coreUnit}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/25">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dealHunter.cashbackKpiApproved')}
                  </div>
                  <div className="text-lg font-black text-emerald-700 dark:text-emerald-300 mt-0.5">
                    +{formatNumber(cashbackData?.approved_core || 0, language)} {coreUnit}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                  <div className="text-xs text-slate-500 dark:text-slate-400">
                    {t('dealHunter.cashbackKpiClicks')}
                  </div>
                  <div className="text-lg font-black text-slate-900 dark:text-white mt-0.5">
                    {formatNumber(cashbackData?.total_clicks || 0, language)}
                  </div>
                </div>
              </div>

              {cashbackLoading ? (
                <p className="text-xs text-center text-slate-500 dark:text-slate-400 py-6">
                  {t('dealHunter.cashbackLoading', { coreUnit })}
                </p>
              ) : !cashbackData ||
                (cashbackData.conversions.length === 0 && cashbackData.clicks.length === 0) ? (
                <div className="py-8 text-center space-y-2">
                  <History className="w-8 h-8 text-slate-400 mx-auto" aria-hidden="true" />
                  <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 m-0">
                    {t('dealHunter.cashbackEmpty')}
                  </p>
                </div>
              ) : (
                <div className="space-y-4">
                  {cashbackData.conversions.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300 m-0">
                        {t('dealHunter.cashbackConversionsHeading', { coreUnit })}
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        {cashbackData.conversions.map((conv: any) => {
                          const st = String(conv.status || 'PENDING').toUpperCase();
                          const statusLabel =
                            st === 'APPROVED'
                              ? t('dealHunter.statusApproved')
                              : st === 'REJECTED'
                              ? t('dealHunter.statusRejected')
                              : t('dealHunter.statusPending');
                          const statusCls =
                            st === 'APPROVED'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                              : st === 'REJECTED'
                              ? 'bg-red-500/10 text-red-700 dark:text-red-300'
                              : 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
                          return (
                            <div
                              key={String(conv.id || conv.external_order_id)}
                              className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 space-y-0.5">
                                <div className="font-mono font-bold text-slate-900 dark:text-white truncate">
                                  {String(conv.external_order_id || conv.id)} ·{' '}
                                  {String(conv.provider || '')}
                                </div>
                                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                                  {t('dealHunter.colOrderAmount')}:{' '}
                                  {formatCurrency(Number(conv.order_amount_vnd || 0), language)}
                                  {conv.created_at
                                    ? ` · ${formatDateTime(conv.created_at, language)}`
                                    : ''}
                                </div>
                              </div>
                              <div className="flex items-center gap-2.5 shrink-0">
                                <span className="font-extrabold text-emerald-700 dark:text-emerald-400">
                                  +{formatNumber(Number(conv.buyer_cashback_core || 0), language)}{' '}
                                  {coreUnit}
                                </span>
                                <span className={`px-2 py-0.5 rounded-full text-[11px] font-bold ${statusCls}`}>
                                  {statusLabel}
                                </span>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {cashbackData.clicks.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 dark:text-slate-300 m-0">
                        {t('dealHunter.cashbackClicksHeading')}
                      </h4>
                      <div className="divide-y divide-slate-200 dark:divide-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
                        {cashbackData.clicks.slice(0, 10).map((clk: any) => (
                          <div
                            key={String(clk.click_code)}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              {renderPlatformBadge(normalizePlatformTag(clk.target_platform || clk.input_platform))}
                              <span className="font-mono text-[11px] text-slate-700 dark:text-slate-300 truncate">
                                {String(clk.click_code)}
                              </span>
                            </div>
                            <div className="flex items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400 shrink-0">
                              {Number(clk.estimated_cashback_core || 0) > 0 && (
                                <span className="font-bold text-emerald-700 dark:text-emerald-400">
                                  +{formatNumber(Number(clk.estimated_cashback_core), language)}{' '}
                                  {coreUnit}
                                </span>
                              )}
                              {clk.created_at && (
                                <span>{formatDateTime(clk.created_at, language)}</span>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      )}
    </div>
  );
};

export default DealHunterWorkspace;
