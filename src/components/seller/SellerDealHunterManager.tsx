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
import { getStorefrontLangPrefix, getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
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
  const { t, language, formatCurrency } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const localeTag = getStorefrontLocaleTag(language);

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
          t('sellerDealExt.errLoadConfigTitle'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      applyServerPayload(data);
    } catch {
      notify(
        t('sellerDealExt.errConnectionTitle'),
        t('sellerDealExt.errReachApi'),
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [getHeaders, applyServerPayload, notify, t]);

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
        t('sellerDealExt.errHotLockedTitle'),
        lockReason || t('sellerDealExt.errContactAdminUnlock'),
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
          t('sellerDealExt.errSaveConfigTitle'),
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
        t('sellerDealExt.savedConfigTitle'),
        t('sellerDealExt.savedConfigMsg'),
        'success'
      );
    } catch {
      notify(
        t('sellerDealExt.errConnectionTitle'),
        t('sellerDealExt.errSaveConfigNow'),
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
        notify(t('sellerDealExt.errSaveOfferTitle'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setOfferModalOpen(false);
      await loadData();
      notify(
        t('sellerDealExt.savedOfferTitle'),
        offerForm.title,
        'success'
      );
    } catch {
      notify(t('sellerDealExt.errConnectionTitle'), t('sellerDealExt.errSaveOfferMsg'), 'error');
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
          t('sellerDealExt.errSaveVoucherTitle'),
          data.error || `HTTP ${res.status}`,
          'error'
        );
        return;
      }
      setVoucherModalOpen(false);
      await loadData();
      notify(
        t('sellerDealExt.savedVoucherTitle'),
        voucherForm.code.toUpperCase(),
        'success'
      );
    } catch {
      notify(
        t('sellerDealExt.errConnectionTitle'),
        t('sellerDealExt.errSaveVoucherMsg'),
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
        notify(t('sellerDealExt.errDeleteTitle'), data.error || `HTTP ${res.status}`, 'error');
        return;
      }
      setDeleteTarget(null);
      await loadData();
      notify(t('sellerDealExt.deletedSuccessTitle'), deleteTarget.label, 'success');
    } catch {
      notify(t('sellerDealExt.errConnectionTitle'), t('sellerDealExt.errDeleteItemMsg'), 'error');
    } finally {
      setSavingItem(false);
    }
  };

  const mechanismList: Array<{
    key: MechanismKey;
    title: string;
    desc: string;
  }> = useMemo(
    () => [
      {
        key: 'mech_internal_shop_match',
        title: t('sellerDealExt.mechInternalMatchTitle'),
        desc: t('sellerDealExt.mechInternalMatchDesc'),
      },
      {
        key: 'mech_cross_platform_compare',
        title: t('sellerDealExt.mechCrossPlatformTitle'),
        desc: t('sellerDealExt.mechCrossPlatformDesc'),
      },
      {
        key: 'mech_core_cashback',
        title: t('sellerDealExt.mechCoreCashbackTitle'),
        desc: t('sellerDealExt.mechCoreCashbackDesc'),
      },
      {
        key: 'mech_hidden_vouchers',
        title: t('sellerDealExt.mechHiddenVouchersTitle'),
        desc: t('sellerDealExt.mechHiddenVouchersDesc'),
      },
      {
        key: 'mech_video_live_deals',
        title: t('sellerDealExt.mechVideoLiveTitle'),
        desc: t('sellerDealExt.mechVideoLiveDesc'),
      },
    ],
    [t]
  );

  const statusBanner = useMemo(() => {
    if (!globalPolicy.master_enabled) {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: ShieldAlert,
        badge: t('sellerDealExt.badgePlatformOff'),
        title: t('sellerDealExt.bannerPlatformOffTitle'),
        desc: t('sellerDealExt.bannerPlatformOffDesc'),
      };
    }
    if (adminLocked) {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: Lock,
        badge: t('sellerDealExt.badgeAdminLocked'),
        title: t('sellerDealExt.bannerAdminLockedTitle'),
        desc: lockReason || t('sellerDealExt.bannerAdminLockedDesc'),
      };
    }
    if (approvalStatus === 'REJECTED') {
      return {
        tone: 'bg-rose-50 text-rose-800 border-rose-200 dark:bg-rose-500/15 dark:text-rose-200 dark:border-rose-500/30',
        icon: AlertTriangle,
        badge: t('sellerDealExt.badgeRejected'),
        title: t('sellerDealExt.bannerRejectedTitle'),
        desc: lockReason || t('sellerDealExt.bannerRejectedDesc'),
      };
    }
    if (approvalStatus === 'APPROVED' || !globalPolicy.require_seller_approval) {
      return {
        tone: 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-500/15 dark:text-emerald-200 dark:border-emerald-500/30',
        icon: CheckCircle2,
        badge: t('sellerDealExt.badgeApproved'),
        title: enabled
          ? t('sellerDealExt.bannerApprovedOnTitle')
          : t('sellerDealExt.bannerApprovedOffTitle'),
        desc: enabled
          ? t('sellerDealExt.bannerApprovedOnDesc')
          : t('sellerDealExt.bannerApprovedOffDesc'),
      };
    }
    return {
      tone: 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-500/15 dark:text-amber-200 dark:border-amber-500/30',
      icon: Clock,
      badge: t('sellerDealExt.badgePending'),
      title: t('sellerDealExt.bannerPendingTitle'),
      desc: t('sellerDealExt.bannerPendingDesc'),
    };
  }, [globalPolicy, adminLocked, lockReason, approvalStatus, enabled, t]);

  const BannerIcon = statusBanner.icon;
  const publicStoreUrl = sellerSlug
    ? `${getStorefrontLangPrefix(language)}/gian-hang/${encodeURIComponent(sellerSlug)}`
    : null;

  if (loading) {
    return (
      <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-300 flex items-center justify-center gap-2">
        <RefreshCw className="w-4 h-4 animate-spin text-orange-500" />
        <span>{t('sellerDealExt.loadingConfig')}</span>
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
              {t('sellerDealExt.headerTitle')}
            </h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-extrabold border bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700">
              {statusBanner.badge}
            </span>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            {t('sellerDealExt.headerDesc')}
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
              <span>{t('sellerDealExt.btnViewStore')}</span>
            </a>
          )}
          <button
            type="button"
            onClick={loadData}
            className="p-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 cursor-pointer"
            title={t('sellerDealExt.btnRefresh')}
            aria-label={t('sellerDealExt.btnRefresh')}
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
            <span>{enabled ? t('sellerDealExt.tabEnabled') : t('sellerDealExt.tabDisabled')}</span>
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
            {t('sellerDealExt.btnDismiss')}
          </button>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t('sellerDealExt.kpiLookupsLabel')}</span>
            <MousePointerClick className="w-4 h-4 text-sky-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-slate-900 dark:text-white">
            {stats.total_clicks.toLocaleString(localeTag)}
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t('sellerDealExt.kpiPendingCommissionLabel')}</span>
            <Clock className="w-4 h-4 text-amber-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-amber-600 dark:text-amber-400">
            +{stats.pending_commission_core.toLocaleString(localeTag)} Core
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t('sellerDealExt.kpiSettledCommissionLabel')}</span>
            <Coins className="w-4 h-4 text-emerald-500" />
          </div>
          <div className="mt-1.5 text-lg font-extrabold text-emerald-600 dark:text-emerald-400">
            +{stats.approved_commission_core.toLocaleString(localeTag)} Core
          </div>
        </div>
        <div className="p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>{t('sellerDealExt.kpiCatalogLabel')}</span>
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
                {t('sellerDealExt.mechanismsHeading')}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('sellerDealExt.mechanismsSubtitle')}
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
                        {m.title}
                      </span>
                      {lockedByAdmin && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
                          <Lock className="w-2.5 h-2.5" />
                          {t('sellerDealExt.lockedByAdminBadge')}
                        </span>
                      )}
                      {!lockedByAdmin && lockedByCustomKey && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200 dark:bg-amber-500/15 dark:text-amber-300 dark:border-amber-500/30">
                          <Lock className="w-2.5 h-2.5" />
                          {t('sellerDealExt.lockedByCustomKeyBadge')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                      {m.desc}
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
                <span>{t('sellerDealExt.credModeHeading')}</span>
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {t('sellerDealExt.credModeSubtitle')}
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
                    {t('sellerDealExt.poolOptionTitle')}
                  </span>
                  <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white">
                    {t('sellerDealExt.recommendedBadge')}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  {platformWalletEnabled
                    ? t('sellerDealExt.poolOptionDesc', {
                        seller: effectiveSplit.seller,
                        buyer: effectiveSplit.buyer_cashback,
                        platform: effectiveSplit.platform,
                      })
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
                    {t('sellerDealExt.customOptionTitle')}
                  </span>
                  {!globalPolicy.allow_seller_custom_keys && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:border-rose-500/30">
                      <Lock className="w-2.5 h-2.5" />
                      {t('sellerDealExt.lockedByAdminBadge')}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-1">
                  {t('sellerDealExt.customOptionDesc')}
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
                      {t('sellerDealExt.customGuardrailTitle')}
                    </span>{' '}
                    {t('sellerDealExt.customGuardrailDesc')}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('sellerDealExt.labelAccessTradeApiKey')}{' '}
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
                          ? t('sellerDealExt.placeholderKeepSavedKey')
                          : t('sellerDealExt.placeholderEnterAccessTradeKey')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('sellerDealExt.labelAccessTradeUtmSource')}{' '}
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
                      placeholder={t('sellerDealExt.placeholderUtmSource')}
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('sellerDealExt.labelAccessTradeCampaignId')}{' '}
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
                          ? t('sellerDealExt.placeholderKeepSavedCampaignId')
                          : t('sellerDealExt.placeholderEnterCampaignId')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('sellerDealExt.labelShopeeAffiliateId')}{' '}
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
                          ? t('sellerDealExt.placeholderKeepSavedId')
                          : t('sellerDealExt.placeholderEnterShopeeAffId')
                      }
                      className="w-full px-2.5 py-1.5 rounded-lg text-xs bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 dark:text-slate-200 mb-1">
                      {t('sellerDealExt.labelTikTokAffiliateId')}{' '}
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
                          ? t('sellerDealExt.placeholderKeepSavedId')
                          : t('sellerDealExt.placeholderEnterTikTokAffId')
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
                    <span>{t('sellerDealExt.wipeSavedKeysLabel')}</span>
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
              <span>{t('sellerDealExt.btnSaveConfig')}</span>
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
                {t('sellerDealExt.tabCuratedOffers')} ({offers.length})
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
                {t('sellerDealExt.tabCuratedVouchers')} ({vouchers.length})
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
                  ? t('sellerDealExt.btnAddOffer')
                  : t('sellerDealExt.btnAddVoucher')}
              </span>
            </button>
          )}
        </div>

        {activeCatalogTab === 'offers' ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="table-fixed w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-slate-800">
                  <th className="py-2.5 px-3 w-[12%] font-bold">{t('sellerDealExt.colPlatform')}</th>
                  <th className="py-2.5 px-3 w-[34%] font-bold">{t('sellerDealExt.colProductKeywords')}</th>
                  <th className="py-2.5 px-3 w-[18%] font-bold">{t('sellerDealExt.colListedPrice')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{t('sellerDealExt.colVideoLiveComm')}</th>
                  <th className="py-2.5 px-3 w-[16%] font-bold text-right">{t('sellerDealExt.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {offers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      {t('sellerDealExt.emptyOffersText')}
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
                          {formatCurrency(row.listed_price_vnd)}
                        </div>
                        {Number(row.original_price_vnd || 0) > Number(row.listed_price_vnd || 0) && (
                          <div className="text-[10px] text-slate-400 line-through truncate">
                            {formatCurrency(row.original_price_vnd)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="truncate text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                          {t('sellerDealExt.commRateShort', { pct: Number(row.commission_pct ?? 0) })}
                        </div>
                        {row.video_live_deal_url ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-violet-600 dark:text-violet-400 truncate">
                            <Video className="w-3 h-3 shrink-0" />
                            -{formatCurrency(row.video_live_discount_vnd)}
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
                            title={t('sellerDealExt.btnEdit')}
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
                            title={t('sellerDealExt.btnDelete')}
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
                  <th className="py-2.5 px-3 w-[12%] font-bold">{t('sellerDealExt.colPlatform')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{t('sellerDealExt.colCode')}</th>
                  <th className="py-2.5 px-3 w-[32%] font-bold">{t('sellerDealExt.colTitleKeyword')}</th>
                  <th className="py-2.5 px-3 w-[20%] font-bold">{t('sellerDealExt.colDiscount')}</th>
                  <th className="py-2.5 px-3 w-[16%] font-bold text-right">{t('sellerDealExt.colActions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {vouchers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 px-4 text-center text-slate-500 dark:text-slate-400">
                      {t('sellerDealExt.emptyVouchersText')}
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
                          {v.category_keyword || t('sellerDealExt.allMatchingItems')}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-emerald-600 dark:text-emerald-400 truncate">
                          {v.discount_type === 'PERCENT'
                            ? t('sellerDealExt.discountPercentMax', {
                                pct: v.discount_value,
                                max: formatCurrency(v.max_discount_vnd),
                              })
                            : `-${formatCurrency(v.discount_value)}`}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate">
                          {t('sellerDealExt.minOrderLabel', { amount: formatCurrency(v.min_order_vnd) })}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            disabled={adminLocked || !canEdit}
                            onClick={() => openEditVoucher(v)}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-40"
                            title={t('sellerDealExt.btnEdit')}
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
                            title={t('sellerDealExt.btnDelete')}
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
            ? t('sellerDealExt.modalOfferEditTitle')
            : t('sellerDealExt.modalOfferAddTitle')}
        </h3>
        <form onSubmit={handleSubmitOffer} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldPlatform')}</label>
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
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldExternalShopName')}</label>
              <input
                type="text"
                value={offerForm.shop_name}
                onChange={(e) => setOfferForm((p) => ({ ...p, shop_name: e.target.value }))}
                placeholder={t('sellerDealExt.placeholderExternalShopName')}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
          </div>

          <div>
            <label className="block font-bold mb-1">{t('sellerDealExt.fieldProductTitle')}</label>
            <input
              type="text"
              required
              value={offerForm.title}
              onChange={(e) => setOfferForm((p) => ({ ...p, title: e.target.value }))}
              placeholder={t('sellerDealExt.placeholderProductTitle')}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div>
            <label className="block font-bold mb-1">
              {t('sellerDealExt.fieldNormalizedKeywords')}
            </label>
            <input
              type="text"
              required
              value={offerForm.normalized_keywords}
              onChange={(e) => setOfferForm((p) => ({ ...p, normalized_keywords: e.target.value }))}
              placeholder={t('sellerDealExt.placeholderNormalizedKeywords')}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldListedPrice')}</label>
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
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldOriginalPrice')}</label>
              <input
                type="number"
                min={0}
                value={offerForm.original_price_vnd}
                onChange={(e) => setOfferForm((p) => ({ ...p, original_price_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldEstCommission')}</label>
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
              {t('sellerDealExt.fieldTargetUrl')}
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
                {t('sellerDealExt.fieldVideoLiveUrl')}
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
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldVideoExtraOff')}</label>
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
              {t('sellerDealExt.btnCancel')}
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingItem ? t('sellerDealExt.btnSaving') : t('sellerDealExt.btnSaveOffer')}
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
            ? t('sellerDealExt.modalVoucherEditTitle')
            : t('sellerDealExt.modalVoucherAddTitle')}
        </h3>
        <form onSubmit={handleSubmitVoucher} className="space-y-3 text-xs">
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldPlatform')}</label>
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
                <option value="ALL">{t('sellerDealExt.optionAllPlatforms')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldVoucherCode')}</label>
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
            <label className="block font-bold mb-1">{t('sellerDealExt.fieldVoucherTitle')}</label>
            <input
              type="text"
              required
              value={voucherForm.title}
              onChange={(e) => setVoucherForm((p) => ({ ...p, title: e.target.value }))}
              placeholder={t('sellerDealExt.placeholderVoucherTitle')}
              className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
            />
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldDiscountType')}</label>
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
                <option value="FIXED">{t('sellerDealExt.currencyVndOption')}</option>
              </select>
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldDiscountValue')}</label>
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
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldMaxCap')}</label>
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
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldMinOrder')}</label>
              <input
                type="number"
                min={0}
                value={voucherForm.min_order_vnd}
                onChange={(e) => setVoucherForm((p) => ({ ...p, min_order_vnd: Number(e.target.value) }))}
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-300 dark:border-slate-700"
              />
            </div>
            <div>
              <label className="block font-bold mb-1">{t('sellerDealExt.fieldCategoryKeyword')}</label>
              <input
                type="text"
                value={voucherForm.category_keyword}
                onChange={(e) => setVoucherForm((p) => ({ ...p, category_keyword: e.target.value }))}
                placeholder={t('sellerDealExt.placeholderCategoryKeyword')}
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
              {t('sellerDealExt.btnCancel')}
            </button>
            <button
              type="submit"
              disabled={savingItem}
              className="px-4 py-2 rounded-xl bg-orange-600 hover:bg-orange-700 text-white font-extrabold cursor-pointer disabled:opacity-50"
            >
              {savingItem ? t('sellerDealExt.btnSaving') : t('sellerDealExt.btnSaveVoucher')}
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
          {t('sellerDealExt.modalDeleteTitle')}
        </h3>
        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2">
          {t('sellerDealExt.modalDeletePrompt')}{' '}
          <strong className="text-slate-900 dark:text-white">{deleteTarget?.label}</strong>
        </p>
        <div className="flex items-center justify-end gap-2 mt-4">
          <button
            type="button"
            onClick={() => setDeleteTarget(null)}
            className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            {t('sellerDealExt.btnCancel')}
          </button>
          <button
            type="button"
            disabled={savingItem}
            onClick={handleConfirmDelete}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-extrabold cursor-pointer disabled:opacity-50"
          >
            {savingItem ? t('sellerDealExt.btnDeleting') : t('sellerDealExt.btnConfirmDelete')}
          </button>
        </div>
      </AccessibleModalShell>
    </div>
  );
};

export default SellerDealHunterManager;
