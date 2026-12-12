import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Link2,
  Power,
  RefreshCw,
  ShieldCheck,
  ShieldAlert,
  Lock,
  Unlock,
  CheckCircle2,
  XCircle,
  SlidersHorizontal,
  PlugZap,
  Sparkles,
  Ticket,
  Video,
  Coins,
  Plus,
  Pencil,
  Trash2,
  KeyRound,
  Store,
  Activity,
  MousePointerClick,
  Search,
  Save,
  ExternalLink,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLangPrefix } from '../../i18n/storefrontMultilangText';
import { useBrand } from '../../context/BrandContext';
import { AccessibleModalShell } from '../../components/ui/AccessibleModalShell';
import { useModalEscape } from '../../hooks/useModalEscape';

export interface AdminDealHunterModuleProps {
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type AdminSubTab = 'settings' | 'sellers' | 'catalog' | 'conversions';

type MechanismKey =
  | 'mech_internal_shop_match'
  | 'mech_cross_platform_compare'
  | 'mech_core_cashback'
  | 'mech_hidden_vouchers'
  | 'mech_video_live_deals';

interface ProviderCardData {
  provider_id: 'D1_CATALOG' | 'ACCESSTRADE' | 'SHOPEE_OPENAPI' | 'TIKTOK_PARTNER';
  enabled: boolean;
  commission_default_pct: number;
  auto_settle_postback: boolean;
  last_health_status: string;
  has_credentials: boolean;
  masked_credentials: Record<string, string>;
  updated_at?: string;
}

function getAdminHeaders(): Record<string, string> {
  let token = '';
  let syncKey = '';
  try {
    token = localStorage.getItem('pine_auth_token') || sessionStorage.getItem('pine_auth_token') || '';
    syncKey = localStorage.getItem('pine_admin_sync_key') || sessionStorage.getItem('pine_admin_sync_key') || '';
  } catch {}
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) h['Authorization'] = `Bearer ${token}`;
  if (syncKey) h['X-Admin-Key'] = syncKey;
  return h;
}

const DEFAULT_PROVIDERS: ProviderCardData[] = [
  {
    provider_id: 'D1_CATALOG',
    enabled: true,
    commission_default_pct: 8,
    auto_settle_postback: false,
    last_health_status: 'OK',
    has_credentials: true,
    masked_credentials: {},
  },
  {
    provider_id: 'ACCESSTRADE',
    enabled: false,
    commission_default_pct: 7.5,
    auto_settle_postback: false,
    last_health_status: 'UNCONFIGURED',
    has_credentials: false,
    masked_credentials: {},
  },
  {
    provider_id: 'SHOPEE_OPENAPI',
    enabled: false,
    commission_default_pct: 8,
    auto_settle_postback: false,
    last_health_status: 'UNCONFIGURED',
    has_credentials: false,
    masked_credentials: {},
  },
  {
    provider_id: 'TIKTOK_PARTNER',
    enabled: false,
    commission_default_pct: 9,
    auto_settle_postback: false,
    last_health_status: 'UNCONFIGURED',
    has_credentials: false,
    masked_credentials: {},
  },
];

const EMPTY_OFFER_FORM = {
  id: '',
  platform: 'SHOPEE' as 'SHOPEE' | 'TIKTOK',
  title: '',
  normalized_keywords: '',
  external_shop_id: '',
  external_item_id: '',
  image_url: '',
  listed_price_vnd: 399000,
  original_price_vnd: 499000,
  shop_name: 'Official Mall Store',
  is_mall: true,
  commission_pct: 8,
  target_url: '',
  video_live_deal_url: '',
  video_live_discount_vnd: 0,
  linked_internal_product_id: '',
  is_active: true,
};

const EMPTY_VOUCHER_FORM = {
  id: '',
  platform: 'SHOPEE' as 'SHOPEE' | 'TIKTOK' | 'ALL',
  code: '',
  title: '',
  category_keyword: '',
  external_shop_id: '',
  discount_type: 'PERCENT' as 'PERCENT' | 'FIXED',
  discount_value: 15,
  max_discount_vnd: 50000,
  min_order_vnd: 99000,
  valid_until: '',
  is_active: true,
};

export const AdminDealHunterModule: React.FC<AdminDealHunterModuleProps> = ({ onShowToast }) => {
  const { language, t } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const isEn = language === 'en';
  const tr = useCallback((vi: string, en: string) => (isEn ? en : vi), [isEn]);
  const formatVnd = useCallback(
    (val: number) =>
      isEn
        ? `${Number(val || 0).toLocaleString('en-US')} VND`
        : `${Number(val || 0).toLocaleString('vi-VN')}đ`,
    [isEn]
  );

  const [subTab, setSubTab] = useState<AdminSubTab>('settings');
  const [loading, setLoading] = useState<boolean>(true);
  const [saving, setSaving] = useState<boolean>(false);
  const [testingProviderId, setTestingProviderId] = useState<string | null>(null);

  // Tab 1: Global Settings & 4 Providers
  const [globalSettings, setGlobalSettings] = useState({
    master_enabled: true,
    public_page_enabled: true,
    require_seller_approval: true,
    allow_seller_custom_keys: true,
    allow_cross_mall_in_subshop: false,
    mech_internal_shop_match: true,
    mech_cross_platform_compare: true,
    mech_core_cashback: true,
    mech_hidden_vouchers: true,
    mech_video_live_deals: true,
    split_pct: { platform: 30, seller: 20, buyer_cashback: 50 },
  });
  const [providers, setProviders] = useState<ProviderCardData[]>(DEFAULT_PROVIDERS);

  // Provider Credential Modal
  const [providerModal, setProviderModal] = useState<ProviderCardData | null>(null);
  const [providerCredForm, setProviderCredForm] = useState({
    enabled: true,
    commission_default_pct: 8,
    auto_settle_postback: false,
    api_key: '',
    api_secret: '',
    app_id: '',
    utm_source: '',
    campaign_id: '',
    shopee_affiliate_id: '',
    tiktok_affiliate_id: '',
    webhook_secret: '',
    clear_credentials: false,
  });

  // Tab 2: Sub-Shops Governance
  const [sellers, setSellers] = useState<any[]>([]);
  const [sellerSearch, setSellerSearch] = useState<string>('');
  const [sellerStatusFilter, setSellerStatusFilter] = useState<string>('all');
  const [busySellerId, setBusySellerId] = useState<string | null>(null);

  // Seller Reason Modal (Reject / Hot-Lock) & Per-Shop Override Modal
  const [sellerReasonModal, setSellerReasonModal] = useState<{
    mode: 'reject' | 'lock';
    row: any;
  } | null>(null);
  const [sellerReasonText, setSellerReasonText] = useState<string>('');
  const [overrideModalRow, setOverrideModalRow] = useState<any | null>(null);
  const [overrideForm, setOverrideForm] = useState<{
    mechanisms: Record<MechanismKey, 'INHERIT' | 'FORCE_ON' | 'FORCE_OFF'>;
    useCustomSplit: boolean;
    split: { platform: number; seller: number; buyer_cashback: number };
  }>({
    mechanisms: {
      mech_internal_shop_match: 'INHERIT',
      mech_cross_platform_compare: 'INHERIT',
      mech_core_cashback: 'INHERIT',
      mech_hidden_vouchers: 'INHERIT',
      mech_video_live_deals: 'INHERIT',
    },
    useCustomSplit: false,
    split: { platform: 30, seller: 20, buyer_cashback: 50 },
  });

  // Tab 3: Platform Deal & Voucher Vault
  const [vaultView, setVaultView] = useState<'offers' | 'vouchers'>('offers');
  const [catalogOffers, setCatalogOffers] = useState<any[]>([]);
  const [catalogVouchers, setCatalogVouchers] = useState<any[]>([]);
  const [offerModalOpen, setOfferModalOpen] = useState<boolean>(false);
  const [offerForm, setOfferForm] = useState(EMPTY_OFFER_FORM);
  const [voucherModalOpen, setVoucherModalOpen] = useState<boolean>(false);
  const [voucherForm, setVoucherForm] = useState(EMPTY_VOUCHER_FORM);
  const [deleteVaultTarget, setDeleteVaultTarget] = useState<{
    kind: 'offer' | 'voucher';
    id: string;
    label: string;
  } | null>(null);

  // Tab 4: Clicks & 2-Step Core Cashback Settlement
  const [ledgerView, setLedgerView] = useState<'conversions' | 'clicks'>('conversions');
  const [conversionFilter, setConversionFilter] = useState<string>('all');
  const [conversions, setConversions] = useState<any[]>([]);
  const [clicks, setClicks] = useState<any[]>([]);
  const [conversionSummary, setConversionSummary] = useState({
    total_clicks: 0,
    pending_count: 0,
    approved_count: 0,
    pending_buyer_core: 0,
    settled_buyer_core: 0,
    settled_seller_core: 0,
  });

  const [createPendingModalOpen, setCreatePendingModalOpen] = useState<boolean>(false);
  const [pendingConvForm, setPendingConvForm] = useState({
    provider: 'ACCESSTRADE',
    external_order_id: '',
    click_code: '',
    buyer_member_id: '',
    context_seller_id: '',
    order_amount_vnd: 450000,
    gross_commission_vnd: 36000,
  });

  const [settleConfirmModal, setSettleConfirmModal] = useState<{
    mode: 'approve_settle' | 'reject';
    row: any;
  } | null>(null);
  const [settleRejectReason, setSettleRejectReason] = useState<string>('');

  // Extra Escape binding per .agents/rules/ui-top-layer-and-i18n.md
  useModalEscape(Boolean(providerModal), () => !saving && setProviderModal(null));
  useModalEscape(Boolean(sellerReasonModal), () => !saving && setSellerReasonModal(null));
  useModalEscape(Boolean(overrideModalRow), () => !saving && setOverrideModalRow(null));
  useModalEscape(Boolean(settleConfirmModal), () => !saving && setSettleConfirmModal(null));

  const toast = useCallback(
    (title: string, msg: string, type: 'success' | 'error' | 'info' = 'info') => {
      onShowToast?.(title, msg, type);
    },
    [onShowToast]
  );

  // ---------------------------------------------------------------------------
  // Fetchers for each sub-tab
  // ---------------------------------------------------------------------------
  const fetchSettingsAndProviders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/settings', {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lỗi tải cấu hình Săn Giá', 'Failed to load Deal Hunter settings'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      const s = data.settings || data;
      const mechs = s.mechanisms || {};
      const sp = s.split_pct || { platform: 30, seller: 20, buyer_cashback: 50 };
      setGlobalSettings({
        master_enabled: s.master_enabled !== false && s.deal_hunter_master_enabled !== 'false',
        public_page_enabled: s.public_page_enabled !== false && s.deal_hunter_public_page_enabled !== 'false',
        require_seller_approval: s.require_seller_approval !== false && s.deal_hunter_require_seller_approval !== 'false',
        allow_seller_custom_keys: s.allow_seller_custom_keys !== false && s.deal_hunter_allow_seller_custom_keys !== 'false',
        allow_cross_mall_in_subshop: Boolean(
          s.allow_cross_mall_in_subshop ?? s.deal_hunter_allow_cross_mall_in_subshop === 'true'
        ),
        mech_internal_shop_match:
          s.mech_internal_shop_match !== undefined
            ? Boolean(s.mech_internal_shop_match)
            : mechs.internal_shop_match !== false,
        mech_cross_platform_compare:
          s.mech_cross_platform_compare !== undefined
            ? Boolean(s.mech_cross_platform_compare)
            : mechs.cross_platform_compare !== false,
        mech_core_cashback:
          s.mech_core_cashback !== undefined ? Boolean(s.mech_core_cashback) : mechs.core_cashback !== false,
        mech_hidden_vouchers:
          s.mech_hidden_vouchers !== undefined ? Boolean(s.mech_hidden_vouchers) : mechs.hidden_vouchers !== false,
        mech_video_live_deals:
          s.mech_video_live_deals !== undefined ? Boolean(s.mech_video_live_deals) : mechs.video_live_deals !== false,
        split_pct: {
          platform: Number(sp.platform ?? 30),
          seller: Number(sp.seller ?? 20),
          buyer_cashback: Number(sp.buyer_cashback ?? 50),
        },
      });

      if (Array.isArray(data.providers) && data.providers.length > 0) {
        setProviders(
          data.providers.map((p: any) => {
            const maskedMap =
              p.credentials_masked && typeof p.credentials_masked === 'object'
                ? p.credentials_masked
                : p.masked_credentials && typeof p.masked_credentials === 'object'
                ? p.masked_credentials
                : {};
            return {
              provider_id: p.provider_id,
              enabled: Boolean(p.enabled),
              commission_default_pct: Number(p.commission_default_pct ?? 8),
              auto_settle_postback: Boolean(p.auto_settle_postback),
              last_health_status: String(p.last_health_status || 'READY'),
              has_credentials: Boolean(p.has_credentials || p.provider_id === 'D1_CATALOG'),
              masked_credentials: maskedMap,
              updated_at: p.updated_at,
            };
          })
        );
      }
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), tr('Không thể kết nối API cấu hình Săn Giá.', 'Could not reach settings API.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, tr]);

  const fetchSellers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ include_all_shops: 'true' });
      if (sellerStatusFilter !== 'all') params.set('status', sellerStatusFilter);
      const res = await fetch(`/api/admin/deal-hunter/sellers?${params.toString()}`, {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lỗi tải danh sách Shop Con', 'Failed to load sub-shops'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      const rawList = Array.isArray(data.sellers) ? data.sellers : [];
      const q = sellerSearch.trim().toLowerCase();
      setSellers(
        q
          ? rawList.filter(
              (r: any) =>
                String(r.seller_name || '').toLowerCase().includes(q) ||
                String(r.seller_slug || '').toLowerCase().includes(q) ||
                String(r.seller_id || '').toLowerCase().includes(q)
            )
          : rawList
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), tr('Không thể tải danh sách Shop Con.', 'Unable to load sub-shops.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [sellerStatusFilter, sellerSearch, toast, tr]);

  const fetchCatalog = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/catalog', {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lỗi tải Kho Deal & Voucher', 'Failed to load catalog vault'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setCatalogOffers(Array.isArray(data.offers) ? data.offers : []);
      setCatalogVouchers(Array.isArray(data.vouchers) ? data.vouchers : []);
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), tr('Không thể tải kho Deal toàn sàn.', 'Unable to load platform catalog.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [toast, tr]);

  const fetchConversions = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (conversionFilter !== 'all') params.set('status', conversionFilter);
      const res = await fetch(`/api/admin/deal-hunter/conversions?${params.toString()}`, {
        method: 'GET',
        headers: getAdminHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lỗi tải sổ đối soát', 'Failed to load conversions'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      const recentClicks = Array.isArray(data.recent_clicks)
        ? data.recent_clicks
        : Array.isArray(data.clicks)
        ? data.clicks
        : [];
      setConversions(Array.isArray(data.conversions) ? data.conversions : []);
      setClicks(recentClicks);
      if (data.summary) {
        setConversionSummary({
          total_clicks: Number(data.summary.total_clicks ?? recentClicks.length),
          pending_count: Number(data.summary.pending_count ?? 0),
          approved_count: Number(data.summary.approved_count ?? 0),
          pending_buyer_core: Number(data.summary.pending_buyer_core ?? 0),
          settled_buyer_core: Number(
            data.summary.approved_buyer_core ?? data.summary.settled_buyer_core ?? 0
          ),
          settled_seller_core: Number(
            data.summary.approved_seller_core ?? data.summary.settled_seller_core ?? 0
          ),
        });
      }
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), tr('Không thể tải sổ đối soát Hoàn Core.', 'Unable to load conversions.'), 'error');
    } finally {
      setLoading(false);
    }
  }, [conversionFilter, toast, tr]);

  useEffect(() => {
    if (subTab === 'settings') fetchSettingsAndProviders();
    else if (subTab === 'sellers') fetchSellers();
    else if (subTab === 'catalog') fetchCatalog();
    else if (subTab === 'conversions') fetchConversions();
  }, [subTab, fetchSettingsAndProviders, fetchSellers, fetchCatalog, fetchConversions]);

  // ---------------------------------------------------------------------------
  // Tab 1 Actions: Save Global Switches / Split + Provider Config / Test
  // ---------------------------------------------------------------------------
  const splitSum =
    Number(globalSettings.split_pct.platform || 0) +
    Number(globalSettings.split_pct.seller || 0) +
    Number(globalSettings.split_pct.buyer_cashback || 0);

  const handleSaveGlobalSettings = async (patch?: Partial<typeof globalSettings>) => {
    const merged = { ...globalSettings, ...(patch || {}) };
    const totalPct =
      Number(merged.split_pct.platform || 0) +
      Number(merged.split_pct.seller || 0) +
      Number(merged.split_pct.buyer_cashback || 0);
    if (totalPct > 100 || totalPct < 0) {
      toast(
        tr('Tỷ lệ chia không hợp lệ', 'Invalid Revenue Split'),
        tr('Tổng % Sàn + Shop Con + Hoàn Core Khách phải <= 100%.', 'Platform + Seller + Buyer Cashback must be <= 100%.'),
        'error'
      );
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          ...merged,
          mechanisms: {
            internal_shop_match: merged.mech_internal_shop_match,
            cross_platform_compare: merged.mech_cross_platform_compare,
            core_cashback: merged.mech_core_cashback,
            hidden_vouchers: merged.mech_hidden_vouchers,
            video_live_deals: merged.mech_video_live_deals,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lưu cấu hình thất bại', 'Failed to save settings'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setGlobalSettings(merged);
      toast(
        tr('Đã cập nhật cấu hình Săn Giá toàn sàn', 'Global Deal Hunter policy saved'),
        tr('Hiệu lực ngay lập tức trên /san-gia và toàn bộ Shop Con.', 'Applied immediately across /san-gia and all sub-shops.'),
        'success'
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), tr('Không thể lưu cấu hình tổng.', 'Unable to save global settings.'), 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleProviderQuick = async (p: ProviderCardData) => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          provider: {
            provider_id: p.provider_id,
            enabled: !p.enabled,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Không đổi được trạng thái cổng', 'Provider toggle failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      await fetchSettingsAndProviders();
      toast(
        tr('Đã cập nhật cổng dữ liệu', 'Provider updated'),
        `${p.provider_id}: ${!p.enabled ? 'ON' : 'OFF'}`,
        'success'
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), p.provider_id, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleOpenProviderModal = (p: ProviderCardData) => {
    setProviderModal(p);
    setProviderCredForm({
      enabled: p.enabled,
      commission_default_pct: p.commission_default_pct,
      auto_settle_postback: p.auto_settle_postback,
      api_key: '',
      api_secret: '',
      app_id: '',
      utm_source: '',
      campaign_id: '',
      shopee_affiliate_id: '',
      tiktok_affiliate_id: '',
      webhook_secret: '',
      clear_credentials: false,
    });
  };

  const handleSaveProviderCredentials = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!providerModal) return;
    setSaving(true);
    try {
      const creds: Record<string, string> = {};
      if (providerCredForm.api_key.trim()) creds.api_key = providerCredForm.api_key.trim();
      if (providerCredForm.api_secret.trim()) creds.api_secret = providerCredForm.api_secret.trim();
      if (providerCredForm.app_id.trim()) creds.app_id = providerCredForm.app_id.trim();
      if (providerCredForm.utm_source.trim()) creds.utm_source = providerCredForm.utm_source.trim();
      if (providerCredForm.campaign_id.trim()) creds.campaign_id = providerCredForm.campaign_id.trim();
      if (providerCredForm.shopee_affiliate_id.trim()) {
        creds.shopee_affiliate_id = providerCredForm.shopee_affiliate_id.trim();
      }
      if (providerCredForm.tiktok_affiliate_id.trim()) {
        creds.tiktok_affiliate_id = providerCredForm.tiktok_affiliate_id.trim();
      }
      if (providerCredForm.webhook_secret.trim()) {
        creds.webhook_secret = providerCredForm.webhook_secret.trim();
        creds.postback_secret = providerCredForm.webhook_secret.trim();
      }

      const res = await fetch('/api/admin/deal-hunter/settings', {
        method: 'PUT',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          provider: {
            provider_id: providerModal.provider_id,
            enabled: providerCredForm.enabled,
            commission_default_pct: Number(providerCredForm.commission_default_pct) || 0,
            ...(providerCredForm.auto_settle_postback !== providerModal.auto_settle_postback
              ? { auto_settle_postback: providerCredForm.auto_settle_postback }
              : {}),
            credentials: Object.keys(creds).length > 0 ? creds : undefined,
            clear_credentials: providerCredForm.clear_credentials,
          },
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lưu khóa API thất bại', 'Failed to save provider credentials'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setProviderModal(null);
      await fetchSettingsAndProviders();
      toast(
        tr('Đã mã hóa AES-256-GCM & lưu cổng API', 'Encrypted & saved provider credentials'),
        providerModal.provider_id,
        'success'
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), providerModal.provider_id, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleTestProvider = async (providerId: string) => {
    setTestingProviderId(providerId);
    try {
      const res = await fetch('/api/admin/deal-hunter/settings', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({ action: 'test_provider', provider_id: providerId }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success || data.ok === false) {
        toast(
          tr('Kiểm tra kết nối chưa đạt', 'Provider connection check notice'),
          data.error || data.message || `HTTP ${res.status}`,
          'error'
        );
        await fetchSettingsAndProviders();
        return;
      }
      toast(
        tr('Kết nối cổng dữ liệu sẵn sàng', 'Provider connection healthy'),
        `${providerId}: ${data.health_status || data.message || 'OK'}`,
        'success'
      );
      await fetchSettingsAndProviders();
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), providerId, 'error');
    } finally {
      setTestingProviderId(null);
    }
  };

  // ---------------------------------------------------------------------------
  // Tab 2 Actions: Sub-Shops Approve / Reject / Hot-Lock / Unlock / Override
  // ---------------------------------------------------------------------------
  const runSellerGovernanceAction = async (
    sellerId: string,
    action: 'approve' | 'reject' | 'lock' | 'unlock' | 'override',
    extra: Record<string, any> = {}
  ) => {
    setBusySellerId(sellerId);
    try {
      const res = await fetch('/api/admin/deal-hunter/sellers', {
        method: 'PATCH',
        headers: getAdminHeaders(),
        body: JSON.stringify({ seller_id: sellerId, action, ...extra }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Thao tác thất bại', 'Action failed'), data.error || `HTTP ${res.status}`, 'error');
        return false;
      }
      await fetchSellers();
      toast(
        tr('Đã cập nhật trạng thái Shop Con', 'Sub-shop governance updated'),
        `${sellerId} (${action.toUpperCase()})`,
        'success'
      );
      return true;
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), sellerId, 'error');
      return false;
    } finally {
      setBusySellerId(null);
    }
  };

  const openSellerOverrideModal = (row: any) => {
    let rawOv: Record<string, any> = {};
    if (row.admin_override && typeof row.admin_override === 'object') rawOv = row.admin_override;
    else if (typeof row.admin_override_json === 'string' && row.admin_override_json.trim()) {
      try {
        rawOv = JSON.parse(row.admin_override_json);
      } catch {}
    }

    const readTri = (fullK: MechanismKey, shortK: string): 'INHERIT' | 'FORCE_ON' | 'FORCE_OFF' => {
      const v = rawOv[fullK] !== undefined ? rawOv[fullK] : rawOv[shortK];
      if (v === true) return 'FORCE_ON';
      if (v === false) return 'FORCE_OFF';
      return 'INHERIT';
    };

    let rawSp: any = null;
    if (row.custom_split_pct && typeof row.custom_split_pct === 'object') rawSp = row.custom_split_pct;
    else if (row.custom_split && typeof row.custom_split === 'object') rawSp = row.custom_split;
    else if (typeof row.custom_split_json === 'string' && row.custom_split_json.trim()) {
      try {
        rawSp = JSON.parse(row.custom_split_json);
      } catch {}
    }

    setOverrideForm({
      mechanisms: {
        mech_internal_shop_match: readTri('mech_internal_shop_match', 'internal_shop_match'),
        mech_cross_platform_compare: readTri('mech_cross_platform_compare', 'cross_platform_compare'),
        mech_core_cashback: readTri('mech_core_cashback', 'core_cashback'),
        mech_hidden_vouchers: readTri('mech_hidden_vouchers', 'hidden_vouchers'),
        mech_video_live_deals: readTri('mech_video_live_deals', 'video_live_deals'),
      },
      useCustomSplit: Boolean(rawSp && typeof rawSp.seller === 'number'),
      split: rawSp && typeof rawSp.seller === 'number'
        ? {
            platform: Number(rawSp.platform ?? 30),
            seller: Number(rawSp.seller ?? 20),
            buyer_cashback: Number(rawSp.buyer_cashback ?? 50),
          }
        : { ...globalSettings.split_pct },
    });
    setOverrideModalRow(row);
  };

  const handleSaveSellerOverride = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!overrideModalRow) return;
    if (overrideForm.useCustomSplit) {
      const sum =
        Number(overrideForm.split.platform || 0) +
        Number(overrideForm.split.seller || 0) +
        Number(overrideForm.split.buyer_cashback || 0);
      if (sum > 100 || sum < 0) {
        toast(
          tr('Tỷ lệ chia không hợp lệ', 'Invalid split %'),
          tr('Tổng % Sàn + Shop + Khách phải <= 100%.', 'Sum of split % must be <= 100%.'),
          'error'
        );
        return;
      }
    }

    const adminOverridePayload: Record<string, boolean> = {};
    const pairs: Array<[MechanismKey, string]> = [
      ['mech_internal_shop_match', 'internal_shop_match'],
      ['mech_cross_platform_compare', 'cross_platform_compare'],
      ['mech_core_cashback', 'core_cashback'],
      ['mech_hidden_vouchers', 'hidden_vouchers'],
      ['mech_video_live_deals', 'video_live_deals'],
    ];
    for (const [fk, sk] of pairs) {
      const mode = overrideForm.mechanisms[fk];
      if (mode === 'FORCE_ON') {
        adminOverridePayload[fk] = true;
        adminOverridePayload[sk] = true;
      } else if (mode === 'FORCE_OFF') {
        adminOverridePayload[fk] = false;
        adminOverridePayload[sk] = false;
      }
    }

    setSaving(true);
    const ok = await runSellerGovernanceAction(overrideModalRow.seller_id, 'override', {
      admin_override: adminOverridePayload,
      clear_admin_override: Object.keys(adminOverridePayload).length === 0,
      custom_split_pct: overrideForm.useCustomSplit ? overrideForm.split : null,
      clear_custom_split: !overrideForm.useCustomSplit,
    });
    setSaving(false);
    if (ok) setOverrideModalRow(null);
  };

  // ---------------------------------------------------------------------------
  // Tab 3 Actions: Platform Catalog Vault CRUD
  // ---------------------------------------------------------------------------
  const handleSubmitVaultOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const isEdit = Boolean(offerForm.id);
      const res = await fetch('/api/admin/deal-hunter/catalog', {
        method: isEdit ? 'PUT' : 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          kind: 'offer',
          entity_type: 'offer',
          ...offerForm,
          listed_price_vnd: Math.max(0, Math.round(Number(offerForm.listed_price_vnd) || 0)),
          original_price_vnd: Math.max(0, Math.round(Number(offerForm.original_price_vnd) || 0)),
          video_live_discount_vnd: Math.max(0, Math.round(Number(offerForm.video_live_discount_vnd) || 0)),
          linked_internal_product_id: offerForm.linked_internal_product_id.trim() || null,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lưu Deal thất bại', 'Save deal failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setOfferModalOpen(false);
      await fetchCatalog();
      toast(tr('Đã lưu Deal toàn sàn', 'Platform deal saved'), offerForm.title, 'success');
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), offerForm.title, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSubmitVaultVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const isEdit = Boolean(voucherForm.id);
      const res = await fetch('/api/admin/deal-hunter/catalog', {
        method: isEdit ? 'PUT' : 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          kind: 'voucher',
          entity_type: 'voucher',
          ...voucherForm,
          code: voucherForm.code.trim().toUpperCase(),
          discount_value: Math.max(0, Math.round(Number(voucherForm.discount_value) || 0)),
          max_discount_vnd: Math.max(0, Math.round(Number(voucherForm.max_discount_vnd) || 0)),
          min_order_vnd: Math.max(0, Math.round(Number(voucherForm.min_order_vnd) || 0)),
          valid_until: voucherForm.valid_until ? voucherForm.valid_until : null,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Lưu Mã giảm giá thất bại', 'Save voucher failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setVoucherModalOpen(false);
      await fetchCatalog();
      toast(tr('Đã lưu Mã giảm giá toàn sàn', 'Platform voucher saved'), voucherForm.code.toUpperCase(), 'success');
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), voucherForm.code, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmVaultDelete = async () => {
    if (!deleteVaultTarget) return;
    setSaving(true);
    try {
      const params = new URLSearchParams({
        id: deleteVaultTarget.id,
        kind: deleteVaultTarget.kind,
        entity_type: deleteVaultTarget.kind,
      });
      const res = await fetch(`/api/admin/deal-hunter/catalog?${params.toString()}`, {
        method: 'DELETE',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          id: deleteVaultTarget.id,
          kind: deleteVaultTarget.kind,
          entity_type: deleteVaultTarget.kind,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Xóa thất bại', 'Delete failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setDeleteVaultTarget(null);
      await fetchCatalog();
      toast(tr('Đã xóa khỏi kho Sàn Tổng', 'Deleted from platform vault'), deleteVaultTarget.label, 'success');
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), deleteVaultTarget.label, 'error');
    } finally {
      setSaving(false);
    }
  };

  // ---------------------------------------------------------------------------
  // Tab 4 Actions: Create Pending Conversion & Tier-0 2-Step Settlement
  // ---------------------------------------------------------------------------
  const handleCreatePendingConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          action: 'create_pending',
          provider: pendingConvForm.provider,
          external_order_id: pendingConvForm.external_order_id.trim(),
          click_code: pendingConvForm.click_code.trim() || null,
          buyer_member_id: pendingConvForm.buyer_member_id.trim() || null,
          context_seller_id: pendingConvForm.context_seller_id.trim() || null,
          order_amount_vnd: Math.max(0, Math.round(Number(pendingConvForm.order_amount_vnd) || 0)),
          gross_commission_vnd: Math.max(0, Math.round(Number(pendingConvForm.gross_commission_vnd) || 0)),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(tr('Tạo đơn chờ đối soát thất bại', 'Create pending conversion failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setCreatePendingModalOpen(false);
      setPendingConvForm((p) => ({ ...p, external_order_id: '', click_code: '' }));
      await fetchConversions();
      toast(
        tr('Đã ghi nhận đơn PENDING chờ duyệt Bước 2', 'Pending conversion recorded'),
        pendingConvForm.external_order_id,
        'success'
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), pendingConvForm.external_order_id, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmSettleAction = async () => {
    if (!settleConfirmModal) return;
    setSaving(true);
    try {
      const res = await fetch('/api/admin/deal-hunter/conversions', {
        method: 'POST',
        headers: getAdminHeaders(),
        body: JSON.stringify({
          action: settleConfirmModal.mode,
          conversion_id: settleConfirmModal.row.id,
          id: settleConfirmModal.row.id,
          reason: settleConfirmModal.mode === 'reject' ? settleRejectReason.trim() || 'Rejected by Admin' : undefined,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast(
          tr('Đối soát thất bại (Yêu cầu quyền Tier-0 DEAL_HUNTER_SETTLE)', 'Settlement failed (Requires Tier-0 DEAL_HUNTER_SETTLE)'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      setSettleConfirmModal(null);
      setSettleRejectReason('');
      await fetchConversions();
      toast(
        settleConfirmModal.mode === 'approve_settle'
          ? tr('Đã duyệt giải ngân Hoàn Ví Core nguyên tử', 'Atomic Core Cashback Settled')
          : tr('Đã từ chối đơn đối soát', 'Conversion Rejected'),
        settleConfirmModal.row.external_order_id || settleConfirmModal.row.id,
        'success'
      );
    } catch {
      toast(tr('Lỗi kết nối', 'Connection error'), settleConfirmModal.row.id, 'error');
    } finally {
      setSaving(false);
    }
  };

  const mechanismDefs: Array<{ key: MechanismKey; vi: string; en: string }> = useMemo(
    () => [
      {
        key: 'mech_internal_shop_match',
        vi: '1. Khớp hàng Nội sàn / Shop Con rẻ hơn',
        en: '1. Cheaper Internal Mall / Sub-Shop Match',
      },
      {
        key: 'mech_cross_platform_compare',
        vi: '2. So giá chéo Shopee ↔ TikTok (Lọc rác 45%–135%)',
        en: '2. Cross-Platform Shopee ↔ TikTok Compare (45%–135% Guard)',
      },
      {
        key: 'mech_core_cashback',
        vi: '3. Hoàn tiền Affiliate về Ví Core khách mua',
        en: '3. Buyer Core Wallet Affiliate Cashback',
      },
      {
        key: 'mech_hidden_vouchers',
        vi: '4. Tự động khớp Kho Mã Giảm Giá ẩn',
        en: '4. Auto-Match Curated Hidden Vouchers',
      },
      {
        key: 'mech_video_live_deals',
        vi: '5. Kho Link Shopee Video / TikTok Live gắn sẵn',
        en: '5. Curated Shopee Video / TikTok Live Deals',
      },
    ],
    []
  );

  return (
    <div className="space-y-4 text-slate-900 dark:text-white" data-testid="admin-deal-hunter-module">
      {!platformWalletEnabled && (
        <div className="flex items-start gap-2.5 rounded-xl border border-amber-300 dark:border-amber-500/35 bg-amber-50 dark:bg-amber-950/35 px-4 py-3 text-xs font-medium text-amber-900 dark:text-amber-200">
          <ShieldAlert className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400 mt-0.5" aria-hidden="true" />
          <span>{t('pw.dealHunterCashbackPaused')}</span>
        </div>
      )}
      {/* Top Hero & 4 Sub-Tab Switcher */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="p-2 rounded-xl bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-500/30">
                <Link2 className="w-4 h-4" />
              </span>
              <h1 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
                {tr(
                  'Trung Tâm Quản Trị Săn Giá Rẻ Shopee & TikTok Shop Đa Tầng',
                  'Multi-Tier Shopee & TikTok Deal Hunter Control Center'
                )}
              </h1>
              <span
                className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${
                  globalSettings.master_enabled
                    ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                    : 'bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30'
                }`}
              >
                {globalSettings.master_enabled ? 'MASTER ON' : 'MASTER OFF'}
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {tr(
                'Điều khiển toàn quyền 5 công tắc cách thức giảm giá, 4 cổng dữ liệu AES-256-GCM, duyệt/khóa nóng toàn bộ Shop Con và đối soát Hoàn Ví Core 2 bước (Tier-0).',
                'Full governance over 5 discount mechanisms, 4 AES-256-GCM API providers, sub-shop hot-locks/overrides, and 2-step Tier-0 Core cashback settlement.'
              )}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <a
              href={`${getStorefrontLangPrefix(language)}/san-gia`}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>/san-gia</span>
            </a>
            <button
              type="button"
              onClick={() => {
                if (subTab === 'settings') fetchSettingsAndProviders();
                else if (subTab === 'sellers') fetchSellers();
                else if (subTab === 'catalog') fetchCatalog();
                else fetchConversions();
              }}
              className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
              title={tr('Làm mới', 'Refresh')}
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {/* 4 Sub-Tabs Bar */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {[
            {
              id: 'settings' as AdminSubTab,
              icon: SlidersHorizontal,
              vi: '1. Công Tắc Tổng & 4 Cổng API',
              en: '1. Global Switches & 4 Providers',
            },
            {
              id: 'sellers' as AdminSubTab,
              icon: Store,
              vi: '2. Giám Sát & Khóa Nóng Shop Con',
              en: '2. Sub-Shops Governance',
            },
            {
              id: 'catalog' as AdminSubTab,
              icon: Sparkles,
              vi: '3. Kho Deal & Mã Giảm Giá Sàn',
              en: '3. Platform Deal & Voucher Vault',
            },
            {
              id: 'conversions' as AdminSubTab,
              icon: Coins,
              vi: '4. Đối Soát & Giải Ngân Core (Tier-0)',
              en: '4. Clicks & 2-Step Core Settlement',
            },
          ].map((tabItem) => {
            const Icon = tabItem.icon;
            const active = subTab === tabItem.id;
            return (
              <button
                key={tabItem.id}
                type="button"
                onClick={() => setSubTab(tabItem.id)}
                className={`px-3 py-2.5 rounded-xl text-xs font-extrabold border transition-all flex items-center gap-2 cursor-pointer text-left ${
                  active
                    ? 'bg-orange-600 text-white border-orange-600 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{isEn ? tabItem.en : tabItem.vi}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: GLOBAL SWITCHES, 5 MECHANISMS, REVENUE SPLIT & 4 PROVIDERS   */}
      {/* =================================================================== */}
      {subTab === 'settings' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Left: 5 Governance Policy Switches + Revenue Split % */}
            <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <Power className="w-4 h-4 text-orange-500" />
                <span>{tr('Công Tắc Chính Sách Toàn Sàn', 'Platform-Wide Policy Switches')}</span>
              </h2>

              <div className="space-y-2">
                {[
                  {
                    field: 'master_enabled' as const,
                    vi: 'Công tắc tổng toàn sàn (Master Kill-Switch < 1s)',
                    en: 'Master Kill-Switch (Instant Platform-Wide Toggle)',
                  },
                  {
                    field: 'public_page_enabled' as const,
                    vi: 'Hiển thị trang công khai /san-gia & liên kết Footer (6 ngôn ngữ)',
                    en: 'Show Public /san-gia Page & Footer Link (6 Locales)',
                  },
                  {
                    field: 'require_seller_approval' as const,
                    vi: 'Bắt buộc Admin duyệt trước khi Shop Con lên sóng Tab Săn Giá',
                    en: 'Require Admin Approval Before Sub-Shop Tab Goes Live',
                  },
                  {
                    field: 'allow_seller_custom_keys' as const,
                    vi: 'Cho phép Shop Con gắn Key Affiliate riêng (tự khóa Hoàn Core Sàn)',
                    en: 'Allow Sub-Shops to Use Own Encrypted Affiliate Keys',
                  },
                  {
                    field: 'allow_cross_mall_in_subshop' as const,
                    vi: 'Cho phép gợi ý chéo sản phẩm Sàn Tổng bên trong Tab Shop Con',
                    en: 'Allow Cross-Mall Product Suggestions Inside Sub-Shop Tabs',
                  },
                ].map((sw) => {
                  const val = Boolean(globalSettings[sw.field]);
                  return (
                    <div
                      key={sw.field}
                      className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                        {isEn ? sw.en : sw.vi}
                      </span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={val}
                        onClick={() =>
                          setGlobalSettings((p) => ({
                            ...p,
                            [sw.field]: !p[sw.field],
                          }))
                        }
                        className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                          val ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                        }`}
                      >
                        <span
                          aria-hidden="true"
                          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                            val ? 'translate-x-5' : 'translate-x-0'
                          }`}
                        />
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Default Revenue Split % Editor */}
              <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {tr('Tỷ Lệ Chia Hoa Hồng Mặc Định (PLATFORM_POOL)', 'Default Revenue Split % (PLATFORM_POOL)')}
                  </span>
                  <span
                    className={`text-[11px] font-extrabold ${
                      splitSum <= 100 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {tr('Tổng', 'Total')}: {splitSum}% / 100%
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-2 text-xs">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      {tr('% Sàn Tổng', 'Platform %')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={globalSettings.split_pct.platform}
                      onChange={(e) =>
                        setGlobalSettings((p) => ({
                          ...p,
                          split_pct: { ...p.split_pct, platform: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      {tr('% Chủ Shop Con', 'Sub-Shop %')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={globalSettings.split_pct.seller}
                      onChange={(e) =>
                        setGlobalSettings((p) => ({
                          ...p,
                          split_pct: { ...p.split_pct, seller: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-400 mb-1">
                      {tr('% Hoàn Core Khách', 'Buyer Core %')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={globalSettings.split_pct.buyer_cashback}
                      onChange={(e) =>
                        setGlobalSettings((p) => ({
                          ...p,
                          split_pct: { ...p.split_pct, buyer_cashback: Number(e.target.value) },
                        }))
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Right: 5 Independent Mechanism Switches */}
            <div className="lg:col-span-6 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-3.5">
              <div className="space-y-3">
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-orange-500" />
                  <span>{tr('5 Công Tắc Cách Thức Giảm Giá Độc Lập', '5 Independent Price-Lowering Mechanisms')}</span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {tr(
                    'Khi Quản trị Sàn tắt bất kỳ cách thức nào tại đây, cách thức đó sẽ bị khóa ngay lập tức trên cả /san-gia lẫn toàn bộ Shop Con.',
                    'Disabling any mechanism here immediately suppresses it on both /san-gia and all Sub-Shops.'
                  )}
                </p>

                <div className="space-y-2">
                  {mechanismDefs.map((m) => {
                    const val = Boolean(globalSettings[m.key]);
                    return (
                      <div
                        key={m.key}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                      >
                        <span className="text-xs font-bold text-slate-900 dark:text-white">
                          {isEn ? m.en : m.vi}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={val}
                          onClick={() =>
                            setGlobalSettings((p) => ({
                              ...p,
                              [m.key]: !p[m.key],
                            }))
                          }
                          className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                            val ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                              val ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  disabled={saving || splitSum > 100}
                  onClick={() => handleSaveGlobalSettings()}
                  className="px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold shadow-sm inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {saving ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
                  <span>{tr('Lưu Toàn Bộ Công Tắc & Tỷ Lệ Chia', 'Save All Global Switches & Split %')}</span>
                </button>
              </div>
            </div>
          </div>

          {/* 4 Provider Cards Grid */}
          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
            <div>
              <h2 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
                <PlugZap className="w-4 h-4 text-indigo-500" />
                <span>{tr('4 Cổng Dữ Liệu Đối Chiếu (AES-256-GCM Plug-and-Play)', '4 Affiliate Data Provider Adapters (AES-256-GCM)')}</span>
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {tr(
                  'Cổng D1_CATALOG chạy sẵn ngay từ ngày đầu mà chưa cần API ngoài. Khi có API AccessTrade / Shopee / TikTok, cắm khóa mã hóa vào đây là kéo giá live ngay (0 cần deploy lại).',
                  'D1_CATALOG runs out-of-the-box without external keys. Plug in AccessTrade, Shopee OpenAPI, or TikTok Partner keys anytime for live external sync.'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              {providers.map((p) => {
                const maskedEntries = Object.entries(p.masked_credentials || {}).filter(([, v]) => Boolean(v));
                return (
                  <div
                    key={p.provider_id}
                    className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col justify-between space-y-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-extrabold font-mono text-slate-900 dark:text-white truncate">
                          {p.provider_id}
                        </span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={p.enabled}
                          disabled={saving}
                          onClick={() => handleToggleProviderQuick(p)}
                          className={`relative inline-flex h-5 w-9 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer ${
                            p.enabled ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                          }`}
                        >
                          <span
                            aria-hidden="true"
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition ${
                              p.enabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      <div className="flex items-center gap-1.5 flex-wrap text-[10px]">
                        <span
                          className={`px-2 py-0.5 rounded-full font-bold border ${
                            p.has_credentials || p.provider_id === 'D1_CATALOG'
                              ? 'bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-300 dark:border-emerald-500/30'
                              : 'bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30'
                          }`}
                        >
                          {p.provider_id === 'D1_CATALOG'
                            ? tr('Sẵn sàng nội bộ', 'Built-in Ready')
                            : p.has_credentials
                            ? tr('Đã mã hóa Key', 'Encrypted Key Set')
                            : tr('Chưa gắn Key', 'No Key Set')}
                        </span>
                        <span className="px-2 py-0.5 rounded-full font-mono bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300">
                          {p.last_health_status || 'IDLE'}
                        </span>
                      </div>

                      <div className="text-[11px] text-slate-600 dark:text-slate-400 space-y-0.5">
                        <div>
                          {tr('HH mặc định', 'Default Comm')}: <strong>{p.commission_default_pct}%</strong>
                        </div>
                        {maskedEntries.length > 0 && (
                          <div className="font-mono text-[10px] text-emerald-700 dark:text-emerald-400 truncate">
                            {maskedEntries.map(([k, v]) => `${k}: ${v}`).join(' · ')}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 pt-1">
                      <button
                        type="button"
                        onClick={() => handleOpenProviderModal(p)}
                        className="flex-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1 cursor-pointer"
                      >
                        <KeyRound className="w-3 h-3" />
                        <span>{tr('Cấu hình Key', 'Configure')}</span>
                      </button>
                      <button
                        type="button"
                        disabled={testingProviderId === p.provider_id}
                        onClick={() => handleTestProvider(p.provider_id)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-bold bg-indigo-600 hover:bg-indigo-700 text-white inline-flex items-center justify-center gap-1 cursor-pointer disabled:opacity-50"
                      >
                        <Activity className="w-3 h-3" />
                        <span>{testingProviderId === p.provider_id ? '...' : 'Test'}</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: SUB-SHOPS GOVERNANCE (APPROVE / REJECT / HOT-LOCK / OVERRIDE)*/}
      {/* =================================================================== */}
      {subTab === 'sellers' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-1.5 flex-wrap">
              {['all', 'PENDING', 'APPROVED', 'LOCKED', 'REJECTED'].map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setSellerStatusFilter(st)}
                  className={`px-2.5 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    sellerStatusFilter === st
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {st === 'all' ? tr('Tất cả Shop', 'All Shops') : st}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={sellerSearch}
                  onChange={(e) => setSellerSearch(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && fetchSellers()}
                  placeholder={tr('Tìm tên shop / slug...', 'Search shop / slug...')}
                  className="pl-8 pr-3 py-1.5 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                />
              </div>
              <button
                type="button"
                onClick={fetchSellers}
                className="px-3 py-1.5 rounded-xl text-xs font-bold bg-slate-900 dark:bg-white text-white dark:text-slate-950 cursor-pointer"
              >
                {tr('Lọc', 'Filter')}
              </button>
            </div>
          </div>

          {/* 1366x768 Zero-Overflow Table: 22% + 14% + 14% + 16% + 12% + 22% = 100% */}
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="table-fixed w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3 w-[22%] font-bold">{tr('Gian hàng (Sub-Shop)', 'Sub-Shop')}</th>
                  <th className="py-2.5 px-3 w-[14%] font-bold">{tr('Trạng thái', 'Status')}</th>
                  <th className="py-2.5 px-3 w-[14%] font-bold">{tr('Chế độ Key', 'Key Mode')}</th>
                  <th className="py-2.5 px-3 w-[16%] font-bold">{tr('5 Công tắc / Override', 'Mechanisms')}</th>
                  <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Click / Đơn', 'Clicks / Conv')}</th>
                  <th className="py-2.5 px-3 w-[22%] font-bold text-right">{tr('Thao tác Quản trị', 'Governance')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {sellers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      {tr('Chưa có gian hàng nào đăng ký cấu hình Săn Giá.', 'No sub-shops have configured Deal Hunter yet.')}
                    </td>
                  </tr>
                ) : (
                  sellers.map((row) => {
                    const isLocked = Boolean(row.admin_locked);
                    const status = String(row.approval_status || 'PENDING').toUpperCase();
                    const busy = busySellerId === row.seller_id;
                    const sm = row.seller_mechanisms || row.effective_mechanisms || {};
                    const activeMechsCount = [
                      sm.internal_shop_match ?? row.mech_internal_shop_match,
                      sm.cross_platform_compare ?? row.mech_cross_platform_compare,
                      sm.core_cashback ?? row.mech_core_cashback,
                      sm.hidden_vouchers ?? row.mech_hidden_vouchers,
                      sm.video_live_deals ?? row.mech_video_live_deals,
                    ].filter((v) => v !== 0 && v !== false).length;
                    const hasAdminOverride = Boolean(
                      (row.admin_override && Object.keys(row.admin_override).length > 0) ||
                        (row.admin_override_json && row.admin_override_json !== '{}') ||
                        row.custom_split_pct
                    );

                    return (
                      <tr key={row.seller_id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3">
                          <div
                            className="font-bold text-slate-900 dark:text-white truncate"
                            title={row.seller_name || row.name || row.seller_id}
                          >
                            {row.seller_name || row.name || row.seller_id}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono truncate">
                            /{row.seller_slug || row.slug || row.seller_id}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="flex flex-col gap-1">
                            {isLocked ? (
                              <span
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-extrabold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300 w-fit"
                                title={row.lock_reason || ''}
                              >
                                <Lock className="w-2.5 h-2.5" />
                                HOT-LOCKED
                              </span>
                            ) : (
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold w-fit ${
                                  status === 'APPROVED'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : status === 'REJECTED'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                {status}
                              </span>
                            )}
                            <span className="text-[10px] text-slate-500">
                              {row.enabled ? tr('Shop: BẬT', 'Shop: ON') : tr('Shop: TẮT', 'Shop: OFF')}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-bold truncate ${
                              row.credential_mode === 'SELLER_CUSTOM'
                                ? 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/20 dark:text-indigo-300'
                                : 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                            }`}
                          >
                            {row.credential_mode || 'PLATFORM_POOL'}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-200 truncate">
                            {activeMechsCount}/5 {tr('bật', 'on')}
                          </div>
                          {hasAdminOverride && (
                            <div className="text-[10px] text-orange-600 dark:text-orange-400 font-bold truncate">
                              {tr('Có Override Sàn', 'Admin Override')}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold truncate">
                            {Number(row.total_clicks ?? 0)} / {Number(row.total_conversions ?? 0)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1 flex-wrap">
                            {status !== 'APPROVED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => runSellerGovernanceAction(row.seller_id, 'approve')}
                                className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold cursor-pointer disabled:opacity-50"
                                title={tr('Phê duyệt', 'Approve')}
                              >
                                {tr('Duyệt', 'Approve')}
                              </button>
                            )}
                            {status !== 'REJECTED' && (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setSellerReasonText('');
                                  setSellerReasonModal({ mode: 'reject', row });
                                }}
                                className="px-2 py-1 rounded-lg border border-amber-300 dark:border-amber-500/40 text-amber-700 dark:text-amber-300 text-[10px] font-bold cursor-pointer"
                              >
                                {tr('Từ chối', 'Reject')}
                              </button>
                            )}
                            {isLocked ? (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => runSellerGovernanceAction(row.seller_id, 'unlock')}
                                className="px-2 py-1 rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Unlock className="w-3 h-3" />
                                <span>{tr('Mở', 'Unlock')}</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  setSellerReasonText('');
                                  setSellerReasonModal({ mode: 'lock', row });
                                }}
                                className="px-2 py-1 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                              >
                                <Lock className="w-3 h-3" />
                                <span>Hot-Lock</span>
                              </button>
                            )}
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => openSellerOverrideModal(row)}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer"
                              title={tr('Ghi đè 5 công tắc & % chia riêng', 'Per-Shop Mechanism & Split Override')}
                            >
                              <SlidersHorizontal className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: PLATFORM DEAL & VOUCHER VAULT                                */}
      {/* =================================================================== */}
      {subTab === 'catalog' && (
        <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setVaultView('offers')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
                  vaultView === 'offers'
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                <Video className="w-3.5 h-3.5" />
                <span>
                  {tr('Kho Deal Shopee / TikTok & Link Video', 'Platform Curated Deals')} ({catalogOffers.length})
                </span>
              </button>
              <button
                type="button"
                onClick={() => setVaultView('vouchers')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer inline-flex items-center gap-1.5 ${
                  vaultView === 'vouchers'
                    ? 'bg-orange-600 text-white border-orange-600'
                    : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                }`}
              >
                <Ticket className="w-3.5 h-3.5" />
                <span>
                  {tr('Kho Mã Giảm Giá Toàn Sàn', 'Platform Vouchers')} ({catalogVouchers.length})
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                if (vaultView === 'offers') {
                  setOfferForm({ ...EMPTY_OFFER_FORM });
                  setOfferModalOpen(true);
                } else {
                  setVoucherForm({ ...EMPTY_VOUCHER_FORM });
                  setVoucherModalOpen(true);
                }
              }}
              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {vaultView === 'offers'
                  ? tr('Thêm Deal Toàn Sàn', 'Add Platform Deal')
                  : tr('Thêm Mã Giảm Giá', 'Add Platform Voucher')}
              </span>
            </button>
          </div>

          {vaultView === 'offers' ? (
            /* 10% + 34% + 18% + 22% + 16% = 100% */
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="table-fixed w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-3 w-[10%] font-bold">{tr('Sàn', 'Plat')}</th>
                    <th className="py-2.5 px-3 w-[34%] font-bold">{tr('Sản phẩm & Từ khóa khớp', 'Title & Keywords')}</th>
                    <th className="py-2.5 px-3 w-[18%] font-bold">{tr('Giá bán / Gốc', 'Price')}</th>
                    <th className="py-2.5 px-3 w-[22%] font-bold">{tr('HH & Video/Live', 'Comm & Video')}</th>
                    <th className="py-2.5 px-3 w-[16%] font-bold text-right">{tr('Thao tác', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {catalogOffers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                        {tr('Kho Deal toàn sàn đang trống.', 'No platform curated offers found.')}
                      </td>
                    </tr>
                  ) : (
                    catalogOffers.map((o) => (
                      <tr key={o.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3">
                          <span
                            className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                              o.platform === 'TIKTOK'
                                ? 'bg-slate-900 text-white dark:bg-slate-700'
                                : 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300'
                            }`}
                          >
                            {o.platform}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-slate-900 dark:text-white truncate" title={o.title}>
                            {o.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate" title={o.normalized_keywords}>
                            {o.shop_name ? `${o.shop_name} · ` : ''}
                            {o.normalized_keywords}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-extrabold text-emerald-600 dark:text-emerald-400 truncate">
                            {formatVnd(o.listed_price_vnd)}
                          </div>
                          {Number(o.original_price_vnd || 0) > Number(o.listed_price_vnd || 0) && (
                            <div className="text-[10px] text-slate-400 line-through truncate">
                              {formatVnd(o.original_price_vnd)}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-semibold truncate">
                            {Number(o.commission_pct ?? 0)}% {tr('HH', 'Comm')}
                          </div>
                          {o.video_live_deal_url ? (
                            <div className="text-[10px] font-bold text-violet-600 dark:text-violet-400 truncate">
                              Video/Live: -{formatVnd(o.video_live_discount_vnd)}
                            </div>
                          ) : (
                            <div className="text-[10px] text-slate-400">—</div>
                          )}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setOfferForm({
                                  id: o.id,
                                  platform: o.platform === 'TIKTOK' ? 'TIKTOK' : 'SHOPEE',
                                  title: o.title || '',
                                  normalized_keywords: o.normalized_keywords || '',
                                  external_shop_id: o.external_shop_id || '',
                                  external_item_id: o.external_item_id || '',
                                  image_url: o.image_url || '',
                                  listed_price_vnd: Number(o.listed_price_vnd || 0),
                                  original_price_vnd: Number(o.original_price_vnd || 0),
                                  shop_name: o.shop_name || '',
                                  is_mall: Boolean(o.is_mall),
                                  commission_pct: Number(o.commission_pct ?? 8),
                                  target_url: o.target_url || '',
                                  video_live_deal_url: o.video_live_deal_url || '',
                                  video_live_discount_vnd: Number(o.video_live_discount_vnd || 0),
                                  linked_internal_product_id: o.linked_internal_product_id || '',
                                  is_active: o.is_active !== 0,
                                });
                                setOfferModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={tr('Sửa', 'Edit')}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteVaultTarget({ kind: 'offer', id: o.id, label: o.title })
                              }
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              title={tr('Xóa', 'Delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            /* 12% + 18% + 32% + 22% + 16% = 100% */
            <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="table-fixed w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                    <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Sàn', 'Platform')}</th>
                    <th className="py-2.5 px-3 w-[18%] font-bold">{tr('Mã Code', 'Code')}</th>
                    <th className="py-2.5 px-3 w-[32%] font-bold">{tr('Tiêu đề & Ngành hàng', 'Title & Category')}</th>
                    <th className="py-2.5 px-3 w-[22%] font-bold">{tr('Mức giảm', 'Discount')}</th>
                    <th className="py-2.5 px-3 w-[16%] font-bold text-right">{tr('Thao tác', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {catalogVouchers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 px-4 text-center text-slate-500">
                        {tr('Chưa có mã giảm giá nào trong kho Sàn Tổng.', 'No platform vouchers found.')}
                      </td>
                    </tr>
                  ) : (
                    catalogVouchers.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-2.5 px-3">
                          <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">
                            {v.platform}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 font-mono font-extrabold truncate">{v.code}</td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold truncate" title={v.title}>
                            {v.title}
                          </div>
                          <div className="text-[11px] text-slate-500 truncate">
                            {v.category_keyword || tr('Toàn ngành hàng', 'All categories')}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                            {v.discount_type === 'PERCENT'
                              ? `${v.discount_value}% (max ${formatVnd(v.max_discount_vnd)})`
                              : `-${formatVnd(v.discount_value)}`}
                          </div>
                          <div className="text-[10px] text-slate-500 truncate">
                            Min: {formatVnd(v.min_order_vnd)}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setVoucherForm({
                                  id: v.id,
                                  platform:
                                    v.platform === 'ALL'
                                      ? 'ALL'
                                      : v.platform === 'TIKTOK'
                                      ? 'TIKTOK'
                                      : 'SHOPEE',
                                  code: v.code || '',
                                  title: v.title || '',
                                  category_keyword: v.category_keyword || '',
                                  external_shop_id: v.external_shop_id || '',
                                  discount_type: v.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT',
                                  discount_value: Number(v.discount_value || 0),
                                  max_discount_vnd: Number(v.max_discount_vnd || 0),
                                  min_order_vnd: Number(v.min_order_vnd || 0),
                                  valid_until: v.valid_until ? String(v.valid_until).slice(0, 10) : '',
                                  is_active: v.is_active !== 0,
                                });
                                setVoucherModalOpen(true);
                              }}
                              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                              title={tr('Sửa', 'Edit')}
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setDeleteVaultTarget({ kind: 'voucher', id: v.id, label: v.code })
                              }
                              className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 cursor-pointer"
                              title={tr('Xóa', 'Delete')}
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: CLICKS & 2-STEP ATOMIC CORE CASHBACK SETTLEMENT (TIER-0)     */}
      {/* =================================================================== */}
      {subTab === 'conversions' && (
        <div className="space-y-4">
          {/* KPI Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>{tr('Tổng lượt giải mã link', 'Total Resolved Clicks')}</span>
                <MousePointerClick className="w-4 h-4 text-sky-500" />
              </div>
              <div className="mt-1 text-lg font-extrabold">{conversionSummary.total_clicks.toLocaleString()}</div>
            </div>
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>{tr('Đơn PENDING chờ duyệt', 'Pending Conversions')}</span>
                <ShieldAlert className="w-4 h-4 text-amber-500" />
              </div>
              <div className="mt-1 text-lg font-extrabold text-amber-600 dark:text-amber-400">
                {conversionSummary.pending_count} ({conversionSummary.pending_buyer_core.toLocaleString()} Core)
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>{tr('Core đã hoàn Ví Khách', 'Settled Buyer Core')}</span>
                <Coins className="w-4 h-4 text-emerald-500" />
              </div>
              <div className="mt-1 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
                +{conversionSummary.settled_buyer_core.toLocaleString()} Core
              </div>
            </div>
            <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 flex items-center justify-between">
                <span>{tr('Core chia Ví Shop Con', 'Settled Seller Core')}</span>
                <Store className="w-4 h-4 text-indigo-500" />
              </div>
              <div className="mt-1 text-lg font-extrabold text-indigo-600 dark:text-indigo-400">
                +{conversionSummary.settled_seller_core.toLocaleString()} Core
              </div>
            </div>
          </div>

          <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setLedgerView('conversions')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    ledgerView === 'conversions'
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {tr('Sổ Đối Soát Đơn & Hoàn Core', '2-Step Conversions Ledger')} ({conversions.length})
                </button>
                <button
                  type="button"
                  onClick={() => setLedgerView('clicks')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold border cursor-pointer ${
                    ledgerView === 'clicks'
                      ? 'bg-orange-600 text-white border-orange-600'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                  }`}
                >
                  {tr('Nhật Ký Click (click_code)', 'Click Audit Log')} ({clicks.length})
                </button>

                {ledgerView === 'conversions' &&
                  ['all', 'PENDING', 'APPROVED', 'REJECTED'].map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setConversionFilter(st)}
                      className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer ${
                        conversionFilter === st
                          ? 'bg-slate-900 text-white dark:bg-white dark:text-slate-950'
                          : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
              </div>

              <button
                type="button"
                onClick={() => setCreatePendingModalOpen(true)}
                className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{tr('Tạo Đơn PENDING Đối Soát / Thử', 'Create Pending Conversion')}</span>
              </button>
            </div>

            {ledgerView === 'conversions' ? (
              /* 18% + 18% + 16% + 20% + 12% + 16% = 100% */
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="table-fixed w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-3 w-[18%] font-bold">{tr('Cổng & Mã đơn ngoài', 'Provider & Order')}</th>
                      <th className="py-2.5 px-3 w-[18%] font-bold">{tr('Khách / Shop Con', 'Buyer / Shop')}</th>
                      <th className="py-2.5 px-3 w-[16%] font-bold">{tr('Giá trị & HH gộp', 'Order & Gross')}</th>
                      <th className="py-2.5 px-3 w-[20%] font-bold">{tr('Chia Core (Khách/Shop/Sàn)', 'Core Split')}</th>
                      <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Trạng thái', 'Status')}</th>
                      <th className="py-2.5 px-3 w-[16%] font-bold text-right">{tr('Duyệt Tier-0', 'Tier-0 Settle')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {conversions.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                          {tr('Chưa có bản ghi đối soát nào.', 'No conversion records yet.')}
                        </td>
                      </tr>
                    ) : (
                      conversions.map((c) => {
                        const st = String(c.status || 'PENDING').toUpperCase();
                        return (
                          <tr key={c.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                            <td className="py-2.5 px-3">
                              <div className="font-extrabold font-mono truncate" title={c.external_order_id}>
                                {c.external_order_id}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {c.provider} · {c.credential_mode}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="truncate font-semibold" title={c.buyer_member_id || ''}>
                                {tr('Khách', 'Buyer')}: {c.buyer_member_id || '—'}
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                Shop: {c.context_seller_id || 'MALL'}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="font-bold truncate">
                                {formatVnd(c.order_amount_vnd)}
                              </div>
                              <div className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold truncate">
                                {tr('HH', 'Comm')}: {formatVnd(c.gross_commission_vnd)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <div className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 truncate">
                                +{Number(c.buyer_cashback_core || 0).toLocaleString()} Core ({tr('Khách', 'Buyer')})
                              </div>
                              <div className="text-[10px] text-slate-500 truncate">
                                {tr('Shop', 'Shop')}: +{Number(c.seller_commission_core || 0)} · {tr('Sàn', 'Platform')}: +{Number(c.platform_share_core || 0)}
                              </div>
                            </td>
                            <td className="py-2.5 px-3">
                              <span
                                className={`inline-flex px-2 py-0.5 rounded-full text-[10px] font-extrabold ${
                                  st === 'APPROVED'
                                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300'
                                    : st === 'REJECTED'
                                    ? 'bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300'
                                    : 'bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300'
                                }`}
                              >
                                {st}
                              </span>
                            </td>
                            <td className="py-2.5 px-3 text-right">
                              {st === 'PENDING' ? (
                                <div className="inline-flex items-center justify-end gap-1">
                                  <button
                                    type="button"
                                    onClick={() => setSettleConfirmModal({ mode: 'approve_settle', row: c })}
                                    className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[10px] font-extrabold inline-flex items-center gap-1 cursor-pointer"
                                    title={tr('Duyệt & Cộng Core nguyên tử (Tier-0)', 'Approve & Settle Core (Tier-0)')}
                                  >
                                    <CheckCircle2 className="w-3 h-3" />
                                    <span>{tr('Giải ngân', 'Settle')}</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSettleRejectReason('');
                                      setSettleConfirmModal({ mode: 'reject', row: c });
                                    }}
                                    className="p-1 rounded-lg border border-rose-300 dark:border-rose-500/40 text-rose-600 dark:text-rose-400 cursor-pointer"
                                    title={tr('Từ chối', 'Reject')}
                                  >
                                    <XCircle className="w-3.5 h-3.5" />
                                  </button>
                                </div>
                              ) : (
                                <span className="text-[10px] text-slate-400 font-mono truncate">
                                  {c.settled_by || '—'}
                                </span>
                              )}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              /* Click Audit Log: 18% + 14% + 28% + 16% + 12% + 12% = 100% */
              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="table-fixed w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-3 w-[18%] font-bold">click_code</th>
                      <th className="py-2.5 px-3 w-[14%] font-bold">{tr('Nguồn', 'Surface')}</th>
                      <th className="py-2.5 px-3 w-[28%] font-bold">{tr('Link tra cứu', 'Input URL')}</th>
                      <th className="py-2.5 px-3 w-[16%] font-bold">{tr('Khách / Shop', 'Buyer / Shop')}</th>
                      <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Dự kiến', 'Est. Core')}</th>
                      <th className="py-2.5 px-3 w-[12%] font-bold text-right">{tr('Chế độ', 'Mode')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {clicks.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="py-8 px-4 text-center text-slate-500">
                          {tr('Chưa có lượt tra cứu link nào.', 'No link resolution clicks logged yet.')}
                        </td>
                      </tr>
                    ) : (
                      clicks.map((ck) => (
                        <tr key={ck.click_code} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                          <td className="py-2 px-3 font-mono font-bold truncate" title={ck.click_code}>
                            {ck.click_code}
                          </td>
                          <td className="py-2 px-3 truncate">
                            {ck.source_surface} · {ck.input_platform}
                          </td>
                          <td className="py-2 px-3 truncate text-slate-500" title={ck.input_url}>
                            {ck.input_url}
                          </td>
                          <td className="py-2 px-3 truncate">
                            {ck.buyer_member_id || 'Guest'} / {ck.context_seller_id || 'MALL'}
                          </td>
                          <td className="py-2 px-3 font-bold text-emerald-600 dark:text-emerald-400 truncate">
                            +{Number(ck.estimated_cashback_core || 0)} Core
                          </td>
                          <td className="py-2 px-3 text-right font-mono text-[10px] truncate">
                            {ck.credential_mode}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TOP-LAYER MODALS (<AccessibleModalShell>, 0 window.confirm)         */}
      {/* =================================================================== */}

      {/* 1. Provider Encrypted Credential Modal */}
      <AccessibleModalShell
        isOpen={Boolean(providerModal)}
        onClose={() => setProviderModal(null)}
        labelledBy="admin-dh-provider-modal-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto"
      >
        <h3 id="admin-dh-provider-modal-title" className="text-sm font-extrabold flex items-center gap-2 mb-3">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>
            {tr('Cấu Hình Khóa Mã Hóa AES-256-GCM', 'Configure AES-256-GCM Encrypted Credentials')} —{' '}
            {providerModal?.provider_id}
          </span>
        </h3>
        <form onSubmit={handleSaveProviderCredentials} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('% Hoa hồng mặc định', 'Default Commission %')}</label>
              <input
                type="number"
                min={0}
                max={80}
                step="0.5"
                value={providerCredForm.commission_default_pct}
                onChange={(e) =>
                  setProviderCredForm((p) => ({ ...p, commission_default_pct: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div className="flex flex-col justify-end gap-1.5">
              <label className="inline-flex items-center gap-2 font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={providerCredForm.enabled}
                  onChange={(e) => setProviderCredForm((p) => ({ ...p, enabled: e.target.checked }))}
                />
                <span>{tr('Kích hoạt cổng này', 'Enable Provider')}</span>
              </label>
            </div>
          </div>

          {providerModal?.provider_id !== 'D1_CATALOG' && (
            <>
              <div className="p-2.5 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30">
                <label className="inline-flex items-start gap-2 font-bold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={providerCredForm.auto_settle_postback}
                    onChange={(e) =>
                      setProviderCredForm((p) => ({ ...p, auto_settle_postback: e.target.checked }))
                    }
                    className="mt-0.5"
                  />
                  <span>
                    {tr(
                      'Tự động tất toán Core ngay khi nhận Webhook Postback hợp lệ',
                      'Auto-settle Core balances immediately on verified Webhook Postback'
                    )}{' '}
                    <span className="inline-flex px-1.5 py-0.5 rounded text-[10px] font-extrabold bg-rose-100 text-rose-800 dark:bg-rose-500/20 dark:text-rose-300">
                      Tier-0 DEAL_HUNTER_SETTLE
                    </span>
                  </span>
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">App ID / Partner ID</label>
                  <input
                    type="text"
                    value={providerCredForm.app_id}
                    onChange={(e) => setProviderCredForm((p) => ({ ...p, app_id: e.target.value }))}
                    placeholder={tr('Để trống nếu giữ nguyên', 'Leave blank to keep')}
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">UTM Source / Affiliate ID</label>
                  <input
                    type="text"
                    value={providerCredForm.utm_source}
                    onChange={(e) => setProviderCredForm((p) => ({ ...p, utm_source: e.target.value }))}
                    placeholder="universal_mall_vn"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold mb-1">
                    Campaign ID{' '}
                    {providerModal?.masked_credentials?.campaign_id && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                        ({providerModal.masked_credentials.campaign_id})
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={providerCredForm.campaign_id}
                    onChange={(e) => setProviderCredForm((p) => ({ ...p, campaign_id: e.target.value }))}
                    placeholder={tr('AccessTrade Campaign', 'AccessTrade Campaign')}
                    className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    Shopee Aff ID{' '}
                    {providerModal?.masked_credentials?.shopee_affiliate_id && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                        ({providerModal.masked_credentials.shopee_affiliate_id})
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={providerCredForm.shopee_affiliate_id}
                    onChange={(e) =>
                      setProviderCredForm((p) => ({ ...p, shopee_affiliate_id: e.target.value }))
                    }
                    placeholder="Shopee ID"
                    className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">
                    TikTok Aff ID{' '}
                    {providerModal?.masked_credentials?.tiktok_affiliate_id && (
                      <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono">
                        ({providerModal.masked_credentials.tiktok_affiliate_id})
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    value={providerCredForm.tiktok_affiliate_id}
                    onChange={(e) =>
                      setProviderCredForm((p) => ({ ...p, tiktok_affiliate_id: e.target.value }))
                    }
                    placeholder="TikTok ID"
                    className="w-full px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">API Key / Access Token (AES-256-GCM)</label>
                <input
                  type="password"
                  autoComplete="new-password"
                  value={providerCredForm.api_key}
                  onChange={(e) => setProviderCredForm((p) => ({ ...p, api_key: e.target.value }))}
                  placeholder={tr('Không bao giờ hiển thị lại sau khi lưu', 'Write-only encrypted secret')}
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block font-bold mb-1">API Secret / Signing Secret</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={providerCredForm.api_secret}
                    onChange={(e) => setProviderCredForm((p) => ({ ...p, api_secret: e.target.value }))}
                    placeholder="••••••••"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Webhook Postback Secret</label>
                  <input
                    type="password"
                    autoComplete="new-password"
                    value={providerCredForm.webhook_secret}
                    onChange={(e) => setProviderCredForm((p) => ({ ...p, webhook_secret: e.target.value }))}
                    placeholder="timingSafeEqualStr"
                    className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
              {providerModal?.has_credentials && (
                <label className="inline-flex items-center gap-2 text-rose-600 dark:text-rose-400 font-semibold cursor-pointer">
                  <input
                    type="checkbox"
                    checked={providerCredForm.clear_credentials}
                    onChange={(e) =>
                      setProviderCredForm((p) => ({ ...p, clear_credentials: e.target.checked }))
                    }
                  />
                  <span>{tr('Xóa khóa đã lưu của cổng này', 'Clear saved credentials')}</span>
                </label>
              )}
            </>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setProviderModal(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {tr('Đóng', 'Close')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              {saving ? tr('Đang mã hóa...', 'Encrypting...') : tr('Lưu Cấu Hình Cổng', 'Save Provider')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 2. Sub-Shop Reject / Hot-Lock Reason Modal */}
      <AccessibleModalShell
        isOpen={Boolean(sellerReasonModal)}
        onClose={() => setSellerReasonModal(null)}
        labelledBy="admin-dh-seller-reason-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="admin-dh-seller-reason-title" className="text-sm font-extrabold text-rose-600 dark:text-rose-400 mb-2">
          {sellerReasonModal?.mode === 'lock'
            ? tr('Khóa Nóng Tab Săn Giá Của Shop Con (Hot-Lock)', 'Hot-Lock Sub-Shop Deal Hunter')
            : tr('Từ Chối Yêu Cầu Bật Săn Giá Của Shop', 'Reject Sub-Shop Deal Hunter')}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 mb-3">
          Shop: <strong>{sellerReasonModal?.row?.seller_name || sellerReasonModal?.row?.seller_id}</strong>
        </p>
        <textarea
          rows={3}
          value={sellerReasonText}
          onChange={(e) => setSellerReasonText(e.target.value)}
          placeholder={tr('Nhập lý do hiển thị cho Chủ Shop...', 'Enter reason shown to Seller...')}
          className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
        />
        <div className="flex items-center justify-end gap-2 mt-4 text-xs">
          <button
            type="button"
            onClick={() => setSellerReasonModal(null)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
          >
            {tr('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving || !sellerReasonText.trim()}
            onClick={async () => {
              if (!sellerReasonModal) return;
              setSaving(true);
              const ok = await runSellerGovernanceAction(
                sellerReasonModal.row.seller_id,
                sellerReasonModal.mode,
                { reason: sellerReasonText.trim(), lock_reason: sellerReasonText.trim() }
              );
              setSaving(false);
              if (ok) setSellerReasonModal(null);
            }}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
          >
            {sellerReasonModal?.mode === 'lock' ? 'Hot-Lock' : tr('Xác nhận Từ chối', 'Confirm Reject')}
          </button>
        </div>
      </AccessibleModalShell>

      {/* 3. Per-Shop Mechanism & Split Override Modal */}
      <AccessibleModalShell
        isOpen={Boolean(overrideModalRow)}
        onClose={() => setOverrideModalRow(null)}
        labelledBy="admin-dh-override-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto"
      >
        <h3 id="admin-dh-override-title" className="text-sm font-extrabold mb-1">
          {tr('Ghi Đè (Override) Công Tắc & Hoa Hồng Riêng Cho Shop', 'Per-Shop Mechanism & Revenue Split Override')}
        </h3>
        <p className="text-xs text-slate-500 mb-3">
          Shop: <strong>{overrideModalRow?.seller_name || overrideModalRow?.seller_id}</strong>
        </p>
        <form onSubmit={handleSaveSellerOverride} className="space-y-3 text-xs">
          <div className="space-y-2">
            {mechanismDefs.map((m) => (
              <div
                key={m.key}
                className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
              >
                <span className="font-semibold truncate">{isEn ? m.en : m.vi}</span>
                <select
                  value={overrideForm.mechanisms[m.key]}
                  onChange={(e) =>
                    setOverrideForm((p) => ({
                      ...p,
                      mechanisms: {
                        ...p.mechanisms,
                        [m.key]: e.target.value as 'INHERIT' | 'FORCE_ON' | 'FORCE_OFF',
                      },
                    }))
                  }
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 font-bold shrink-0"
                >
                  <option value="INHERIT">{tr('Theo Shop chọn', 'Inherit Shop')}</option>
                  <option value="FORCE_OFF">{tr('Ép KHÓA (Admin Off)', 'Force LOCK OFF')}</option>
                  <option value="FORCE_ON">{tr('Cho phép Bật', 'Allow ON')}</option>
                </select>
              </div>
            ))}
          </div>

          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
            <label className="inline-flex items-center gap-2 font-extrabold cursor-pointer">
              <input
                type="checkbox"
                checked={overrideForm.useCustomSplit}
                onChange={(e) => setOverrideForm((p) => ({ ...p, useCustomSplit: e.target.checked }))}
              />
              <span>{tr('Áp dụng tỷ lệ chia % riêng cho Shop này', 'Use custom revenue split % for this shop')}</span>
            </label>

            {overrideForm.useCustomSplit && (
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block text-[11px] font-bold mb-1">{tr('% Sàn', 'Platform %')}</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={overrideForm.split.platform}
                    onChange={(e) =>
                      setOverrideForm((p) => ({
                        ...p,
                        split: { ...p.split, platform: Number(e.target.value) },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">{tr('% Shop', 'Seller %')}</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={overrideForm.split.seller}
                    onChange={(e) =>
                      setOverrideForm((p) => ({
                        ...p,
                        split: { ...p.split, seller: Number(e.target.value) },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold mb-1">{tr('% Khách', 'Buyer %')}</label>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={overrideForm.split.buyer_cashback}
                    onChange={(e) =>
                      setOverrideForm((p) => ({
                        ...p,
                        split: { ...p.split, buyer_cashback: Number(e.target.value) },
                      }))
                    }
                    className="w-full px-2.5 py-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700"
                  />
                </div>
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOverrideModalRow(null)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {tr('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer"
            >
              {tr('Lưu Override', 'Save Override')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 4. Platform Vault Offer Modal */}
      <AccessibleModalShell
        isOpen={offerModalOpen}
        onClose={() => setOfferModalOpen(false)}
        labelledBy="admin-dh-offer-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto"
      >
        <h3 id="admin-dh-offer-title" className="text-sm font-extrabold mb-3">
          {offerForm.id
            ? tr('Sửa Deal Đối Chiếu Toàn Sàn', 'Edit Platform Curated Deal')
            : tr('Thêm Deal Đối Chiếu Shopee / TikTok Toàn Sàn', 'Add Platform Curated Deal')}
        </h3>
        <form onSubmit={handleSubmitVaultOffer} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Nền tảng', 'Platform')}</label>
              <select
                value={offerForm.platform}
                onChange={(e) =>
                  setOfferForm((p) => ({ ...p, platform: e.target.value === 'TIKTOK' ? 'TIKTOK' : 'SHOPEE' }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              >
                <option value="SHOPEE">SHOPEE</option>
                <option value="TIKTOK">TIKTOK</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Tên Shop Mall', 'Shop Name')}</label>
              <input
                type="text"
                value={offerForm.shop_name}
                onChange={(e) => setOfferForm((p) => ({ ...p, shop_name: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">{tr('Tiêu đề sản phẩm *', 'Title *')}</label>
            <input
              type="text"
              required
              value={offerForm.title}
              onChange={(e) => setOfferForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div>
            <label className="block font-bold mb-1">{tr('Từ khóa khớp chuẩn hóa *', 'Normalized Keywords *')}</label>
            <input
              type="text"
              required
              value={offerForm.normalized_keywords}
              onChange={(e) => setOfferForm((p) => ({ ...p, normalized_keywords: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Giá bán (đ) *', 'Listed Price *')}</label>
              <input
                type="number"
                required
                min={1000}
                value={offerForm.listed_price_vnd}
                onChange={(e) => setOfferForm((p) => ({ ...p, listed_price_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giá gốc (đ)', 'Original Price')}</label>
              <input
                type="number"
                min={0}
                value={offerForm.original_price_vnd}
                onChange={(e) => setOfferForm((p) => ({ ...p, original_price_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('% Hoa hồng', 'Commission %')}</label>
              <input
                type="number"
                min={0}
                max={80}
                step="0.5"
                value={offerForm.commission_pct}
                onChange={(e) => setOfferForm((p) => ({ ...p, commission_pct: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">{tr('Link đích HTTPS *', 'Target HTTPS URL *')}</label>
            <input
              type="url"
              required
              value={offerForm.target_url}
              onChange={(e) => setOfferForm((p) => ({ ...p, target_url: e.target.value }))}
              placeholder="https://shopee.vn/product/123/456"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div className="col-span-2">
              <label className="block font-bold mb-1">{tr('Link Video / Live (tùy chọn)', 'Video / Live URL')}</label>
              <input
                type="url"
                value={offerForm.video_live_deal_url}
                onChange={(e) => setOfferForm((p) => ({ ...p, video_live_deal_url: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giảm thêm Video', 'Video Discount')}</label>
              <input
                type="number"
                min={0}
                value={offerForm.video_live_discount_vnd}
                onChange={(e) =>
                  setOfferForm((p) => ({ ...p, video_live_discount_vnd: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setOfferModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {tr('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer"
            >
              {tr('Lưu Deal', 'Save Deal')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 5. Platform Vault Voucher Modal */}
      <AccessibleModalShell
        isOpen={voucherModalOpen}
        onClose={() => setVoucherModalOpen(false)}
        labelledBy="admin-dh-voucher-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="admin-dh-voucher-title" className="text-sm font-extrabold mb-3">
          {voucherForm.id
            ? tr('Sửa Mã Giảm Giá Toàn Sàn', 'Edit Platform Voucher')
            : tr('Thêm Mã Giảm Giá Shopee / TikTok Toàn Sàn', 'Add Platform Voucher')}
        </h3>
        <form onSubmit={handleSubmitVaultVoucher} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Nền tảng', 'Platform')}</label>
              <select
                value={voucherForm.platform}
                onChange={(e) =>
                  setVoucherForm((p) => ({
                    ...p,
                    platform:
                      e.target.value === 'ALL'
                        ? 'ALL'
                        : e.target.value === 'TIKTOK'
                        ? 'TIKTOK'
                        : 'SHOPEE',
                  }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              >
                <option value="SHOPEE">SHOPEE</option>
                <option value="TIKTOK">TIKTOK</option>
                <option value="ALL">{tr('Tất cả (SHOPEE + TIKTOK)', 'ALL (Shopee + TikTok)')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Mã Code *', 'Code *')}</label>
              <input
                type="text"
                required
                value={voucherForm.code}
                onChange={(e) => setVoucherForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div>
            <label className="block font-bold mb-1">{tr('Tiêu đề *', 'Title *')}</label>
            <input
              type="text"
              required
              value={voucherForm.title}
              onChange={(e) => setVoucherForm((p) => ({ ...p, title: e.target.value }))}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Loại', 'Type')}</label>
              <select
                value={voucherForm.discount_type}
                onChange={(e) =>
                  setVoucherForm((p) => ({ ...p, discount_type: e.target.value === 'FIXED' ? 'FIXED' : 'PERCENT' }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              >
                <option value="PERCENT">%</option>
                <option value="FIXED">{tr('VNĐ', 'VND')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giá trị *', 'Value *')}</label>
              <input
                type="number"
                min={1}
                required
                value={voucherForm.discount_value}
                onChange={(e) => setVoucherForm((p) => ({ ...p, discount_value: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Tối đa (đ)', 'Max Cap')}</label>
              <input
                type="number"
                min={0}
                value={voucherForm.max_discount_vnd}
                onChange={(e) => setVoucherForm((p) => ({ ...p, max_discount_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Đơn tối thiểu (đ)', 'Min Order')}</label>
              <input
                type="number"
                min={0}
                value={voucherForm.min_order_vnd}
                onChange={(e) => setVoucherForm((p) => ({ ...p, min_order_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Từ khóa khớp', 'Category Keyword')}</label>
              <input
                type="text"
                value={voucherForm.category_keyword}
                onChange={(e) => setVoucherForm((p) => ({ ...p, category_keyword: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setVoucherModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {tr('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer"
            >
              {tr('Lưu Voucher', 'Save Voucher')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 6. Vault Delete Confirmation Modal (0 window.confirm) */}
      <AccessibleModalShell
        isOpen={Boolean(deleteVaultTarget)}
        onClose={() => setDeleteVaultTarget(null)}
        labelledBy="admin-dh-delete-vault-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="admin-dh-delete-vault-title" className="text-sm font-extrabold text-rose-600 dark:text-rose-400">
          {tr('Xác nhận xóa khỏi Kho Sàn Tổng', 'Confirm Platform Vault Deletion')}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
          {tr('Xóa vĩnh viễn mục:', 'Permanently delete:')} <strong>{deleteVaultTarget?.label}</strong>?
        </p>
        <div className="flex items-center justify-end gap-2 mt-4 text-xs">
          <button
            type="button"
            onClick={() => setDeleteVaultTarget(null)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
          >
            {tr('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleConfirmVaultDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white font-extrabold cursor-pointer"
          >
            {tr('Xác nhận Xóa', 'Delete')}
          </button>
        </div>
      </AccessibleModalShell>

      {/* 7. Create Manual / Test Pending Conversion Modal */}
      <AccessibleModalShell
        isOpen={createPendingModalOpen}
        onClose={() => setCreatePendingModalOpen(false)}
        labelledBy="admin-dh-create-conv-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="admin-dh-create-conv-title" className="text-sm font-extrabold mb-3">
          {tr('Ghi Nhận Đơn PENDING Chờ Đối Soát Bước 2', 'Record Pending Conversion (Step 1 of 2)')}
        </h3>
        <form onSubmit={handleCreatePendingConversion} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Cổng đối soát', 'Provider')}</label>
              <select
                value={pendingConvForm.provider}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, provider: e.target.value }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              >
                <option value="ACCESSTRADE">ACCESSTRADE</option>
                <option value="SHOPEE_OPENAPI">SHOPEE_OPENAPI</option>
                <option value="TIKTOK_PARTNER">TIKTOK_PARTNER</option>
                <option value="D1_CATALOG">D1_CATALOG</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Mã đơn hàng ngoài *', 'External Order ID *')}</label>
              <input
                type="text"
                required
                value={pendingConvForm.external_order_id}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, external_order_id: e.target.value }))}
                placeholder="SPX-ORD-20261209-01"
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">click_code</label>
              <input
                type="text"
                value={pendingConvForm.click_code}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, click_code: e.target.value }))}
                placeholder={tr('Tự động map nếu có', 'Auto-maps buyer/shop')}
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">buyer_member_id</label>
              <input
                type="text"
                value={pendingConvForm.buyer_member_id}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, buyer_member_id: e.target.value }))}
                placeholder="usr_..."
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">context_seller_id</label>
              <input
                type="text"
                value={pendingConvForm.context_seller_id}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, context_seller_id: e.target.value }))}
                placeholder="sel_..."
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Giá trị đơn (VNĐ)', 'Order Amount (VND)')}</label>
              <input
                type="number"
                min={0}
                value={pendingConvForm.order_amount_vnd}
                onChange={(e) => setPendingConvForm((p) => ({ ...p, order_amount_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Hoa hồng gộp (VNĐ) *', 'Gross Commission (VND) *')}</label>
              <input
                type="number"
                min={0}
                required
                value={pendingConvForm.gross_commission_vnd}
                onChange={(e) =>
                  setPendingConvForm((p) => ({ ...p, gross_commission_vnd: Number(e.target.value) }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>
          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setCreatePendingModalOpen(false)}
              className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
            >
              {tr('Hủy', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-extrabold cursor-pointer"
            >
              {tr('Ghi nhận PENDING', 'Record PENDING')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* 8. Tier-0 2-Step Approve & Settle Core / Reject Modal */}
      <AccessibleModalShell
        isOpen={Boolean(settleConfirmModal)}
        onClose={() => setSettleConfirmModal(null)}
        labelledBy="admin-dh-settle-modal-title"
        disableDismiss={saving}
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3
          id="admin-dh-settle-modal-title"
          className={`text-sm font-extrabold mb-2 ${
            settleConfirmModal?.mode === 'approve_settle'
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-rose-600 dark:text-rose-400'
          }`}
        >
          {settleConfirmModal?.mode === 'approve_settle'
            ? tr('Duyệt Giải Ngân Hoàn Ví Core Nguyên Tử (Tier-0)', 'Approve & Settle Atomic Core Cashback (Tier-0)')
            : tr('Từ Chối Đơn Đối Soát (Đơn Hủy / Hoàn Hàng)', 'Reject Conversion (Cancelled / Returned Order)')}
        </h3>
        {settleConfirmModal?.row && (
          <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs space-y-1 mb-3">
            <div>
              {tr('Mã đơn ngoài', 'External Order')}:{' '}
              <strong className="font-mono">{settleConfirmModal.row.external_order_id}</strong>
            </div>
            <div>
              {tr('Cộng Ví Khách mua', 'Credit Buyer Wallet')}:{' '}
              <strong className="text-emerald-600 dark:text-emerald-400">
                +{Number(settleConfirmModal.row.buyer_cashback_core || 0).toLocaleString()} Core
              </strong>
            </div>
            <div>
              {tr('Cộng Ví Shop Con', 'Credit Sub-Shop Wallet')}:{' '}
              <strong className="text-indigo-600 dark:text-indigo-400">
                +{Number(settleConfirmModal.row.seller_commission_core || 0).toLocaleString()} Core
              </strong>
            </div>
          </div>
        )}
        {settleConfirmModal?.mode === 'reject' && (
          <textarea
            rows={2}
            value={settleRejectReason}
            onChange={(e) => setSettleRejectReason(e.target.value)}
            placeholder={tr('Lý do từ chối (VD: Khách hủy đơn Shopee)...', 'Reject reason...')}
            className="w-full px-3 py-2 rounded-xl text-xs bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700 mb-3"
          />
        )}
        <div className="flex items-center justify-end gap-2 text-xs">
          <button
            type="button"
            onClick={() => setSettleConfirmModal(null)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 font-bold cursor-pointer"
          >
            {tr('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={handleConfirmSettleAction}
            className={`px-4 py-2 rounded-xl text-white font-extrabold cursor-pointer disabled:opacity-50 ${
              settleConfirmModal?.mode === 'approve_settle'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-rose-600 hover:bg-rose-700'
            }`}
          >
            {saving
              ? tr('Đang thực thi db.batch()...', 'Executing db.batch()...')
              : settleConfirmModal?.mode === 'approve_settle'
              ? tr('Xác nhận Cộng Ví Core', 'Confirm & Credit Core')
              : tr('Xác nhận Từ chối', 'Confirm Reject')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default AdminDealHunterModule;
