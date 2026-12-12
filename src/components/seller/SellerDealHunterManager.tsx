import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  Link2,
  ShieldCheck,
  ShieldAlert,
  Lock,
  RefreshCw,
  Plus,
  Pencil,
  Trash2,
  Sparkles,
  Ticket,
  Video,
  Coins,
  MousePointerClick,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  KeyRound,
  Save,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';

export interface SellerDealHunterManagerProps {
  getHeaders: () => Record<string, string>;
  sellerSlug?: string;
  onRefreshSeller?: () => void;
  onShowToast?: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

type MechanismKey =
  | 'mech_internal_shop_match'
  | 'mech_cross_platform_compare'
  | 'mech_core_cashback'
  | 'mech_hidden_vouchers'
  | 'mech_video_live_deals';

interface CuratedOfferRow {
  id: string;
  platform: 'SHOPEE' | 'TIKTOK';
  title: string;
  normalized_keywords: string;
  external_shop_id: string;
  external_item_id: string;
  image_url: string;
  listed_price_vnd: number;
  original_price_vnd: number;
  shop_name: string;
  is_mall: number;
  commission_pct: number;
  target_url: string;
  video_live_deal_url: string;
  video_live_discount_vnd: number;
  linked_internal_product_id: string | null;
  is_active: number;
}

interface VoucherRow {
  id: string;
  platform: 'SHOPEE' | 'TIKTOK' | 'ALL';
  code: string;
  title: string;
  category_keyword: string;
  external_shop_id: string;
  discount_type: 'PERCENT' | 'FIXED';
  discount_value: number;
  max_discount_vnd: number;
  min_order_vnd: number;
  valid_until: string | null;
  is_active: number;
}

const EMPTY_OFFER_FORM = {
  id: '',
  platform: 'SHOPEE' as 'SHOPEE' | 'TIKTOK',
  title: '',
  normalized_keywords: '',
  external_shop_id: '',
  external_item_id: '',
  image_url: '',
  listed_price_vnd: 199000,
  original_price_vnd: 259000,
  shop_name: '',
  is_mall: true,
  commission_pct: 8,
  target_url: '',
  video_live_deal_url: '',
  video_live_discount_vnd: 0,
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

export const SellerDealHunterManager: React.FC<SellerDealHunterManagerProps> = ({
  getHeaders,
  sellerSlug,
  onShowToast,
}) => {
  const { t, language } = useLanguage();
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

  const [loading, setLoading] = useState<boolean>(true);
  const [savingConfig, setSavingConfig] = useState<boolean>(false);
  const [savingItem, setSavingItem] = useState<boolean>(false);
  const [activeCatalogTab, setActiveCatalogTab] = useState<'offers' | 'vouchers'>('offers');
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error' | 'info'; text: string } | null>(null);

  // Server state
  const [canEdit, setCanEdit] = useState<boolean>(true);
  const [approvalStatus, setApprovalStatus] = useState<'PENDING' | 'APPROVED' | 'REJECTED'>('PENDING');
  const [adminLocked, setAdminLocked] = useState<boolean>(false);
  const [lockReason, setLockReason] = useState<string>('');

  const [globalPolicy, setGlobalPolicy] = useState({
    master_enabled: true,
    require_seller_approval: true,
    allow_seller_custom_keys: true,
    mech_internal_shop_match: true,
    mech_cross_platform_compare: true,
    mech_core_cashback: true,
    mech_hidden_vouchers: true,
    mech_video_live_deals: true,
    split_pct: { platform: 30, seller: 20, buyer_cashback: 50 },
  });

  const [adminOverrides, setAdminOverrides] = useState<Partial<Record<MechanismKey, boolean>>>({});
  const [customSplitOverride, setCustomSplitOverride] = useState<{
    platform: number;
    seller: number;
    buyer_cashback: number;
  } | null>(null);

  // Editable Seller Config
  const [enabled, setEnabled] = useState<boolean>(false);
  const [credentialMode, setCredentialMode] = useState<'PLATFORM_POOL' | 'SELLER_CUSTOM'>('PLATFORM_POOL');
  const [mechanisms, setMechanisms] = useState<Record<MechanismKey, boolean>>({
    mech_internal_shop_match: true,
    mech_cross_platform_compare: true,
    mech_core_cashback: true,
    mech_hidden_vouchers: true,
    mech_video_live_deals: true,
  });

  // Encrypted credential status (masked flags ONLY — never raw saved secrets!)
  const [configuredKeys, setConfiguredKeys] = useState<{
    has_custom_credentials: boolean;
    accesstrade_api_key_masked: string;
    utm_source_masked: string;
    campaign_id_masked: string;
    shopee_affiliate_id_masked: string;
    tiktok_affiliate_id_masked: string;
  }>({
    has_custom_credentials: false,
    accesstrade_api_key_masked: '',
    utm_source_masked: '',
    campaign_id_masked: '',
    shopee_affiliate_id_masked: '',
    tiktok_affiliate_id_masked: '',
  });

  // Write-only inputs for updating encrypted credentials
  const [credInputs, setCredInputs] = useState({
    accesstrade_api_key: '',
    utm_source: '',
    campaign_id: '',
    shopee_affiliate_id: '',
    tiktok_affiliate_id: '',
  });
  const [clearSavedCustomKeys, setClearSavedCustomKeys] = useState<boolean>(false);

  // Stats & Catalog
  const [stats, setStats] = useState({
    total_clicks: 0,
    pending_commission_core: 0,
    approved_commission_core: 0,
    total_conversions: 0,
  });
  const [offers, setOffers] = useState<CuratedOfferRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);

  // Top-Layer Modals (0 window.confirm)
  const [offerModalOpen, setOfferModalOpen] = useState<boolean>(false);
  const [offerForm, setOfferForm] = useState(EMPTY_OFFER_FORM);
  const [voucherModalOpen, setVoucherModalOpen] = useState<boolean>(false);
  const [voucherForm, setVoucherForm] = useState(EMPTY_VOUCHER_FORM);
  const [deleteTarget, setDeleteTarget] = useState<{
    kind: 'offer' | 'voucher';
    id: string;
    label: string;
  } | null>(null);

  const notify = useCallback(
    (title: string, msg: string, type: 'success' | 'error' | 'info') => {
      setFeedback({ type, text: `${title}: ${msg}` });
      onShowToast?.(title, msg, type);
    },
    [onShowToast]
  );

  const applyServerPayload = useCallback((data: any) => {
    if (typeof data.can_edit === 'boolean') setCanEdit(data.can_edit);

    const gp = data.global_policy || data.policy || {};
    const gpMechs = gp.mechanisms || {};
    const gpSplit = gp.split_pct || data.split_pct || { platform: 30, seller: 20, buyer_cashback: 50 };
    setGlobalPolicy({
      master_enabled: gp.master_enabled !== false && gp.global_enabled !== false,
      require_seller_approval: gp.require_seller_approval !== false,
      allow_seller_custom_keys: gp.allow_seller_custom_keys !== false,
      mech_internal_shop_match:
        gp.mech_internal_shop_match !== undefined
          ? Boolean(gp.mech_internal_shop_match)
          : gpMechs.internal_shop_match !== false,
      mech_cross_platform_compare:
        gp.mech_cross_platform_compare !== undefined
          ? Boolean(gp.mech_cross_platform_compare)
          : gpMechs.cross_platform_compare !== false,
      mech_core_cashback:
        gp.mech_core_cashback !== undefined
          ? Boolean(gp.mech_core_cashback)
          : gpMechs.core_cashback !== false,
      mech_hidden_vouchers:
        gp.mech_hidden_vouchers !== undefined
          ? Boolean(gp.mech_hidden_vouchers)
          : gpMechs.hidden_vouchers !== false,
      mech_video_live_deals:
        gp.mech_video_live_deals !== undefined
          ? Boolean(gp.mech_video_live_deals)
          : gpMechs.video_live_deals !== false,
      split_pct: {
        platform: Number(gpSplit.platform ?? 30),
        seller: Number(gpSplit.seller ?? 20),
        buyer_cashback: Number(gpSplit.buyer_cashback ?? 50),
      },
    });

    const cfg = data.config || data.seller_config || {};
    setEnabled(Boolean(cfg.enabled));
    const statusRaw = String(cfg.approval_status || 'PENDING').toUpperCase();
    setApprovalStatus(
      statusRaw === 'APPROVED' ? 'APPROVED' : statusRaw === 'REJECTED' ? 'REJECTED' : 'PENDING'
    );
    setAdminLocked(Boolean(cfg.admin_locked));
    setLockReason(String(cfg.lock_reason || ''));
    setCredentialMode(cfg.credential_mode === 'SELLER_CUSTOM' ? 'SELLER_CUSTOM' : 'PLATFORM_POOL');

    const cfgMechs = cfg.mechanisms || {};
    setMechanisms({
      mech_internal_shop_match:
        cfgMechs.internal_shop_match !== undefined
          ? Boolean(cfgMechs.internal_shop_match)
          : cfg.mech_internal_shop_match !== 0 && cfg.mech_internal_shop_match !== false,
      mech_cross_platform_compare:
        cfgMechs.cross_platform_compare !== undefined
          ? Boolean(cfgMechs.cross_platform_compare)
          : cfg.mech_cross_platform_compare !== 0 && cfg.mech_cross_platform_compare !== false,
      mech_core_cashback:
        cfgMechs.core_cashback !== undefined
          ? Boolean(cfgMechs.core_cashback)
          : cfg.mech_core_cashback !== 0 && cfg.mech_core_cashback !== false,
      mech_hidden_vouchers:
        cfgMechs.hidden_vouchers !== undefined
          ? Boolean(cfgMechs.hidden_vouchers)
          : cfg.mech_hidden_vouchers !== 0 && cfg.mech_hidden_vouchers !== false,
      mech_video_live_deals:
        cfgMechs.video_live_deals !== undefined
          ? Boolean(cfgMechs.video_live_deals)
          : cfg.mech_video_live_deals !== 0 && cfg.mech_video_live_deals !== false,
    });

    let parsedOverride: Record<string, any> = {};
    if (cfg.admin_override && typeof cfg.admin_override === 'object') {
      parsedOverride = cfg.admin_override;
    } else if (typeof cfg.admin_override_json === 'string' && cfg.admin_override_json.trim()) {
      try {
        parsedOverride = JSON.parse(cfg.admin_override_json);
      } catch {}
    } else if (cfg.admin_locked_mechanisms && typeof cfg.admin_locked_mechanisms === 'object') {
      for (const [k, isLockedVal] of Object.entries(cfg.admin_locked_mechanisms)) {
        if (k === 'core_cashback' && cfg.credential_mode === 'SELLER_CUSTOM') continue;
        if (isLockedVal === true) parsedOverride[k] = false;
      }
    }
    const normalizedOverrides: Partial<Record<MechanismKey, boolean>> = {};
    const mapAlias: Array<[MechanismKey, string]> = [
      ['mech_internal_shop_match', 'internal_shop_match'],
      ['mech_cross_platform_compare', 'cross_platform_compare'],
      ['mech_core_cashback', 'core_cashback'],
      ['mech_hidden_vouchers', 'hidden_vouchers'],
      ['mech_video_live_deals', 'video_live_deals'],
    ];
    for (const [fullKey, shortKey] of mapAlias) {
      if (typeof parsedOverride[fullKey] === 'boolean') {
        normalizedOverrides[fullKey] = parsedOverride[fullKey];
      } else if (typeof parsedOverride[shortKey] === 'boolean') {
        normalizedOverrides[fullKey] = parsedOverride[shortKey];
      }
    }
    setAdminOverrides(normalizedOverrides);

    let parsedSplit: any = cfg.custom_split_pct || cfg.effective_split_pct || null;
    if (!parsedSplit && cfg.custom_split && typeof cfg.custom_split === 'object') {
      parsedSplit = cfg.custom_split;
    } else if (!parsedSplit && typeof cfg.custom_split_json === 'string' && cfg.custom_split_json.trim()) {
      try {
        parsedSplit = JSON.parse(cfg.custom_split_json);
      } catch {}
    }
    if (parsedSplit && typeof parsedSplit.seller === 'number') {
      setCustomSplitOverride({
        platform: Number(parsedSplit.platform ?? 30),
        seller: Number(parsedSplit.seller ?? 20),
        buyer_cashback: Number(parsedSplit.buyer_cashback ?? 50),
      });
    } else {
      setCustomSplitOverride(null);
    }

    const masked =
      cfg.credentials_masked || cfg.masked_credentials || data.credentials_masked || data.masked_credentials || {};
    setConfiguredKeys({
      has_custom_credentials: Boolean(
        cfg.has_credentials ||
          cfg.has_custom_credentials ||
          data.has_credentials ||
          data.has_custom_credentials ||
          masked.accesstrade_api_key ||
          masked.campaign_id ||
          masked.shopee_affiliate_id ||
          masked.tiktok_affiliate_id
      ),
      accesstrade_api_key_masked: String(masked.accesstrade_api_key || ''),
      utm_source_masked: String(masked.utm_source || ''),
      campaign_id_masked: String(masked.campaign_id || ''),
      shopee_affiliate_id_masked: String(masked.shopee_affiliate_id || ''),
      tiktok_affiliate_id_masked: String(masked.tiktok_affiliate_id || ''),
    });

    if (data.stats) {
      setStats({
        total_clicks: Number(data.stats.total_clicks ?? 0),
        pending_commission_core: Number(
          data.stats.pending_commission_core ?? data.stats.pending_core ?? 0
        ),
        approved_commission_core: Number(
          data.stats.approved_commission_core ?? data.stats.approved_core ?? 0
        ),
        total_conversions: Number(data.stats.total_conversions ?? 0),
      });
    }
    if (Array.isArray(data.offers)) setOffers(data.offers);
    if (Array.isArray(data.vouchers)) setVouchers(data.vouchers);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/deal-hunter', {
        method: 'GET',
        headers: getHeaders(),
        cache: 'no-store',
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(
          tr('Không tải được cấu hình Săn Giá', 'Failed to load Deal Hunter config'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      applyServerPayload(data);
    } catch {
      notify(
        tr('Lỗi kết nối', 'Connection error'),
        tr('Không thể kết nối máy chủ Săn Giá.', 'Unable to reach Deal Hunter API.'),
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [getHeaders, applyServerPayload, notify, tr]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const isMechanismLockedByAdmin = useCallback(
    (key: MechanismKey): boolean => {
      if (!globalPolicy.master_enabled) return true;
      if (globalPolicy[key] === false) return true;
      if (adminOverrides[key] === false) return true;
      return false;
    },
    [globalPolicy, adminOverrides]
  );

  const effectiveSplit = customSplitOverride || globalPolicy.split_pct;
  const effectiveCredentialMode =
    !globalPolicy.allow_seller_custom_keys && credentialMode === 'SELLER_CUSTOM'
      ? 'PLATFORM_POOL'
      : credentialMode;

  const handleSaveConfig = async (nextEnabledOverride?: boolean) => {
    if (adminLocked) {
      notify(
        tr('Đang bị Quản trị Sàn khóa nóng', 'Hot-locked by Platform Admin'),
        lockReason || tr('Vui lòng liên hệ Quản trị Sàn để mở khóa.', 'Contact Platform Admin to unlock.'),
        'error'
      );
      return;
    }
    setSavingConfig(true);
    try {
      const nextEnabled = typeof nextEnabledOverride === 'boolean' ? nextEnabledOverride : enabled;
      const customCredentialsPayload: Record<string, string> = {};
      if (credInputs.accesstrade_api_key.trim()) {
        customCredentialsPayload.accesstrade_api_key = credInputs.accesstrade_api_key.trim();
      }
      if (credInputs.utm_source.trim()) {
        customCredentialsPayload.utm_source = credInputs.utm_source.trim();
      }
      if (credInputs.campaign_id.trim()) {
        customCredentialsPayload.campaign_id = credInputs.campaign_id.trim();
      }
      if (credInputs.shopee_affiliate_id.trim()) {
        customCredentialsPayload.shopee_affiliate_id = credInputs.shopee_affiliate_id.trim();
      }
      if (credInputs.tiktok_affiliate_id.trim()) {
        customCredentialsPayload.tiktok_affiliate_id = credInputs.tiktok_affiliate_id.trim();
      }

      const payload: Record<string, any> = {
        enabled: nextEnabled,
        credential_mode: effectiveCredentialMode,
        mech_internal_shop_match: mechanisms.mech_internal_shop_match,
        mech_cross_platform_compare: mechanisms.mech_cross_platform_compare,
        mech_core_cashback:
          !platformWalletEnabled || effectiveCredentialMode === 'SELLER_CUSTOM' ? false : mechanisms.mech_core_cashback,
        mech_hidden_vouchers: mechanisms.mech_hidden_vouchers,
        mech_video_live_deals: mechanisms.mech_video_live_deals,
      };
      if (Object.keys(customCredentialsPayload).length > 0) {
        payload.custom_credentials = customCredentialsPayload;
        payload.credentials = customCredentialsPayload;
      }
      if (clearSavedCustomKeys) {
        payload.clear_credentials = true;
      }

      const res = await fetch('/api/seller/deal-hunter', {
        method: 'PUT',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(
          tr('Lưu cấu hình thất bại', 'Save failed'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      setCredInputs({
        accesstrade_api_key: '',
        utm_source: '',
        campaign_id: '',
        shopee_affiliate_id: '',
        tiktok_affiliate_id: '',
      });
      setClearSavedCustomKeys(false);
      if (data.config || data.seller_config) {
        applyServerPayload(data);
      } else {
        await loadData();
      }
      notify(
        tr('Đã lưu cấu hình Săn Giá', 'Deal Hunter settings saved'),
        tr(
          'Cấu hình công tắc và chế độ hoa hồng của shop đã được cập nhật.',
          'Your shop switches and affiliate credential mode have been updated.'
        ),
        'success'
      );
    } catch {
      notify(
        tr('Lỗi kết nối', 'Connection error'),
        tr('Không thể lưu cấu hình lúc này.', 'Could not save settings right now.'),
        'error'
      );
    } finally {
      setSavingConfig(false);
    }
  };

  const openCreateOffer = () => {
    setOfferForm({ ...EMPTY_OFFER_FORM });
    setOfferModalOpen(true);
  };

  const openEditOffer = (row: CuratedOfferRow) => {
    setOfferForm({
      id: row.id,
      platform: row.platform === 'TIKTOK' ? 'TIKTOK' : 'SHOPEE',
      title: row.title || '',
      normalized_keywords: row.normalized_keywords || '',
      external_shop_id: row.external_shop_id || '',
      external_item_id: row.external_item_id || '',
      image_url: row.image_url || '',
      listed_price_vnd: Number(row.listed_price_vnd || 0),
      original_price_vnd: Number(row.original_price_vnd || 0),
      shop_name: row.shop_name || '',
      is_mall: Boolean(row.is_mall),
      commission_pct: Number(row.commission_pct ?? 8),
      target_url: row.target_url || '',
      video_live_deal_url: row.video_live_deal_url || '',
      video_live_discount_vnd: Number(row.video_live_discount_vnd || 0),
      is_active: row.is_active !== 0,
    });
    setOfferModalOpen(true);
  };

  const handleSubmitOffer = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    try {
      const isEdit = Boolean(offerForm.id);
      const res = await fetch('/api/seller/deal-hunter/offers', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind: 'offer',
          entity_type: 'offer',
          ...offerForm,
          listed_price_vnd: Math.max(0, Math.round(Number(offerForm.listed_price_vnd) || 0)),
          original_price_vnd: Math.max(0, Math.round(Number(offerForm.original_price_vnd) || 0)),
          video_live_discount_vnd: Math.max(0, Math.round(Number(offerForm.video_live_discount_vnd) || 0)),
          commission_pct: Math.max(0, Number(offerForm.commission_pct) || 0),
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(tr('Không lưu được Deal', 'Failed to save offer'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setOfferModalOpen(false);
      await loadData();
      notify(
        tr('Đã lưu Deal đối chiếu', 'Curated deal saved'),
        offerForm.title,
        'success'
      );
    } catch {
      notify(tr('Lỗi kết nối', 'Connection error'), tr('Không thể lưu Deal.', 'Unable to save deal.'), 'error');
    } finally {
      setSavingItem(false);
    }
  };

  const openCreateVoucher = () => {
    setVoucherForm({ ...EMPTY_VOUCHER_FORM });
    setVoucherModalOpen(true);
  };

  const openEditVoucher = (row: VoucherRow) => {
    setVoucherForm({
      id: row.id,
      platform: row.platform === 'ALL' ? 'ALL' : row.platform === 'TIKTOK' ? 'TIKTOK' : 'SHOPEE',
      code: row.code || '',
      title: row.title || '',
      category_keyword: row.category_keyword || '',
      external_shop_id: row.external_shop_id || '',
      discount_type: row.discount_type === 'FIXED' ? 'FIXED' : 'PERCENT',
      discount_value: Number(row.discount_value || 0),
      max_discount_vnd: Number(row.max_discount_vnd || 0),
      min_order_vnd: Number(row.min_order_vnd || 0),
      valid_until: row.valid_until ? String(row.valid_until).slice(0, 10) : '',
      is_active: row.is_active !== 0,
    });
    setVoucherModalOpen(true);
  };

  const handleSubmitVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingItem(true);
    try {
      const isEdit = Boolean(voucherForm.id);
      const res = await fetch('/api/seller/deal-hunter/offers', {
        method: isEdit ? 'PUT' : 'POST',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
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
        notify(
          tr('Không lưu được Mã giảm giá', 'Failed to save voucher'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      setVoucherModalOpen(false);
      await loadData();
      notify(
        tr('Đã lưu Mã giảm giá', 'Voucher saved'),
        voucherForm.code.toUpperCase(),
        'success'
      );
    } catch {
      notify(
        tr('Lỗi kết nối', 'Connection error'),
        tr('Không thể lưu Mã giảm giá.', 'Unable to save voucher.'),
        'error'
      );
    } finally {
      setSavingItem(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setSavingItem(true);
    try {
      const params = new URLSearchParams({
        id: deleteTarget.id,
        kind: deleteTarget.kind,
        entity_type: deleteTarget.kind,
      });
      const res = await fetch(`/api/seller/deal-hunter/offers?${params.toString()}`, {
        method: 'DELETE',
        headers: { ...getHeaders(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: deleteTarget.id,
          kind: deleteTarget.kind,
          entity_type: deleteTarget.kind,
        }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        notify(tr('Xóa thất bại', 'Delete failed'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setDeleteTarget(null);
      await loadData();
      notify(tr('Đã xóa thành công', 'Deleted successfully'), deleteTarget.label, 'success');
    } catch {
      notify(tr('Lỗi kết nối', 'Connection error'), tr('Không thể xóa mục này.', 'Unable to delete item.'), 'error');
    } finally {
      setSavingItem(false);
    }
  };

  const mechanismList: Array<{
    key: MechanismKey;
    titleVi: string;
    titleEn: string;
    descVi: string;
    descEn: string;
  }> = useMemo(
    () => [
      {
        key: 'mech_internal_shop_match',
        titleVi: '1. Ưu tiên khớp sản phẩm nội bộ của Shop rẻ hơn',
        titleEn: '1. Match Cheaper Internal Shop Products',
        descVi: 'Tự động gợi ý sản phẩm đang bán trong gian hàng của bạn khi có mức giá thực trả tốt hơn link khách dán.',
        descEn: 'Suggest matching items directly from your store catalog when your net effective price beats the pasted link.',
      },
      {
        key: 'mech_cross_platform_compare',
        titleVi: '2. So sánh giá chéo Shopee ↔ TikTok Shop (Chống rác 45%–135%)',
        titleEn: '2. Cross-Platform Shopee ↔ TikTok Price Compare (45%–135% Guard)',
        descVi: 'Đối chiếu cùng mẫu sản phẩm giữa Shopee và TikTok Shop, tự lọc bỏ ốp lưng/phụ kiện giá rẻ lệch biên độ.',
        descEn: 'Compare identical SKUs across Shopee and TikTok Shop while filtering out cheap accessory noise.',
      },
      {
        key: 'mech_core_cashback',
        titleVi: '3. Hoàn tiền Affiliate về Ví Core khách mua',
        titleEn: '3. Buyer Core Wallet Affiliate Cashback',
        descVi: 'Trích % hoa hồng hoàn vào Ví Core sau đối soát 2 bước (chỉ áp dụng khi dùng Kho Affiliate chung Sàn Tổng).',
        descEn: 'Credit verified Core cashback to buyers after 2-step settlement (Platform Pool mode only).',
      },
      {
        key: 'mech_hidden_vouchers',
        titleVi: '4. Tự động khớp Kho Mã Giảm Giá ẩn Shopee / TikTok',
        titleEn: '4. Auto-Match Curated Shopee / TikTok Vouchers',
        descVi: 'Hiển thị dải mã giảm giá áp dụng được cho sản phẩm để khách sao chép 1 chạm trước khi sang app chốt đơn.',
        descEn: 'Surface matching voucher codes with 1-click copy to lower the buyer net checkout price.',
      },
      {
        key: 'mech_video_live_deals',
        titleVi: '5. Kho Link Shopee Video / TikTok Live gắn sẵn ưu đãi',
        titleEn: '5. Curated Shopee Video / TikTok Live Deal Links',
        descVi: 'Đính kèm nút mở link Video/Livestream chính thống có voucher giảm thêm cho đúng sản phẩm đó.',
        descEn: 'Attach verified Shopee Video or TikTok Live URLs offering extra live/video voucher discounts.',
      },
    ],
    []
  );

  const statusBanner = useMemo(() => {
    if (!globalPolicy.master_enabled) {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: ShieldAlert,
        badge: 'PLATFORM_OFF',
        title: tr('Tính năng Săn Giá toàn sàn đang tạm tắt bởi Quản trị Sàn', 'Platform Deal Hunter is temporarily disabled by Admin'),
        desc: tr(
          'Tab Săn Giá trên gian hàng công khai sẽ tự động ẩn cho tới khi Quản trị Sàn bật lại công tắc tổng.',
          'Your public store Deal Hunter tab remains hidden until Platform Admin re-enables the master switch.'
        ),
      };
    }
    if (adminLocked) {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: Lock,
        badge: 'ADMIN_LOCKED',
        title: tr('Đang bị Quản trị Sàn khóa nóng (ADMIN_LOCKED)', 'Hot-Locked by Platform Admin (ADMIN_LOCKED)'),
        desc:
          lockReason ||
          tr(
            'Mọi chỉnh sửa và Tab Săn Giá công khai của shop đang tạm khóa bởi Quản trị Sàn.',
            'Configuration updates and your public Deal Hunter tab are currently locked by Platform Admin.'
          ),
      };
    }
    if (approvalStatus === 'REJECTED') {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: AlertTriangle,
        badge: 'REJECTED',
        title: tr('Yêu cầu bật Tab Săn Giá đã bị từ chối (REJECTED)', 'Deal Hunter activation rejected (REJECTED)'),
        desc:
          lockReason ||
          tr(
            'Vui lòng kiểm tra lại kho Deal/cấu hình và bấm Lưu để gửi duyệt lại.',
            'Please review your curated deals and settings, then save to re-submit for review.'
          ),
      };
    }
    if (approvalStatus === 'APPROVED' || !globalPolicy.require_seller_approval) {
      return {
        tone: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30',
        icon: CheckCircle2,
        badge: 'APPROVED',
        title: enabled
          ? tr('Đang hoạt động trên Gian hàng công khai (APPROVED)', 'Live on your Public Storefront (APPROVED)')
          : tr('Đã được Admin phê duyệt — Đang tạm tắt bởi Shop', 'Approved by Admin — Currently paused by Shop'),
        desc: enabled
          ? tr(
              'Khách vào gian hàng của bạn có thể mở tab "Săn Giá Shopee / TikTok" để dán link đối chiếu ngay.',
              'Visitors on your storefront can now open the "Shopee / TikTok Deal Hunter" tab and paste links.'
            )
          : tr(
              'Gạt công tắc Bật bên phải để hiển thị tab Săn Giá trên trang gian hàng của bạn.',
              'Toggle the Enable switch on the right to publish the Deal Hunter tab on your store.'
            ),
      };
    }
    return {
      tone: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30',
      icon: Clock,
      badge: 'PENDING',
      title: tr('Đang chờ Quản trị Sàn phê duyệt (PENDING)', 'Awaiting Platform Admin Approval (PENDING)'),
      desc: tr(
        'Bạn có thể chuẩn bị sẵn kho Deal & Mã giảm giá ngay bây giờ. Tab công khai sẽ tự mở ngay khi Admin bấm Duyệt.',
        'You can prepare your curated deals and vouchers now. Your public tab goes live automatically once approved.'
      ),
    };
  }, [globalPolicy, adminLocked, lockReason, approvalStatus, enabled, tr]);

  const BannerIcon = statusBanner.icon;
  const publicStoreUrl = sellerSlug
    ? `${isEn ? '/en' : ''}/gian-hang/${encodeURIComponent(sellerSlug)}`
    : null;

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-orange-500" />
        <span>{tr('Đang tải cấu hình Săn Giá Shopee & TikTok...', 'Loading Shopee & TikTok Deal Hunter...')}</span>
      </div>
    );
  }

  return (
    <div className="space-y-4 text-slate-900 dark:text-white" data-testid="seller-deal-hunter-manager">
      {/* Header & Master Enable Switch */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="p-2 rounded-xl bg-orange-50 dark:bg-orange-500/15 text-orange-600 dark:text-orange-400 border border-orange-200 dark:border-orange-500/30">
              <Link2 className="w-4 h-4" />
            </span>
            <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {tr('Tab Săn Giá Rẻ Shopee & TikTok Shop', 'Shopee & TikTok Deal Hunter Tab')}
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
              {statusBanner.badge}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {tr(
              'Mở tab riêng trong gian hàng để khách dán link Shopee/TikTok so giá thực trả, nhận mã giảm giá và chốt đơn hàng nội bộ của shop bạn (0 đụng ô tìm kiếm sản phẩm).',
              'Add a dedicated tab inside your store where buyers paste Shopee/TikTok links to compare net prices, grab vouchers, and discover your cheaper store items.'
            )}
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {publicStoreUrl && (
            <a
              href={publicStoreUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="px-3 py-2 rounded-xl text-xs font-semibold border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 inline-flex items-center gap-1.5"
            >
              <ExternalLink className="w-3.5 h-3.5" />
              <span>{tr('Xem Gian Hàng', 'View Store')}</span>
            </a>
          )}
          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            title={tr('Làm mới', 'Refresh')}
            aria-label={tr('Làm mới', 'Refresh')}
          >
            <RefreshCw className="w-4 h-4" />
          </button>

          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            disabled={savingConfig || adminLocked || !canEdit}
            onClick={() => {
              const next = !enabled;
              setEnabled(next);
              handleSaveConfig(next);
            }}
            className={`px-3.5 py-2 rounded-xl text-xs font-bold border transition-all inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
              enabled
                ? 'bg-emerald-600 text-white border-emerald-600 shadow-sm'
                : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700'
            }`}
          >
            <span
              className={`w-2 h-2 rounded-full ${enabled ? 'bg-white' : 'bg-slate-400'}`}
              aria-hidden="true"
            />
            <span>{enabled ? tr('Đang BẬT Tab', 'Tab ENABLED') : tr('Đang TẮT Tab', 'Tab DISABLED')}</span>
          </button>
        </div>
      </div>

      {/* Status Banner */}
      <div className={`p-3.5 rounded-2xl border flex items-start gap-3 ${statusBanner.tone}`}>
        <BannerIcon className="w-5 h-5 shrink-0 mt-0.5" />
        <div className="min-w-0 flex-1 text-xs">
          <div className="font-extrabold">{statusBanner.title}</div>
          <div className="mt-0.5 opacity-90">{statusBanner.desc}</div>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3 rounded-xl border text-xs font-medium flex items-center justify-between gap-2 ${
            feedback.type === 'error'
              ? 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30'
              : 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30'
          }`}
        >
          <span>{feedback.text}</span>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="underline text-[11px] shrink-0 cursor-pointer"
          >
            {tr('Đóng', 'Dismiss')}
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{tr('Lượt tra link tại Shop', 'Store Link Lookups')}</span>
            <MousePointerClick className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-white">
            {stats.total_clicks.toLocaleString()}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{tr('Hoa hồng chờ đối soát', 'Pending Commission')}</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-amber-600 dark:text-amber-400">
            +{stats.pending_commission_core.toLocaleString()} Core
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{tr('Hoa hồng đã cộng Ví', 'Settled Commission')}</span>
            <Coins className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
            +{stats.approved_commission_core.toLocaleString()} Core
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{tr('Deal & Mã riêng của Shop', 'Curated Deals & Vouchers')}</span>
            <Sparkles className="w-4 h-4 text-orange-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-white">
            {offers.length} / {vouchers.length}
          </div>
        </div>
      </div>

      {/* Main 2-Column Settings Grid: 5 Mechanism Switches + Credential Mode */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        {/* 5 Independent Mechanism Switches */}
        <div className="lg:col-span-7 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {tr('5 Công Tắc Cách Thức Làm Rẻ Giá Của Shop', '5 Price-Lowering Mechanism Switches')}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {tr(
                  'Bật/tắt độc lập từng khối kết quả trên Tab Săn Giá của gian hàng trong phạm vi Quản trị Sàn cho phép.',
                  'Independently toggle each deal-hunting mechanism on your store tab within Platform Admin policy.'
                )}
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {!platformWalletEnabled && (
              <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-500/30 text-[11px] font-medium text-amber-800 dark:text-amber-300">
                {t('pw.dealHunterCashbackPaused')}
              </div>
            )}
            {mechanismList
              .filter((m) => platformWalletEnabled || m.key !== 'mech_core_cashback')
              .map((m) => {
              const lockedByAdmin = isMechanismLockedByAdmin(m.key);
              const lockedByCustomKey =
                m.key === 'mech_core_cashback' && effectiveCredentialMode === 'SELLER_CUSTOM';
              const isSwitchDisabled = lockedByAdmin || lockedByCustomKey || adminLocked || !canEdit;
              const effectiveOn = !lockedByAdmin && !lockedByCustomKey && Boolean(mechanisms[m.key]);

              return (
                <div
                  key={m.key}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">
                        {isEn ? m.titleEn : m.titleVi}
                      </span>
                      {lockedByAdmin && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
                          <Lock className="w-2.5 h-2.5" />
                          {tr('Đang khóa bởi Quản trị Sàn', 'Locked by Platform Admin')}
                        </span>
                      )}
                      {!lockedByAdmin && lockedByCustomKey && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                          <Lock className="w-2.5 h-2.5" />
                          {tr('Tự tắt khi dùng Key riêng', 'Disabled in Custom Key mode')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {isEn ? m.descEn : m.descVi}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={effectiveOn}
                    disabled={isSwitchDisabled}
                    onClick={() =>
                      setMechanisms((prev) => ({
                        ...prev,
                        [m.key]: !prev[m.key],
                      }))
                    }
                    className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                      effectiveOn ? 'bg-emerald-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                        effectiveOn ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>
              );
            })}
          </div>
        </div>

        {/* Credential Mode Selector (PLATFORM_POOL vs SELLER_CUSTOM AES-256-GCM) */}
        <div className="lg:col-span-5 p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5 flex flex-col justify-between">
          <div className="space-y-3">
            <div>
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <KeyRound className="w-4 h-4 text-indigo-500" />
                <span>{tr('Chế Độ Hoa Hồng Affiliate', 'Affiliate Credential Mode')}</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {tr(
                  'Chọn dùng kho Affiliate sẵn có của Sàn Tổng hoặc gắn khóa Affiliate riêng của Shop (mã hóa AES-256-GCM).',
                  'Use the zero-setup Platform Affiliate Pool or attach your own AES-256-GCM encrypted Affiliate keys.'
                )}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-2.5">
              {/* Option 1: PLATFORM_POOL */}
              <button
                type="button"
                disabled={adminLocked || !canEdit}
                onClick={() => setCredentialMode('PLATFORM_POOL')}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-50 ${
                  effectiveCredentialMode === 'PLATFORM_POOL'
                    ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-500 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {tr('Kho Chung Sàn Tổng (PLATFORM_POOL)', 'Platform Affiliate Pool (PLATFORM_POOL)')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                    {tr('Khuyên dùng', 'Recommended')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  {platformWalletEnabled
                    ? tr(
                        `Không cần tài khoản Affiliate riêng. Hoa hồng tự chia: Chủ Shop nhận ${effectiveSplit.seller}% (cộng Ví Seller Core), Khách mua nhận ${effectiveSplit.buyer_cashback}% Hoàn Ví Core, Sàn vận hành ${effectiveSplit.platform}%.`,
                        `Zero API keys required. Revenue split: ${effectiveSplit.seller}% credited to your Seller Core Wallet, ${effectiveSplit.buyer_cashback}% Buyer Core Cashback, ${effectiveSplit.platform}% Platform.`
                      )
                    : t('pw.dealHunterCashbackPaused')}
                </p>
              </button>

              {/* Option 2: SELLER_CUSTOM */}
              <button
                type="button"
                disabled={!globalPolicy.allow_seller_custom_keys || adminLocked || !canEdit}
                onClick={() => {
                  if (globalPolicy.allow_seller_custom_keys) setCredentialMode('SELLER_CUSTOM');
                }}
                className={`p-3 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-55 disabled:cursor-not-allowed ${
                  effectiveCredentialMode === 'SELLER_CUSTOM'
                    ? 'bg-indigo-50/70 dark:bg-indigo-500/10 border-indigo-500 shadow-sm'
                    : 'bg-slate-50 dark:bg-slate-950/60 border-slate-200 dark:border-slate-800 hover:border-slate-300'
                }`}
              >
                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    {tr('Key Affiliate Riêng Của Shop (SELLER_CUSTOM)', 'Seller Custom Affiliate Keys (SELLER_CUSTOM)')}
                  </span>
                  {!globalPolicy.allow_seller_custom_keys && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
                      <Lock className="w-2.5 h-2.5" />
                      {tr('Locked by Platform Admin', 'Locked by Platform Admin')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  {tr(
                    'Dành cho KOL/Shop lớn gắn mã AccessTrade / Shopee / TikTok riêng (100% doanh thu chảy thẳng về tài khoản ngoài của bạn).',
                    'For KOLs/Merchants attaching own AccessTrade, Shopee, or TikTok affiliate IDs (100% external payout directly to your network account).'
                  )}
                </p>
              </button>
            </div>

            {/* Custom Keys Form + P0 Core Cashback Security Notice */}
            {effectiveCredentialMode === 'SELLER_CUSTOM' && (
              <div className="p-3 rounded-xl bg-amber-50/80 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 space-y-2.5">
                <div className="flex items-start gap-2 text-[11px] text-amber-900 dark:text-amber-200">
                  <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                  <div>
                    <span className="font-extrabold">
                      {tr(
                        'Chốt chặn bảo vệ tài chính: Hoàn Ví Core Sàn tự động TẮT ở chế độ Key riêng.',
                        'Financial Guardrail: Platform Core Cashback is automatically DISABLED in Custom Key mode.'
                      )}
                    </span>{' '}
                    {tr(
                      'Mọi khóa lưu bằng mã hóa AES-256-GCM và không bao giờ trả khóa thô ra trình duyệt.',
                      'All keys are encrypted via AES-256-GCM and raw secrets are never returned to the browser.'
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      AccessTrade API Key{' '}
                      {configuredKeys.accesstrade_api_key_masked && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                          ({configuredKeys.accesstrade_api_key_masked})
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={credInputs.accesstrade_api_key}
                      onChange={(e) => setCredInputs((p) => ({ ...p, accesstrade_api_key: e.target.value }))}
                      placeholder={
                        configuredKeys.accesstrade_api_key_masked
                          ? tr('Để trống nếu giữ khóa đã lưu', 'Leave blank to keep saved key')
                          : tr('Nhập AccessTrade API Key...', 'Enter AccessTrade API Key...')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      AccessTrade UTM Source{' '}
                      {configuredKeys.utm_source_masked && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                          ({configuredKeys.utm_source_masked})
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={credInputs.utm_source}
                      onChange={(e) => setCredInputs((p) => ({ ...p, utm_source: e.target.value }))}
                      placeholder={tr('VD: shop_kol_vn', 'e.g. shop_kol_vn')}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      AccessTrade Campaign ID{' '}
                      {configuredKeys.campaign_id_masked && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                          ({configuredKeys.campaign_id_masked})
                        </span>
                      )}
                    </label>
                    <input
                      type="text"
                      value={credInputs.campaign_id}
                      onChange={(e) => setCredInputs((p) => ({ ...p, campaign_id: e.target.value }))}
                      placeholder={
                        configuredKeys.campaign_id_masked
                          ? tr('Để trống nếu giữ Campaign ID đã lưu', 'Leave blank to keep saved Campaign ID')
                          : tr('Nhập AccessTrade Campaign ID (tùy chọn)...', 'Enter AccessTrade Campaign ID (optional)...')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      Shopee Affiliate ID{' '}
                      {configuredKeys.shopee_affiliate_id_masked && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                          ({configuredKeys.shopee_affiliate_id_masked})
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={credInputs.shopee_affiliate_id}
                      onChange={(e) => setCredInputs((p) => ({ ...p, shopee_affiliate_id: e.target.value }))}
                      placeholder={
                        configuredKeys.shopee_affiliate_id_masked
                          ? tr('Để trống nếu giữ mã đã lưu', 'Leave blank to keep saved ID')
                          : tr('Nhập Shopee Affiliate ID...', 'Enter Shopee Affiliate ID...')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      TikTok Affiliate ID{' '}
                      {configuredKeys.tiktok_affiliate_id_masked && (
                        <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                          ({configuredKeys.tiktok_affiliate_id_masked})
                        </span>
                      )}
                    </label>
                    <input
                      type="password"
                      autoComplete="new-password"
                      value={credInputs.tiktok_affiliate_id}
                      onChange={(e) => setCredInputs((p) => ({ ...p, tiktok_affiliate_id: e.target.value }))}
                      placeholder={
                        configuredKeys.tiktok_affiliate_id_masked
                          ? tr('Để trống nếu giữ mã đã lưu', 'Leave blank to keep saved ID')
                          : tr('Nhập TikTok Affiliate ID...', 'Enter TikTok Affiliate ID...')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                </div>

                {configuredKeys.has_custom_credentials && (
                  <label className="inline-flex items-center gap-2 text-[11px] text-rose-700 dark:text-rose-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={clearSavedCustomKeys}
                      onChange={(e) => setClearSavedCustomKeys(e.target.checked)}
                    />
                    <span>{tr('Xóa toàn bộ khóa Affiliate riêng đã lưu khi bấm Lưu', 'Wipe saved custom keys on Save')}</span>
                  </label>
                )}
              </div>
            )}
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={savingConfig || adminLocked || !canEdit}
              onClick={() => handleSaveConfig()}
              className="w-full sm:w-auto px-4 py-2.5 rounded-xl bg-orange-600 hover:bg-orange-700 text-white text-xs font-extrabold shadow-sm inline-flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {savingConfig ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              <span>{tr('Lưu Công Tắc & Cấu Hình Hoa Hồng', 'Save Switches & Affiliate Settings')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Seller Curated Shopee/TikTok Offers & Vouchers Vault */}
      <div className="p-4 sm:p-5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setActiveCatalogTab('offers')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                activeCatalogTab === 'offers'
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Video className="w-3.5 h-3.5" />
              <span>
                {tr('Kho Deal Đối Chiếu & Link Video/Live', 'Curated Deals & Video/Live Links')} ({offers.length})
              </span>
            </button>
            <button
              type="button"
              onClick={() => setActiveCatalogTab('vouchers')}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer inline-flex items-center gap-1.5 ${
                activeCatalogTab === 'vouchers'
                  ? 'bg-orange-600 text-white border-orange-600'
                  : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
              }`}
            >
              <Ticket className="w-3.5 h-3.5" />
              <span>
                {tr('Kho Mã Giảm Giá Shopee / TikTok', 'Curated Shopee / TikTok Vouchers')} ({vouchers.length})
              </span>
            </button>
          </div>

          {canEdit && !adminLocked && (
            <button
              type="button"
              onClick={activeCatalogTab === 'offers' ? openCreateOffer : openCreateVoucher}
              className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 cursor-pointer hover:opacity-90 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>
                {activeCatalogTab === 'offers'
                  ? tr('Thêm Deal Shopee / TikTok', 'Add Shopee / TikTok Deal')
                  : tr('Thêm Mã Giảm Giá', 'Add Voucher')}
              </span>
            </button>
          )}
        </div>

        {activeCatalogTab === 'offers' ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="table-fixed w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Sàn', 'Platform')}</th>
                  <th className="py-2.5 px-3 w-[34%] font-bold">{tr('Sản phẩm & Từ khóa khớp', 'Product & Keywords')}</th>
                  <th className="py-2.5 px-3 w-[18%] font-bold">{tr('Giá niêm yết', 'Listed Price')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{tr('Video/Live & HH', 'Video/Live & Comm')}</th>
                  <th className="py-2.5 px-3 w-[16%] font-bold text-right">{tr('Thao tác', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {offers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      {tr(
                        'Chưa có Deal riêng nào. Bấm "Thêm Deal Shopee / TikTok" để gắn sản phẩm đối chiếu & link Video/Live của shop bạn.',
                        'No custom shop deals yet. Click "Add Shopee / TikTok Deal" to add curated offers and Video/Live links.'
                      )}
                    </td>
                  </tr>
                ) : (
                  offers.map((row) => (
                    <tr key={row.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <span
                          className={`inline-flex px-2 py-0.5 rounded-md text-[10px] font-extrabold ${
                            row.platform === 'TIKTOK'
                              ? 'bg-slate-900 text-white dark:bg-slate-700'
                              : 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300'
                          }`}
                        >
                          {row.platform}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={row.title}>
                          {row.title}
                        </div>
                        <div
                          className="text-[11px] text-slate-500 dark:text-slate-400 truncate"
                          title={row.normalized_keywords}
                        >
                          {row.shop_name ? `${row.shop_name} · ` : ''}
                          {row.normalized_keywords}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-extrabold text-emerald-600 dark:text-emerald-400 truncate">
                          {formatVnd(row.listed_price_vnd)}
                        </div>
                        {Number(row.original_price_vnd || 0) > Number(row.listed_price_vnd || 0) && (
                          <div className="text-[10px] text-slate-400 line-through truncate">
                            {formatVnd(row.original_price_vnd)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {tr('HH', 'Comm')}: {Number(row.commission_pct ?? 0)}%
                        </div>
                        {row.video_live_deal_url ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-600 dark:text-violet-400 truncate">
                            <Video className="w-3 h-3 shrink-0" />
                            -{formatVnd(row.video_live_discount_vnd)}
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={adminLocked || !canEdit}
                            onClick={() => openEditOffer(row)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40"
                            title={tr('Sửa', 'Edit')}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={adminLocked || !canEdit}
                            onClick={() =>
                              setDeleteTarget({ kind: 'offer', id: row.id, label: row.title })
                            }
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-40"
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
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="table-fixed w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3 w-[12%] font-bold">{tr('Sàn', 'Platform')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{tr('Mã Code', 'Code')}</th>
                  <th className="py-2.5 px-3 w-[32%] font-bold">{tr('Mô tả & Từ khóa', 'Title & Keyword')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{tr('Mức giảm', 'Discount')}</th>
                  <th className="py-2.5 px-3 w-[16%] font-bold text-right">{tr('Thao tác', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {vouchers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      {tr(
                        'Chưa có Mã giảm giá Shopee/TikTok riêng nào cho gian hàng.',
                        'No custom Shopee/TikTok vouchers added for your store yet.'
                      )}
                    </td>
                  </tr>
                ) : (
                  vouchers.map((v) => (
                    <tr key={v.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-2.5 px-3">
                        <span className="inline-flex px-2 py-0.5 rounded-md text-[10px] font-extrabold bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300">
                          {v.platform}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-extrabold text-slate-900 dark:text-white truncate">
                        {v.code}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900 dark:text-white truncate" title={v.title}>
                          {v.title}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          {v.category_keyword || tr('Mọi sản phẩm khớp', 'All matching items')}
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
                            disabled={adminLocked || !canEdit}
                            onClick={() => openEditVoucher(v)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40"
                            title={tr('Sửa', 'Edit')}
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={adminLocked || !canEdit}
                            onClick={() =>
                              setDeleteTarget({ kind: 'voucher', id: v.id, label: v.code })
                            }
                            className="p-1.5 rounded-lg border border-rose-200 dark:border-rose-500/30 hover:bg-rose-50 dark:hover:bg-rose-500/15 text-rose-600 dark:text-rose-400 cursor-pointer disabled:opacity-40"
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

      {/* Top-Layer Modal: Create / Edit Curated Offer */}
      <AccessibleModalShell
        isOpen={offerModalOpen}
        onClose={() => setOfferModalOpen(false)}
        labelledBy="seller-dh-offer-modal-title"
        disableDismiss={savingItem}
        panelClassName="w-full max-w-xl rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white max-h-[90vh] overflow-y-auto"
      >
        <h3 id="seller-dh-offer-modal-title" className="text-sm font-extrabold mb-3">
          {offerForm.id
            ? tr('Cập Nhật Deal Đối Chiếu Shopee / TikTok', 'Edit Curated Shopee / TikTok Offer')
            : tr('Thêm Deal Đối Chiếu Shopee / TikTok Mới', 'Add Curated Shopee / TikTok Offer')}
        </h3>
        <form onSubmit={handleSubmitOffer} className="space-y-3 text-xs">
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
              <label className="block font-bold mb-1">{tr('Tên shop trên sàn ngoài', 'External Shop Name')}</label>
              <input
                type="text"
                value={offerForm.shop_name}
                onChange={(e) => setOfferForm((p) => ({ ...p, shop_name: e.target.value }))}
                placeholder="Official Flagship Store"
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">{tr('Tên sản phẩm chuẩn *', 'Product Title *')}</label>
            <input
              type="text"
              required
              value={offerForm.title}
              onChange={(e) => setOfferForm((p) => ({ ...p, title: e.target.value }))}
              placeholder={tr('Tai nghe Bluetooth Anker Soundcore R50i NC', 'Anker Soundcore R50i NC Wireless Earbuds')}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">
              {tr('Từ khóa chuẩn hóa để khớp link *', 'Normalized Matching Keywords *')}
            </label>
            <input
              type="text"
              required
              value={offerForm.normalized_keywords}
              onChange={(e) => setOfferForm((p) => ({ ...p, normalized_keywords: e.target.value }))}
              placeholder={tr('anker soundcore r50i nc tai nghe bluetooth', 'anker soundcore r50i nc wireless earbuds')}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Giá bán (VNĐ) *', 'Listed Price (VND) *')}</label>
              <input
                type="number"
                min={1000}
                required
                value={offerForm.listed_price_vnd}
                onChange={(e) => setOfferForm((p) => ({ ...p, listed_price_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giá gốc (VNĐ)', 'Original Price')}</label>
              <input
                type="number"
                min={0}
                value={offerForm.original_price_vnd}
                onChange={(e) => setOfferForm((p) => ({ ...p, original_price_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('% Hoa hồng dự kiến', 'Est. Commission %')}</label>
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
            <label className="block font-bold mb-1">
              {tr('Link đích chính thức (HTTPS Shopee / TikTok) *', 'Target Official URL (HTTPS Shopee / TikTok) *')}
            </label>
            <input
              type="url"
              required
              value={offerForm.target_url}
              onChange={(e) => setOfferForm((p) => ({ ...p, target_url: e.target.value }))}
              placeholder="https://shopee.vn/product/123456/789012"
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <div className="sm:col-span-2">
              <label className="block font-bold mb-1">
                {tr('Link Shopee Video / TikTok Live (tùy chọn)', 'Shopee Video / TikTok Live URL (optional)')}
              </label>
              <input
                type="url"
                value={offerForm.video_live_deal_url}
                onChange={(e) => setOfferForm((p) => ({ ...p, video_live_deal_url: e.target.value }))}
                placeholder="https://sv.shopee.vn/share-video/..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giảm thêm Video (đ)', 'Video Extra Off')}</label>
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
              disabled={savingItem}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingItem ? tr('Đang lưu...', 'Saving...') : tr('Lưu Deal', 'Save Deal')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* Top-Layer Modal: Create / Edit Voucher */}
      <AccessibleModalShell
        isOpen={voucherModalOpen}
        onClose={() => setVoucherModalOpen(false)}
        labelledBy="seller-dh-voucher-modal-title"
        disableDismiss={savingItem}
        panelClassName="w-full max-w-lg rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="seller-dh-voucher-modal-title" className="text-sm font-extrabold mb-3">
          {voucherForm.id
            ? tr('Cập Nhật Mã Giảm Giá Đối Chiếu', 'Edit Curated Voucher')
            : tr('Thêm Mã Giảm Giá Shopee / TikTok', 'Add Shopee / TikTok Voucher')}
        </h3>
        <form onSubmit={handleSubmitVoucher} className="space-y-3 text-xs">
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
              <label className="block font-bold mb-1">{tr('Mã Voucher *', 'Voucher Code *')}</label>
              <input
                type="text"
                required
                value={voucherForm.code}
                onChange={(e) => setVoucherForm((p) => ({ ...p, code: e.target.value.toUpperCase() }))}
                placeholder="LIVE50K"
                className="w-full px-3 py-2 rounded-xl font-mono bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">{tr('Mô tả ưu đãi *', 'Voucher Title *')}</label>
            <input
              type="text"
              required
              value={voucherForm.title}
              onChange={(e) => setVoucherForm((p) => ({ ...p, title: e.target.value }))}
              placeholder={tr(
                'Giảm 15% tối đa 50.000đ đơn từ 99.000đ',
                '15% OFF up to 50,000 VND on orders from 99,000 VND'
              )}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{tr('Loại giảm', 'Discount Type')}</label>
              <select
                value={voucherForm.discount_type}
                onChange={(e) =>
                  setVoucherForm((p) => ({
                    ...p,
                    discount_type: e.target.value === 'FIXED' ? 'FIXED' : 'PERCENT',
                  }))
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              >
                <option value="PERCENT">%</option>
                <option value="FIXED">{tr('VNĐ', 'VND')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Giá trị giảm *', 'Value *')}</label>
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
              <label className="block font-bold mb-1">{tr('Giảm tối đa (đ)', 'Max Cap (VND)')}</label>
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
              <label className="block font-bold mb-1">{tr('Đơn tối thiểu (đ)', 'Min Order (VND)')}</label>
              <input
                type="number"
                min={0}
                value={voucherForm.min_order_vnd}
                onChange={(e) => setVoucherForm((p) => ({ ...p, min_order_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{tr('Từ khóa ngành hàng', 'Category Keyword')}</label>
              <input
                type="text"
                value={voucherForm.category_keyword}
                onChange={(e) => setVoucherForm((p) => ({ ...p, category_keyword: e.target.value }))}
                placeholder={tr('Để trống = mọi mặt hàng', 'Blank = all items')}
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
              disabled={savingItem}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingItem ? tr('Đang lưu...', 'Saving...') : tr('Lưu Voucher', 'Save Voucher')}
            </button>
          </div>
        </form>
      </AccessibleModalShell>

      {/* Top-Layer Modal: In-App Delete Confirmation (0 window.confirm) */}
      <AccessibleModalShell
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        labelledBy="seller-dh-delete-modal-title"
        disableDismiss={savingItem}
        panelClassName="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-5 text-slate-900 dark:text-white"
      >
        <h3 id="seller-dh-delete-modal-title" className="text-sm font-extrabold text-rose-600 dark:text-rose-400">
          {tr('Xác nhận xóa mục đã chọn', 'Confirm Deletion')}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
          {tr('Bạn có chắc chắn muốn xóa', 'Are you sure you want to delete')}{' '}
          <strong className="text-slate-900 dark:text-white">{deleteTarget?.label}</strong>?
        </p>
        <div className="flex items-center justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            {tr('Hủy', 'Cancel')}
          </button>
          <button
            type="button"
            disabled={savingItem}
            onClick={handleConfirmDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
          >
            {savingItem ? tr('Đang xóa...', 'Deleting...') : tr('Xác nhận Xóa', 'Delete Now')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default SellerDealHunterManager;
