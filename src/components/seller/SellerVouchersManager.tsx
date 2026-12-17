import React, { useEffect, useState } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Ticket,
  Plus,
  Trash2,
  Power,
  Copy,
  Check,
  FolderKanban,
  AlertCircle,
  Edit3,
  Clock,
  Sparkles,
  EyeOff,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import { parseSafeJsonArray } from '../../config/sellerIndustries';
import { useModalEscape } from '../../hooks/useModalEscape';

interface SellerVouchersManagerProps {
  seller: any;
  getHeaders: () => Record<string, string>;
  onSellerUpdated: (nextSeller: any) => void;
  onNotify: (msg: string) => void;
}

type CampaignMode = 'STANDARD' | 'FLASH_DROP' | 'FIRST_ORDER' | 'COMBO_QTY' | 'HIDDEN_CODE';
type ScopeMode = 'ALL_SHOP' | 'SHOP_CATEGORY' | 'SPECIFIC_PRODUCTS';

interface VoucherFormState {
  code: string;
  title: string;
  description: string;
  campaignMode: CampaignMode;
  discountType: 'FIXED' | 'PERCENT';
  discountValue: string;
  maxDiscountCore: string;
  minOrderCore: string;
  usageLimit: string;
  perUserLimit: string;
  minQty: string;
  startsAt: string;
  expiresAt: string;
  scopeMode: ScopeMode;
  targetShopCategory: string;
  targetProductIds: string[];
}

const DEFAULT_FORM_STATE: VoucherFormState = {
  code: '',
  title: '',
  description: '',
  campaignMode: 'STANDARD',
  discountType: 'FIXED',
  discountValue: '20000',
  maxDiscountCore: '',
  minOrderCore: '0',
  usageLimit: '100',
  perUserLimit: '1',
  minQty: '1',
  startsAt: '',
  expiresAt: '',
  scopeMode: 'ALL_SHOP',
  targetShopCategory: '',
  targetProductIds: [],
};

function toDatetimeLocalValue(iso?: string | null): string {
  if (!iso) return '';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  const tzOffsetMs = dt.getTimezoneOffset() * 60000;
  return new Date(dt.getTime() - tzOffsetMs).toISOString().slice(0, 16);
}

export const SellerVouchersManager: React.FC<SellerVouchersManagerProps> = ({
  seller,
  getHeaders,
  onSellerUpdated,
  onNotify,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const formatAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);
  const [vouchers, setVouchers] = useState<any[]>([]);
  const [shopProducts, setShopProducts] = useState<Array<{ id: string; name: string; price_core: number; shop_category?: string }>>([]);
  const [policy, setPolicy] = useState<{ max_active_per_shop: number; max_percent_discount: number }>({
    max_active_per_shop: 10,
    max_percent_discount: 80,
  });
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [copiedId, setCopiedId] = useState<string>('');

  // Create Form
  const [form, setForm] = useState<VoucherFormState>(DEFAULT_FORM_STATE);
  const [creating, setCreating] = useState<boolean>(false);

  // Edit Modal
  const [editingVoucher, setEditingVoucher] = useState<any | null>(null);
  const [editForm, setEditForm] = useState<VoucherFormState>(DEFAULT_FORM_STATE);
  const [savingEdit, setSavingEdit] = useState<boolean>(false);
  useModalEscape(Boolean(editingVoucher), () => setEditingVoucher(null));

  // Shop Custom Collections
  const [collections, setCollections] = useState<string[]>(() =>
    parseSafeJsonArray<string>(seller?.shop_categories_json).filter((c) => typeof c === 'string' && c.trim())
  );
  const [newCollection, setNewCollection] = useState<string>('');
  const [savingCols, setSavingCols] = useState<boolean>(false);

  useEffect(() => {
    setCollections(
      parseSafeJsonArray<string>(seller?.shop_categories_json).filter((c) => typeof c === 'string' && c.trim())
    );
  }, [seller?.shop_categories_json]);

  const fetchVouchers = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/seller/vouchers', { headers: getHeaders() });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setVouchers(data.vouchers || []);
        if (Array.isArray(data.products)) setShopProducts(data.products);
        if (data.policy) {
          setPolicy({
            max_active_per_shop: Number(data.policy.max_active_per_shop) || 10,
            max_percent_discount: Number(data.policy.max_percent_discount) || 80,
          });
        }
      }
    } catch {}
    setLoading(false);
  };

  useEffect(() => {
    fetchVouchers();
  }, []);

  const applyCampaignModeDefaults = (prev: VoucherFormState, nextMode: CampaignMode): VoucherFormState => {
    const next: VoucherFormState = { ...prev, campaignMode: nextMode };
    if (nextMode === 'COMBO_QTY' && (parseInt(prev.minQty, 10) || 1) < 2) {
      next.minQty = '2';
    } else if (nextMode !== 'COMBO_QTY' && nextMode !== 'STANDARD') {
      next.minQty = prev.minQty || '1';
    }
    return next;
  };

  const buildPayloadFromForm = (f: VoucherFormState) => {
    const isHidden = f.campaignMode === 'HIDDEN_CODE';
    const isFirstOrder = f.campaignMode === 'FIRST_ORDER';
    const minQtyVal = f.campaignMode === 'COMBO_QTY' ? Math.max(2, parseInt(f.minQty, 10) || 2) : Math.max(1, parseInt(f.minQty, 10) || 1);

    return {
      code: f.code.trim().toUpperCase(),
      title: f.title.trim(),
      description: f.description.trim() || null,
      discount_type: f.discountType,
      discount_value: parseInt(f.discountValue, 10) || 1,
      max_discount_core: f.maxDiscountCore ? parseInt(f.maxDiscountCore, 10) : null,
      min_order_core: parseInt(f.minOrderCore, 10) || 0,
      usage_limit: parseInt(f.usageLimit, 10) || 100,
      per_user_limit: Math.max(1, parseInt(f.perUserLimit, 10) || 1),
      min_qty: minQtyVal,
      first_shop_order_only: isFirstOrder ? 1 : 0,
      is_public: isHidden ? 0 : 1,
      starts_at: f.startsAt ? new Date(f.startsAt).toISOString() : null,
      expires_at: f.expiresAt ? new Date(f.expiresAt).toISOString() : null,
      scope_mode: f.scopeMode,
      target_shop_category: f.scopeMode === 'SHOP_CATEGORY' ? f.targetShopCategory.trim() || null : null,
      target_product_ids: f.scopeMode === 'SPECIFIC_PRODUCTS' ? f.targetProductIds : [],
    };
  };

  const handleCreateVoucher = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setCreating(true);
    try {
      const payload = buildPayloadFromForm(form);
      const res = await fetch('/api/seller/vouchers', {
        method: 'POST',
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setForm(DEFAULT_FORM_STATE);
        await fetchVouchers();
        onNotify(t('sellerVouchers.createSuccess'));
      } else {
        setErrorMsg(data?.error || t('sellerVouchers.actionFailed'));
      }
    } catch {
      setErrorMsg(t('sellerVouchers.actionFailed'));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenEdit = (v: any) => {
    let mode: CampaignMode = 'STANDARD';
    if (Number(v.is_public ?? 1) === 0) mode = 'HIDDEN_CODE';
    else if (Number(v.first_shop_order_only || 0) === 1) mode = 'FIRST_ORDER';
    else if (Number(v.min_qty || 1) >= 2) mode = 'COMBO_QTY';
    else if (v.starts_at && v.expires_at) mode = 'FLASH_DROP';

    let targetIds: string[] = [];
    try {
      if (v.target_product_ids_json) {
        const parsed = JSON.parse(v.target_product_ids_json);
        if (Array.isArray(parsed)) targetIds = parsed.map(String);
      }
    } catch {}

    setEditingVoucher(v);
    setErrorMsg('');
    setEditForm({
      code: String(v.code || ''),
      title: String(v.title || ''),
      description: String(v.description || ''),
      campaignMode: mode,
      discountType: String(v.discount_type || 'FIXED').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FIXED',
      discountValue: String(v.discount_value || 1),
      maxDiscountCore: v.max_discount_core ? String(v.max_discount_core) : '',
      minOrderCore: String(v.min_order_core || 0),
      usageLimit: String(v.usage_limit || 100),
      perUserLimit: String(v.per_user_limit || 1),
      minQty: String(v.min_qty || 1),
      startsAt: toDatetimeLocalValue(v.starts_at),
      expiresAt: toDatetimeLocalValue(v.expires_at),
      scopeMode: (v.scope_mode as ScopeMode) || 'ALL_SHOP',
      targetShopCategory: String(v.target_shop_category || ''),
      targetProductIds: targetIds,
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingVoucher) return;
    setSavingEdit(true);
    setErrorMsg('');
    try {
      const payload = buildPayloadFromForm(editForm);
      const res = await fetch(`/api/seller/vouchers/${editingVoucher.id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setEditingVoucher(null);
        await fetchVouchers();
        onNotify(t('sellerVouchers.editSuccess'));
      } else {
        setErrorMsg(data?.error || t('sellerVouchers.actionFailed'));
      }
    } catch {
      setErrorMsg(t('sellerVouchers.actionFailed'));
    } finally {
      setSavingEdit(false);
    }
  };

  const handleToggleVoucher = async (v: any) => {
    setErrorMsg('');
    try {
      const res = await fetch(`/api/seller/vouchers/${v.id}`, {
        method: 'PATCH',
        headers: getHeaders(),
        body: JSON.stringify({ is_active: v.is_active ? 0 : 1 }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        fetchVouchers();
      } else if (data?.error) {
        setErrorMsg(data.error);
      }
    } catch {}
  };

  const handleDeleteVoucher = async (v: any) => {
    if (!(await appConfirm(t('sellerVouchers.confirmDelete', { code: v.code }), { tone: 'danger' }))) return;
    try {
      const res = await fetch(`/api/seller/vouchers/${v.id}`, {
        method: 'DELETE',
        headers: getHeaders(),
      });
      if (res.ok) {
        setVouchers((prev) => prev.filter((item) => item.id !== v.id));
        onNotify(t('sellerVouchers.deleteSuccess'));
      }
    } catch {}
  };

  const saveCollections = async (nextList: string[]) => {
    setSavingCols(true);
    try {
      const res = await fetch('/api/seller', {
        method: 'PUT',
        headers: getHeaders(),
        body: JSON.stringify({ shop_categories: nextList }),
      });
      const data: any = await res.json().catch(() => ({}));
      if (res.ok && data?.success) {
        setCollections(nextList);
        if (data.seller) onSellerUpdated(data.seller);
        onNotify(t('sellerVouchers.collectionsSaved'));
      }
    } catch {}
    setSavingCols(false);
  };

  const handleAddCollection = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newCollection.trim();
    if (!clean || collections.includes(clean) || collections.length >= 15) return;
    const next = [...collections, clean];
    setNewCollection('');
    saveCollections(next);
  };

  const renderAdminBadge = (v: any) => {
    const st = String(v.admin_status || 'PENDING').toUpperCase();
    if (st === 'APPROVED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
          <ShieldCheck className="w-3 h-3" />
          <span>{t('sellerVouchers.adminStatusApproved')}</span>
        </span>
      );
    }
    if (st === 'REJECTED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/15 text-rose-600 dark:text-rose-400" title={v.admin_note || ''}>
          <span>{t('sellerVouchers.adminStatusRejected')}</span>
        </span>
      );
    }
    if (st === 'SUSPENDED') {
      return (
        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-red-500/15 text-red-600 dark:text-red-400" title={v.admin_note || ''}>
          <span>{t('sellerVouchers.adminStatusSuspended')}</span>
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400">
        <Clock className="w-3 h-3" />
        <span>{t('sellerVouchers.adminStatusPending')}</span>
      </span>
    );
  };

  const renderCampaignFields = (
    current: VoucherFormState,
    updater: React.Dispatch<React.SetStateAction<VoucherFormState>>,
    isEditMode = false
  ) => (
    <div className="space-y-3">
      {/* Row 1: Campaign mode + Code + Title */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs">
        <div className="sm:col-span-4">
          <label className="block font-semibold mb-1">{t('sellerVouchers.campaignModeLabel')}</label>
          <select
            value={current.campaignMode}
            onChange={(e) => updater((prev) => applyCampaignModeDefaults(prev, e.target.value as CampaignMode))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background font-semibold"
          >
            <option value="STANDARD">{t('sellerVouchers.modeStandard')}</option>
            <option value="FLASH_DROP">{t('sellerVouchers.modeFlashDrop')}</option>
            <option value="FIRST_ORDER">{t('sellerVouchers.modeFirstOrder')}</option>
            <option value="COMBO_QTY">{t('sellerVouchers.modeCombo')}</option>
            <option value="HIDDEN_CODE">{t('sellerVouchers.modeHidden')}</option>
          </select>
        </div>

        <div className="sm:col-span-3">
          <label className="block font-semibold mb-1">{t('sellerVouchers.codeLabel')} *</label>
          <input
            type="text"
            required
            disabled={isEditMode}
            maxLength={24}
            value={current.code}
            onChange={(e) =>
              updater((prev) => ({
                ...prev,
                code: e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''),
              }))
            }
            placeholder={current.campaignMode === 'HIDDEN_CODE' ? 'VIPSHOP2026' : 'SHOP20K'}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background font-mono font-bold uppercase disabled:opacity-60"
          />
        </div>

        <div className="sm:col-span-5">
          <label className="block font-semibold mb-1">{t('sellerVouchers.programTitleLabel')} *</label>
          <input
            type="text"
            required
            maxLength={80}
            value={current.title}
            onChange={(e) => updater((prev) => ({ ...prev, title: e.target.value }))}
            placeholder={t('sellerVouchers.programTitlePlaceholder')}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
          />
        </div>
      </div>

      {current.campaignMode === 'HIDDEN_CODE' && (
        <div className="px-3 py-2 rounded-lg bg-violet-500/10 border border-violet-500/25 text-violet-700 dark:text-violet-300 text-[11px] flex items-center gap-2">
          <EyeOff className="w-3.5 h-3.5 shrink-0" />
          <span>{t('sellerVouchers.hiddenCodeHint')}</span>
        </div>
      )}

      {/* Row 2: Discount, Max cap, Min order, Quota, Per-user */}
      <div className="grid grid-cols-2 sm:grid-cols-6 gap-2.5 text-xs items-end">
        <div className="col-span-2 sm:col-span-2">
          <label className="block font-semibold mb-1">{t('sellerVouchers.discountLabel')} *</label>
          <div className="flex items-center gap-1">
            <input
              type="number"
              required
              min={1}
              max={current.discountType === 'PERCENT' ? policy.max_percent_discount : 10000000}
              value={current.discountValue}
              onChange={(e) => updater((prev) => ({ ...prev, discountValue: e.target.value }))}
              className="w-full px-2 py-2 rounded-lg border border-border bg-background font-bold"
            />
            <select
              value={current.discountType}
              onChange={(e) =>
                updater((prev) => ({ ...prev, discountType: e.target.value as 'FIXED' | 'PERCENT' }))
              }
              className="px-2 py-2 rounded-lg border border-border bg-background font-bold shrink-0"
            >
              <option value="FIXED">Core</option>
              <option value="PERCENT">%</option>
            </select>
          </div>
        </div>

        <div>
          <label className="block font-semibold mb-1">{t('sellerVouchers.maxDiscountLabel')}</label>
          <input
            type="number"
            min={0}
            disabled={current.discountType !== 'PERCENT'}
            value={current.maxDiscountCore}
            onChange={(e) => updater((prev) => ({ ...prev, maxDiscountCore: e.target.value }))}
            placeholder={current.discountType === 'PERCENT' ? '50000' : '-'}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background disabled:opacity-45"
          />
        </div>

        <div>
          <label className="block font-semibold mb-1">{t('sellerVouchers.minOrderLabel')}</label>
          <input
            type="number"
            min={0}
            value={current.minOrderCore}
            onChange={(e) => updater((prev) => ({ ...prev, minOrderCore: e.target.value }))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
          />
        </div>

        <div>
          <label className="block font-semibold mb-1">{t('sellerVouchers.limitLabel')}</label>
          <input
            type="number"
            min={1}
            value={current.usageLimit}
            onChange={(e) => updater((prev) => ({ ...prev, usageLimit: e.target.value }))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
          />
        </div>

        <div>
          <label className="block font-semibold mb-1">{t('sellerVouchers.perUserLimitLabel')}</label>
          <input
            type="number"
            min={1}
            max={20}
            value={current.perUserLimit}
            onChange={(e) => updater((prev) => ({ ...prev, perUserLimit: e.target.value }))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
          />
        </div>
      </div>

      {/* Row 3: Min Qty / Schedule / Scope */}
      <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 text-xs items-end">
        <div className="sm:col-span-2">
          <label className="block font-semibold mb-1">{t('sellerVouchers.minQtyLabel')}</label>
          <input
            type="number"
            min={current.campaignMode === 'COMBO_QTY' ? 2 : 1}
            max={20}
            value={current.minQty}
            onChange={(e) => updater((prev) => ({ ...prev, minQty: e.target.value }))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
          />
        </div>

        <div className="sm:col-span-3">
          <label className="block font-semibold mb-1">{t('sellerVouchers.startsAtLabel')}</label>
          <input
            type="datetime-local"
            value={current.startsAt}
            onChange={(e) => updater((prev) => ({ ...prev, startsAt: e.target.value }))}
            className="w-full px-2 py-2 rounded-lg border border-border bg-background"
          />
        </div>

        <div className="sm:col-span-3">
          <label className="block font-semibold mb-1">{t('sellerVouchers.expiresAtLabel')}</label>
          <input
            type="datetime-local"
            value={current.expiresAt}
            onChange={(e) => updater((prev) => ({ ...prev, expiresAt: e.target.value }))}
            className="w-full px-2 py-2 rounded-lg border border-border bg-background"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="block font-semibold mb-1">{t('sellerVouchers.scopeModeLabel')}</label>
          <select
            value={current.scopeMode}
            onChange={(e) => updater((prev) => ({ ...prev, scopeMode: e.target.value as ScopeMode }))}
            className="w-full px-2.5 py-2 rounded-lg border border-border bg-background font-semibold"
          >
            <option value="ALL_SHOP">{t('sellerVouchers.scopeAllShop')}</option>
            <option value="SHOP_CATEGORY">{t('sellerVouchers.scopeCategory')}</option>
            <option value="SPECIFIC_PRODUCTS">{t('sellerVouchers.scopeSpecificProducts')}</option>
          </select>
        </div>
      </div>

      {current.scopeMode === 'SHOP_CATEGORY' && (
        <div className="text-xs">
          {collections.length > 0 ? (
            <select
              value={current.targetShopCategory}
              onChange={(e) => updater((prev) => ({ ...prev, targetShopCategory: e.target.value }))}
              className="w-full sm:w-80 px-2.5 py-2 rounded-lg border border-border bg-background"
            >
              <option value="">{t('sellerVouchers.selectCategoryPlaceholder')}</option>
              {collections.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          ) : (
            <input
              type="text"
              value={current.targetShopCategory}
              onChange={(e) => updater((prev) => ({ ...prev, targetShopCategory: e.target.value }))}
              placeholder={t('sellerVouchers.collectionPlaceholder')}
              className="w-full sm:w-80 px-2.5 py-2 rounded-lg border border-border bg-background"
            />
          )}
        </div>
      )}

      {current.scopeMode === 'SPECIFIC_PRODUCTS' && shopProducts.length > 0 && (
        <div className="p-2.5 rounded-lg border border-border bg-background space-y-1.5 text-xs">
          <div className="flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
            <span>{t('sellerVouchers.selectProductsHint')}</span>
            <span className="text-primary">
              {t('sellerVouchers.selectedProductsCount', { count: current.targetProductIds.length })}
            </span>
          </div>
          <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
            {shopProducts.map((p) => {
              const picked = current.targetProductIds.includes(p.id);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() =>
                    updater((prev) => ({
                      ...prev,
                      targetProductIds: picked
                        ? prev.targetProductIds.filter((id) => id !== p.id)
                        : [...prev.targetProductIds, p.id],
                    }))
                  }
                  className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors cursor-pointer ${
                    picked
                      ? 'bg-primary text-primary-foreground border-primary'
                      : 'bg-muted/50 text-foreground border-border hover:bg-muted'
                  }`}
                >
                  {p.name} ({formatAmount(p.price_core)})
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="text-xs">
        <label className="block font-semibold mb-1">{t('sellerVouchers.descriptionLabel')}</label>
        <input
          type="text"
          maxLength={160}
          value={current.description}
          onChange={(e) => updater((prev) => ({ ...prev, description: e.target.value }))}
          placeholder={t('sellerVouchers.descriptionPlaceholder')}
          className="w-full px-2.5 py-2 rounded-lg border border-border bg-background"
        />
      </div>
    </div>
  );

  return (
    <div className="space-y-6">
      {/* 1. SHOP CUSTOM COLLECTIONS MANAGER */}
      <div className="p-5 rounded-2xl bg-card border border-border shadow-xs space-y-3.5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-500 flex items-center justify-center shrink-0">
            <FolderKanban className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-extrabold text-foreground">{t('sellerVouchers.collectionsTitle')}</h2>
            <p className="text-xs text-muted-foreground">{t('sellerVouchers.collectionsSubtitle')}</p>
          </div>
        </div>

        <form onSubmit={handleAddCollection} className="flex items-center gap-2 max-w-lg">
          <input
            type="text"
            maxLength={60}
            value={newCollection}
            onChange={(e) => setNewCollection(e.target.value)}
            placeholder={t('sellerVouchers.collectionPlaceholder')}
            className="flex-1 px-3 py-2 rounded-xl border border-border bg-background text-xs focus:outline-none focus:border-primary"
          />
          <button
            type="submit"
            disabled={!newCollection.trim() || savingCols || collections.length >= 15}
            className="px-3.5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-bold flex items-center gap-1 disabled:opacity-50 cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('sellerVouchers.addCollectionBtn')}</span>
          </button>
        </form>

        {collections.length === 0 ? (
          <p className="text-xs text-muted-foreground">{t('sellerVouchers.noCollectionsYet')}</p>
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            {collections.map((col) => (
              <span
                key={col}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-muted border border-border text-xs font-semibold text-foreground"
              >
                <span>{col}</span>
                <button
                  type="button"
                  onClick={() => saveCollections(collections.filter((c) => c !== col))}
                  className="text-muted-foreground hover:text-destructive cursor-pointer"
                  aria-label={t('sellerVouchers.removeBtn')}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* 2. SHOP VOUCHERS STUDIO & SINGLE-SCREEN TABLE */}
      <div className="p-5 rounded-2xl bg-card border border-border shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-orange-500/10 text-orange-500 flex items-center justify-center shrink-0">
              <Ticket className="w-4 h-4" />
            </div>
            <div>
              <h2 id="seller-vouchers-heading" className="text-sm font-extrabold text-foreground">
                {t('sellerVouchers.vouchersTitle')}
              </h2>
              <p className="text-xs text-muted-foreground">{t('sellerVouchers.vouchersSubtitle')}</p>
            </div>
          </div>

          <span className="text-[11px] font-semibold px-2.5 py-1 rounded-full bg-muted text-muted-foreground self-start sm:self-center">
            {t('sellerVouchers.policyLimitNote', {
              maxActive: policy.max_active_per_shop,
              maxPct: policy.max_percent_discount,
            })}
          </span>
        </div>

        <div className="px-3.5 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-2">
          <Clock className="w-4 h-4 shrink-0" />
          <span>{t('sellerVouchers.pendingModerationNotice')}</span>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive text-xs font-semibold flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleCreateVoucher} className="p-4 rounded-xl bg-muted/30 border border-border space-y-3">
          {renderCampaignFields(form, setForm, false)}
          <div className="flex justify-end">
            <button
              type="submit"
              disabled={creating}
              className="py-2 px-4 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{t('sellerVouchers.createBtn')}</span>
            </button>
          </div>
        </form>

        {/* Rule 9 Single-Screen Table */}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="seller-vouchers-heading"
          className="rounded-xl border border-border overflow-hidden max-h-[460px] overflow-y-auto"
        >
          <table className="table-fixed w-full text-xs text-left">
            <thead className="sticky top-0 z-10 bg-muted text-muted-foreground border-b border-border">
              <tr>
                <th className="p-3 w-[26%]">{t('sellerVouchers.colVoucher')}</th>
                <th className="p-3 w-[22%]">{t('sellerVouchers.colDiscount')}</th>
                <th className="p-3 w-[12%] text-center">{t('sellerVouchers.colUsed')}</th>
                <th className="p-3 w-[18%] text-center">{t('sellerVouchers.colStatus')}</th>
                <th className="p-3 w-[22%] text-center">{t('sellerVouchers.colActions')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-6 text-center text-muted-foreground">
                    {t('sellerVouchers.loading')}
                  </td>
                </tr>
              ) : vouchers.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-muted-foreground">
                    {t('sellerVouchers.emptyList')}
                  </td>
                </tr>
              ) : (
                vouchers.map((v) => {
                  const modStatus = String(v.admin_status || 'PENDING').toUpperCase();
                  const isApproved = modStatus === 'APPROVED';
                  let scopeTagIds: string[] = [];
                  try {
                    if (v.target_product_ids_json) scopeTagIds = JSON.parse(v.target_product_ids_json);
                  } catch {}

                  return (
                    <tr key={v.id} className="hover:bg-muted/25">
                      <td className="p-3 align-top">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <code className="px-2 py-0.5 rounded bg-primary/10 text-primary font-mono font-extrabold text-[11px]">
                            {v.code}
                          </code>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(v.code).catch(() => {});
                              setCopiedId(v.id);
                              setTimeout(() => setCopiedId(''), 1500);
                            }}
                            className="p-1 rounded hover:bg-muted text-muted-foreground cursor-pointer"
                            title={t('sellerVouchers.copyCode')}
                          >
                            {copiedId === v.id ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                          </button>
                          {Number(v.is_featured_on_mall || 0) === 1 && (
                            <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-orange-500/15 text-orange-600 dark:text-orange-400 text-[10px] font-bold">
                              <Sparkles className="w-2.5 h-2.5" />
                              <span>{t('sellerVouchers.featuredBadge')}</span>
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-semibold text-foreground truncate mt-0.5" title={v.title}>
                          {v.title}
                        </div>
                        <div className="flex flex-wrap gap-1 mt-1">
                          {Number(v.is_public ?? 1) === 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-violet-500/10 text-violet-600 dark:text-violet-400 text-[9px] font-bold">
                              {t('sellerVouchers.hiddenPill')}
                            </span>
                          )}
                          {Number(v.first_shop_order_only || 0) === 1 && (
                            <span className="px-1.5 py-0.5 rounded bg-sky-500/10 text-sky-600 dark:text-sky-400 text-[9px] font-bold">
                              {t('sellerVouchers.firstOrderPill')}
                            </span>
                          )}
                          {Number(v.min_qty || 1) >= 2 && (
                            <span className="px-1.5 py-0.5 rounded bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 text-[9px] font-bold">
                              {t('sellerVouchers.comboQtyPill', { qty: v.min_qty })}
                            </span>
                          )}
                          {v.starts_at && v.expires_at && (
                            <span className="px-1.5 py-0.5 rounded bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[9px] font-bold">
                              {t('sellerVouchers.flashDropPill')}
                            </span>
                          )}
                          {v.scope_mode === 'SHOP_CATEGORY' && v.target_shop_category && (
                            <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[9px] font-semibold">
                              {t('sellerVouchers.categoryScopePill', { cat: v.target_shop_category })}
                            </span>
                          )}
                          {v.scope_mode === 'SPECIFIC_PRODUCTS' && scopeTagIds.length > 0 && (
                            <span className="px-1.5 py-0.5 rounded bg-muted text-muted-foreground text-[9px] font-semibold">
                              {t('sellerVouchers.productsScopePill', { count: scopeTagIds.length })}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="p-3 align-top font-bold text-foreground">
                        <div>
                          {v.discount_type === 'PERCENT'
                            ? `-${v.discount_value}%`
                            : `-${formatAmount(v.discount_value)}`}
                        </div>
                        {v.discount_type === 'PERCENT' && Number(v.max_discount_core || 0) > 0 && (
                          <div className="text-[10px] text-amber-600 dark:text-amber-400 font-semibold">
                            {t('sellerVouchers.maxDiscountLabel')}: {formatAmount(v.max_discount_core)}
                          </div>
                        )}
                        <div className="text-[10px] text-muted-foreground font-normal mt-0.5">
                          {t('sellerVouchers.minOrderShort')}: {formatAmount(v.min_order_core || 0)}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-normal">
                          {t('sellerVouchers.perUserLimitLabel')}: {v.per_user_limit || 1}
                        </div>
                      </td>

                      <td className="p-3 align-top text-center font-mono font-bold">
                        {v.used_count} / {v.usage_limit}
                      </td>

                      <td className="p-3 align-top text-center space-y-1">
                        <div>{renderAdminBadge(v)}</div>
                        <div>
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              v.is_active && isApproved
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-muted text-muted-foreground'
                            }`}
                          >
                            {v.is_active ? t('sellerVouchers.statusActive') : t('sellerVouchers.statusPaused')}
                          </span>
                        </div>
                        {v.admin_note && (
                          <div className="text-[10px] text-rose-500 truncate max-w-[140px] mx-auto" title={v.admin_note}>
                            {v.admin_note}
                          </div>
                        )}
                      </td>

                      <td className="p-3 align-top text-center">
                        <div className="flex items-center justify-center gap-1 flex-wrap">
                          <button
                            type="button"
                            disabled={!isApproved}
                            onClick={() => handleToggleVoucher(v)}
                            className="px-2 py-1 rounded-lg border border-border hover:bg-muted text-[11px] font-semibold flex items-center gap-1 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Power className="w-3 h-3" />
                            <span>{v.is_active ? t('sellerVouchers.pauseBtn') : t('sellerVouchers.enableBtn')}</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleOpenEdit(v)}
                            title={t('sellerVouchers.editBtn')}
                            className="p-1.5 rounded-lg border border-border text-foreground hover:bg-muted cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteVoucher(v)}
                            aria-label={t('sellerVouchers.deleteBtn')}
                            className="p-1.5 rounded-lg border border-destructive/30 text-destructive hover:bg-destructive/10 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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

      {/* EDIT MODAL */}
      {editingVoucher && (
        <div
          className="fixed inset-0 z-[150] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
          onClick={() => setEditingVoucher(null)}
        >
          <div
            className="w-full max-w-2xl bg-card border border-border rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-5 py-3.5 border-b border-border flex items-center justify-between">
              <h3 className="font-bold text-sm text-foreground">
                {t('sellerVouchers.editModalTitle', { code: editingVoucher.code })}
              </h3>
              <button
                type="button"
                onClick={() => setEditingVoucher(null)}
                className="p-1 rounded-lg hover:bg-muted text-muted-foreground cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="p-5 overflow-y-auto space-y-4">
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-xs flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{t('sellerVouchers.reModerationWarning')}</span>
              </div>

              {renderCampaignFields(editForm, setEditForm, true)}

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-border">
                <button
                  type="button"
                  onClick={() => setEditingVoucher(null)}
                  className="px-4 py-2 rounded-xl border border-border text-xs font-semibold hover:bg-muted cursor-pointer"
                >
                  {t('adminVouchers.cancelBtn')}
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-4 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold shadow-xs hover:opacity-95 disabled:opacity-50 cursor-pointer"
                >
                  {savingEdit ? t('adminVouchers.savingBtn') : t('sellerVouchers.saveChangesBtn')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
