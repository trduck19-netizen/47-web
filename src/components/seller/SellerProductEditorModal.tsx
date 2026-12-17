import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Sparkles,
  Truck,
  Zap,
  Wrench,
  Layers,
  ListChecks,
  Tag,
  AlertCircle,
  Star,
  ExternalLink,
  ShieldCheck,
  KeyRound,
  BookOpen,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  SELLER_INDUSTRY_OPTIONS,
  getLocalizedSellerIndustryLabel,
  getSellerIndustryById,
  parseSafeJsonArray,
  type ProductSpecItem,
  type ProductVariantItem,
} from '../../config/sellerIndustries';
import {
  DIGITAL_CATEGORIES_LIST,
  DIGITAL_CATEGORY_BY_SLUG,
  resolveCanonicalDigitalCategory,
  type DigitalCategorySlug,
} from '../../config/digitalCategories';
import { useBrand } from '../../context/BrandContext';
import { SellerProductGalleryUploader } from './SellerProductGalleryUploader';
import { SellerR2ReleasesPanel } from './SellerR2ReleasesPanel';
import { getExternalPlatformMeta, previewExternalUrlClient } from '../../utils/externalLinkClassifier';

interface SellerProductEditorModalProps {
  isOpen: boolean;
  editingProduct: any | null;
  sellerData: any;
  maxImages?: number;
  maxOrderPriceCore?: number | null;
  shopCategories: string[];
  getHeaders: () => Record<string, string>;
  onClose: () => void;
  onSaved: (message: string, savedStatus?: string) => void;
}

type FulfillmentModeUi = 'SHIPPING' | 'AUTO_VAULT' | 'MANUAL_SERVICE' | 'WEBHOOK' | 'R2_FILE' | 'EXTERNAL_LINK';

export function resolveDefaultFulfillmentModeForIndustry(defaultProductType?: string): FulfillmentModeUi {
  return defaultProductType === 'physical' ? 'SHIPPING' : 'AUTO_VAULT';
}

const WARRANTY_PRESET_HOURS = [12, 24, 48, 72, 168, 720] as const;
const MAX_INITIAL_CODES_UI = 500;

export const SellerProductEditorModal: React.FC<SellerProductEditorModalProps> = ({
  isOpen,
  editingProduct,
  sellerData,
  maxImages,
  maxOrderPriceCore,
  shopCategories,
  getHeaders,
  onClose,
  onSaved,
}) => {
  const { t, language } = useLanguage();
  const { brand } = useBrand();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const isEditMode = Boolean(editingProduct?.id);

  const [name, setName] = useState<string>('');
  const [industryId, setIndustryId] = useState<string>(DIGITAL_CATEGORIES_LIST[0].slug);
  const [categoryName, setCategoryName] = useState<string>('');
  const [shopCategory, setShopCategory] = useState<string>('');
  const [sku, setSku] = useState<string>('');
  const [images, setImages] = useState<string[]>([]);
  const [priceCore, setPriceCore] = useState<string>('');
  const [originalPriceCore, setOriginalPriceCore] = useState<string>('');
  const [stockQuantity, setStockQuantity] = useState<string>('20');
  const [description, setDescription] = useState<string>('');
  const [usageGuideText, setUsageGuideText] = useState<string>('');
  const [isFeatured, setIsFeatured] = useState<boolean>(false);
  const [saveAsPaused, setSaveAsPaused] = useState<boolean>(false);
  const [initialCodesText, setInitialCodesText] = useState<string>('');

  const [fulfillmentMode, setFulfillmentMode] = useState<FulfillmentModeUi>(
    resolveDefaultFulfillmentModeForIndustry(DIGITAL_CATEGORIES_LIST[0].defaultProductType)
  );
  const [weightGrams, setWeightGrams] = useState<string>('500');
  const [lengthCm, setLengthCm] = useState<string>('20');
  const [widthCm, setWidthCm] = useState<string>('15');
  const [heightCm, setHeightCm] = useState<string>('10');
  const [warehouseAddress, setWarehouseAddress] = useState<string>('');
  const [warrantyEnabled, setWarrantyEnabled] = useState<boolean>(true);
  const [warrantyHours, setWarrantyHours] = useState<number>(24);
  const [warrantyPolicyText, setWarrantyPolicyText] = useState<string>('');
  const [licenseType, setLicenseType] = useState<string>('PERSONAL');
  const [refundPolicyCode, setRefundPolicyCode] = useState<string>('REPLACE_ON_DEFECT');
  const [artifactFormat, setArtifactFormat] = useState<string>('');
  const [trialMode, setTrialMode] = useState<string>('NONE');
  const [trialMaxCalls, setTrialMaxCalls] = useState<string>('3');
  const [trialDailyShopQuota, setTrialDailyShopQuota] = useState<string>('20');
  const [previewFile, setPreviewFile] = useState<File | null>(null);
  const [uploadingPreview, setUploadingPreview] = useState<boolean>(false);
  const [previewUploadMsg, setPreviewUploadMsg] = useState<string>('');
  const [lowStockThreshold, setLowStockThreshold] = useState<number>(2);
  const [webhookUrl, setWebhookUrl] = useState<string>('');
  const [externalUrl, setExternalUrl] = useState<string>('');
  const [buyerNotePrompt, setBuyerNotePrompt] = useState<string>('');
  const [billingMode, setBillingMode] = useState<'ONE_TIME' | 'PREPAID_CYCLE' | 'POSTPAID_DAILY'>('ONE_TIME');
  const [billingIntervalHours, setBillingIntervalHours] = useState<string>('24');
  const [billingUnitPriceCore, setBillingUnitPriceCore] = useState<string>('');
  const [billingGraceMinutes, setBillingGraceMinutes] = useState<string>('60');
  const [billingDepositCore, setBillingDepositCore] = useState<string>('0');

  const [variants, setVariants] = useState<ProductVariantItem[]>([]);
  const [specs, setSpecs] = useState<ProductSpecItem[]>([]);
  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string>('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (isOpen) {
      if (!dialog.open) {
        dialog.showModal();
      }
    } else if (dialog.open) {
      dialog.close();
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');

    if (editingProduct) {
      const p = editingProduct;
      const isEditingPhysical =
        String(p.product_type || '').toLowerCase() === 'physical' ||
        String(p.fulfillment_mode || '').toUpperCase() === 'SHIPPING';
      setName(p.name || '');
      if (isEditingPhysical) {
        const indOpt = getSellerIndustryById(p.industry_id || 'other');
        setIndustryId(indOpt.id);
        setCategoryName(
          p.category_name || p.game_name || getLocalizedSellerIndustryLabel(indOpt.id, language, t)
        );
      } else {
        const canonicalSlug: DigitalCategorySlug =
          resolveCanonicalDigitalCategory(p.industry_id || p.category, { fallbackToOther: true }) ||
          DIGITAL_CATEGORIES_LIST[0].slug;
        const meta = DIGITAL_CATEGORY_BY_SLUG[canonicalSlug];
        const localizedDigitalLabel = meta ? t(meta.i18nKey) : canonicalSlug;
        setIndustryId(canonicalSlug);
        setCategoryName(
          p.category_name ||
            p.game_name ||
            (localizedDigitalLabel && localizedDigitalLabel !== meta?.i18nKey
              ? localizedDigitalLabel
              : meta?.defaultLabelEn || canonicalSlug)
        );
      }
      setShopCategory(p.shop_category || '');
      setSku(p.sku || '');

      const parsedImgs = Array.isArray(p.images)
        ? p.images
        : parseSafeJsonArray<string>(p.images_json);
      setImages(parsedImgs.length > 0 ? parsedImgs : p.cover_url ? [p.cover_url] : []);

      setPriceCore(String(p.price_core || ''));
      setOriginalPriceCore(p.original_price_core ? String(p.original_price_core) : '');
      setStockQuantity(String(p.stock_quantity ?? 10));
      setDescription(p.description || '');
      setUsageGuideText(p.usage_guide_text || '');
      setIsFeatured(Number(p.is_featured || 0) === 1);
      setSaveAsPaused(Number(p.is_paused || 0) === 1);
      setInitialCodesText('');

      const rawFMode = String(p.fulfillment_mode || '').toUpperCase();
      const rawDMode = String(p.delivery_mode || '').toUpperCase();
      const rawDType = String(p.delivery_type || '').toUpperCase();
      const resolvedMode: FulfillmentModeUi =
        rawFMode === 'EXTERNAL_LINK' || rawDMode === 'EXTERNAL_LINK' || rawDType === 'EXTERNAL'
          ? 'EXTERNAL_LINK'
          : String(p.product_type).toLowerCase() === 'physical'
            ? 'SHIPPING'
            : rawFMode === 'MANUAL_SERVICE' || rawDType === 'MANUAL'
              ? 'MANUAL_SERVICE'
              : rawFMode === 'R2_FILE' || rawDMode === 'R2_FILE'
                ? 'R2_FILE'
                : rawFMode === 'WEBHOOK' || rawDMode === 'WEBHOOK'
                  ? 'WEBHOOK'
                  : 'AUTO_VAULT';
      setFulfillmentMode(resolvedMode);

      setWeightGrams(String(p.weight_grams || 500));
      setLengthCm(String(p.length_cm || 20));
      setWidthCm(String(p.width_cm || 15));
      setHeightCm(String(p.height_cm || 10));
      setWarehouseAddress(
        p.warehouse_address || t('sellerProductEditor.defaultWarehouse')
      );
      const rawWarrantyH =
        p.warranty_hours !== undefined && p.warranty_hours !== null ? Number(p.warranty_hours) : 24;
      const rawWarrantyTypeUpper = String(p.warranty_type || '').trim().toUpperCase();
      const hasWarrantyInitial =
        Number.isFinite(rawWarrantyH) &&
        rawWarrantyH > 0 &&
        rawWarrantyTypeUpper !== 'NONE' &&
        rawWarrantyTypeUpper !== '0H';
      setWarrantyEnabled(hasWarrantyInitial);
      setWarrantyHours(hasWarrantyInitial ? Math.min(8760, Math.floor(rawWarrantyH)) : 24);
      setWarrantyPolicyText(hasWarrantyInitial ? String(p.warranty_policy_text || '') : '');
      setLicenseType(String(p.license_type || 'PERSONAL'));
      setRefundPolicyCode(String(p.refund_policy_code || 'REPLACE_ON_DEFECT'));
      setArtifactFormat(String(p.artifact_format || ''));
      setTrialMode(String(p.trial_mode || 'NONE'));
      setTrialMaxCalls(String(p.trial_max_calls ?? 3));
      setTrialDailyShopQuota(String(p.trial_daily_shop_quota ?? 20));
      setPreviewFile(null);
      setPreviewUploadMsg(p.preview_file_name ? String(p.preview_file_name) : '');
      setLowStockThreshold(Number(p.low_stock_threshold || 2));
      setWebhookUrl(p.webhook_url || '');
      setExternalUrl(p.external_url || '');
      setBuyerNotePrompt(p.buyer_note_prompt || '');
      setBillingMode(
        p.billing_mode === 'PREPAID_CYCLE' || p.billing_mode === 'POSTPAID_DAILY' ? p.billing_mode : 'ONE_TIME'
      );
      setBillingIntervalHours(String(p.billing_interval_hours || 24));
      setBillingUnitPriceCore(p.billing_unit_price_core ? String(p.billing_unit_price_core) : '');
      setBillingGraceMinutes(String(p.billing_grace_minutes || 60));
      setBillingDepositCore(String(p.billing_deposit_core || 0));

      const parsedVars = Array.isArray(p.variants)
        ? p.variants
        : parseSafeJsonArray<ProductVariantItem>(p.variants_json);
      setVariants(parsedVars);

      const parsedSpecs = Array.isArray(p.specs)
        ? p.specs
        : parseSafeJsonArray<ProductSpecItem>(p.specs_json);
      setSpecs(parsedSpecs);
    } else {
      const defDigital = DIGITAL_CATEGORIES_LIST[0];
      const defLabel = t(defDigital.i18nKey);
      setName('');
      setIndustryId(defDigital.slug);
      setCategoryName(defLabel && defLabel !== defDigital.i18nKey ? defLabel : defDigital.defaultLabelEn);
      setShopCategory('');
      setSku('');
      setImages([]);
      setPriceCore('');
      setOriginalPriceCore('');
      setStockQuantity('20');
      setDescription('');
      setUsageGuideText('');
      setIsFeatured(false);
      setSaveAsPaused(false);
      setInitialCodesText('');
      setFulfillmentMode(resolveDefaultFulfillmentModeForIndustry(defDigital.defaultProductType));
      setWeightGrams('500');
      setLengthCm('20');
      setWidthCm('15');
      setHeightCm('10');
      setWarehouseAddress(t('sellerProductEditor.defaultWarehouse'));
      setWarrantyEnabled(true);
      setWarrantyHours(24);
      setWarrantyPolicyText('');
      setLowStockThreshold(2);
      setWebhookUrl('');
      setExternalUrl('');
      setBuyerNotePrompt('');
      setBillingMode('ONE_TIME');
      setBillingIntervalHours('24');
      setBillingUnitPriceCore('');
      setBillingGraceMinutes('60');
      setBillingDepositCore('0');
      setVariants([]);
      setSpecs([]);
    }
  }, [isOpen, editingProduct, language, t]);

  const getDigitalCategoryLabel = (slug: DigitalCategorySlug): string => {
    const meta = DIGITAL_CATEGORY_BY_SLUG[slug];
    if (!meta) return slug;
    const translated = t(meta.i18nKey);
    return translated && translated !== meta.i18nKey ? translated : meta.defaultLabelEn;
  };

  const physicalIndustryOptions = SELLER_INDUSTRY_OPTIONS.filter((opt) => opt.defaultProductType === 'physical');
  const isPhysicalProductMode =
    fulfillmentMode === 'SHIPPING' ||
    (isEditMode && String(editingProduct?.product_type || '').toLowerCase() === 'physical');
  const canonicalSelectedDigital = resolveCanonicalDigitalCategory(industryId);
  const activeIndustry = getSellerIndustryById(
    canonicalSelectedDigital
      ? SELLER_INDUSTRY_OPTIONS.some((o) => o.id === canonicalSelectedDigital)
        ? canonicalSelectedDigital
        : DIGITAL_CATEGORY_BY_SLUG[canonicalSelectedDigital].legacySellerIndustryId
      : industryId
  );

  const resolvedMaxImages =
    typeof maxImages === 'number' && Number.isFinite(maxImages)
      ? Math.max(1, Math.min(10, Math.round(maxImages)))
      : typeof sellerData?.effective_quotas?.max_images_per_product === 'number'
        ? Math.max(1, Math.min(10, Math.round(sellerData.effective_quotas.max_images_per_product)))
        : 10;

  const resolvedMaxOrderPrice =
    typeof maxOrderPriceCore === 'number' && Number.isFinite(maxOrderPriceCore)
      ? maxOrderPriceCore > 0
        ? maxOrderPriceCore
        : 100000000
      : sellerData?.status === 'TRIAL' || sellerData?.status === 'DORMANT'
        ? Number(sellerData?.trial_order_max ?? 0) > 0
          ? Number(sellerData.trial_order_max)
          : 100000000
        : 100000000;

  const handleSelectIndustry = (nextId: string) => {
    const canonicalDigital = resolveCanonicalDigitalCategory(nextId);
    if (canonicalDigital && DIGITAL_CATEGORY_BY_SLUG[canonicalDigital]) {
      setIndustryId(canonicalDigital);
      setCategoryName(getDigitalCategoryLabel(canonicalDigital));
      if (!isEditMode) {
        setFulfillmentMode(resolveDefaultFulfillmentModeForIndustry('digital'));
      }
      return;
    }
    const opt = getSellerIndustryById(nextId);
    setIndustryId(opt.id);
    setCategoryName(getLocalizedSellerIndustryLabel(opt.id, language, t));
    if (!isEditMode) {
      setFulfillmentMode(resolveDefaultFulfillmentModeForIndustry(opt.defaultProductType));
    }
  };

  const handleApplySuggestedSpecs = () => {
    const templates = activeIndustry.suggestedSpecsEn.map((tpl, idx) => {
      const key = `sellerPanelsExt.spec_${activeIndustry.id}_${idx}`;
      const localized = t(key);
      return localized && localized !== key ? localized : tpl.label;
    });
    const existingLabels = new Set(specs.map((s) => s.label.toLowerCase()));
    const additions: ProductSpecItem[] = templates
      .filter((label) => !existingLabels.has(label.toLowerCase()))
      .map((label) => ({ label, value: '' }));
    setSpecs([...specs, ...additions].slice(0, 15));
  };

  const handleAddVariant = () => {
    if (variants.length >= 20) return;
    setVariants([
      ...variants,
      {
        id: `var_${Date.now().toString(36)}_${variants.length + 1}`,
        name: '',
        price_core: parseInt(priceCore, 10) || 50,
        stock_quantity: 10,
        sku: '',
      },
    ]);
  };

  const handleUpdateVariant = (idx: number, patch: Partial<ProductVariantItem>) => {
    setVariants(variants.map((v, i) => (i === idx ? { ...v, ...patch } : v)));
  };

  const handleAddSpec = () => {
    if (specs.length >= 15) return;
    setSpecs([...specs, { label: '', value: '' }]);
  };

  const parsedInitialCodes = useMemo(() => {
    const rawLines = initialCodesText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    const seen = new Set<string>();
    const uniqueCodes: string[] = [];
    for (const code of rawLines) {
      if (seen.has(code)) continue;
      seen.add(code);
      uniqueCodes.push(code);
    }
    return {
      totalNonEmpty: rawLines.length,
      uniqueCodes,
      duplicateCount: rawLines.length - uniqueCodes.length,
      overLimit: uniqueCodes.length > MAX_INITIAL_CODES_UI,
    };
  }, [initialCodesText]);

  const existingVaultStockCount = useMemo(() => {
    if (!isEditMode || !editingProduct) return 0;
    const rawStock = editingProduct.in_stock_count ?? editingProduct.stock_quantity ?? 0;
    return Math.max(0, Number(rawStock) || 0);
  }, [isEditMode, editingProduct]);

  const isSwitchingIntoAutoVault =
    isEditMode &&
    String(editingProduct?.fulfillment_mode || '').toUpperCase() !== 'AUTO_VAULT' &&
    fulfillmentMode === 'AUTO_VAULT';
  const isUnpausingAutoVault =
    isEditMode &&
    Boolean(editingProduct?.is_paused) &&
    !saveAsPaused &&
    fulfillmentMode === 'AUTO_VAULT';
  const requiresInitialCodesForAutoVault =
    !isEditMode || isSwitchingIntoAutoVault || isUnpausingAutoVault;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (images.length === 0) {
      setErrorMsg(t('sellerProductEditor.requireAtLeastOneImage'));
      return;
    }

    const parsedPrice = parseInt(priceCore, 10);
    if (!parsedPrice || parsedPrice <= 0) {
      setErrorMsg(t('sellerProductEditor.invalidPrice'));
      return;
    }

    if (fulfillmentMode === 'AUTO_VAULT') {
      if (parsedInitialCodes.overLimit) {
        setErrorMsg(
          t('sellerProductEditor.initialCodesLimitExceeded', { max: MAX_INITIAL_CODES_UI })
        );
        return;
      }
      if (
        requiresInitialCodesForAutoVault &&
        !saveAsPaused &&
        existingVaultStockCount === 0 &&
        parsedInitialCodes.uniqueCodes.length === 0
      ) {
        setErrorMsg(t('sellerProductEditor.autoVaultCodesRequired'));
        return;
      }
    }

    if (warrantyEnabled) {
      const parsedWH = Math.floor(Number(warrantyHours));
      if (!Number.isFinite(parsedWH) || parsedWH < 1 || parsedWH > 8760) {
        setErrorMsg(t('sellerProductEditor.warrantyHoursInvalidRange'));
        return;
      }
    }

    if (fulfillmentMode === 'EXTERNAL_LINK') {
      const extCheck = previewExternalUrlClient(externalUrl);
      if (!extCheck.valid) {
        const errKey =
          extCheck.errorCode === 'HTTPS_REQUIRED'
            ? 'externalLink.errHttpsRequired'
            : extCheck.errorCode === 'INVALID_PORT'
              ? 'externalLink.errInvalidPort'
              : extCheck.errorCode === 'USERINFO_FORBIDDEN'
                ? 'externalLink.errUserinfoForbidden'
                : extCheck.errorCode === 'RAW_IP_FORBIDDEN'
                  ? 'externalLink.errRawIpForbidden'
                  : extCheck.errorCode === 'OWN_PLATFORM_FORBIDDEN'
                    ? 'externalLink.errOwnPlatformForbidden'
                    : extCheck.errorCode === 'BLIND_SHORTENER'
                      ? 'externalLink.errBlindShortener'
                      : 'externalLink.errInvalidUrl';
        setErrorMsg(t(errKey));
        return;
      }
    }

    setSubmitting(true);
    try {
      const productType = fulfillmentMode === 'SHIPPING' ? 'physical' : 'digital';
      const resolvedSubmitIndustryId =
        productType === 'physical'
          ? industryId
          : resolveCanonicalDigitalCategory(industryId, { fallbackToOther: true }) || DIGITAL_CATEGORIES_LIST[0].slug;
      const resolvedSubmitCategoryName =
        categoryName.trim() ||
        (productType === 'physical'
          ? getLocalizedSellerIndustryLabel(activeIndustry.id, language, t)
          : getDigitalCategoryLabel(resolvedSubmitIndustryId as DigitalCategorySlug));
      const cleanSpecs = specs.filter((s) => s.label.trim() && s.value.trim());
      const cleanVars = variants.filter((v) => v.name.trim());

      const effectiveWarrantyHours = warrantyEnabled
        ? Math.max(1, Math.min(8760, Math.floor(Number(warrantyHours) || 24)))
        : 0;
      const payload: any = {
        name: name.trim(),
        industry_id: resolvedSubmitIndustryId,
        category_name: resolvedSubmitCategoryName,
        shop_category: shopCategory.trim() || null,
        sku: sku.trim() || null,
        images,
        cover_url: images[0],
        price_core: parsedPrice,
        original_price_core: originalPriceCore ? parseInt(originalPriceCore, 10) : null,
        description: description.trim() || null,
        usage_guide_text: usageGuideText.trim().slice(0, 3000) || null,
        is_featured: isFeatured,
        is_paused: saveAsPaused,
        product_type: productType,
        fulfillment_mode: fulfillmentMode,
        warranty_enabled: warrantyEnabled,
        warranty_hours: effectiveWarrantyHours,
        warranty_type: warrantyEnabled ? `${effectiveWarrantyHours}H` : 'NONE',
        warranty_policy_text: warrantyEnabled ? warrantyPolicyText.trim().slice(0, 2000) || null : null,
        license_type: licenseType,
        refund_policy_code: refundPolicyCode,
        artifact_format: artifactFormat.trim() || null,
        trial_mode:
          fulfillmentMode === 'R2_FILE' || fulfillmentMode === 'WEBHOOK' || fulfillmentMode === 'MANUAL_SERVICE'
            ? trialMode
            : 'NONE',
        trial_max_calls: Math.max(1, Math.min(50, parseInt(trialMaxCalls, 10) || 3)),
        trial_daily_shop_quota: Math.max(1, Math.min(1000, parseInt(trialDailyShopQuota, 10) || 20)),
        low_stock_threshold: lowStockThreshold,
        specs: cleanSpecs,
        variants: cleanVars,
        buyer_note_prompt: buyerNotePrompt.trim() || null,
        billing_mode: billingMode,
        billing_interval_hours: Math.max(1, parseInt(billingIntervalHours, 10) || 24),
        billing_unit_price_core: billingUnitPriceCore ? parseInt(billingUnitPriceCore, 10) : null,
        billing_grace_minutes: Math.max(5, parseInt(billingGraceMinutes, 10) || 60),
        billing_deposit_core: Math.max(0, parseInt(billingDepositCore, 10) || 0),
      };

      if (fulfillmentMode === 'SHIPPING') {
        payload.stock_quantity = Math.max(0, parseInt(stockQuantity, 10) || 0);
        payload.weight_grams = Math.max(1, parseInt(weightGrams, 10) || 500);
        payload.length_cm = Math.max(1, parseInt(lengthCm, 10) || 10);
        payload.width_cm = Math.max(1, parseInt(widthCm, 10) || 10);
        payload.height_cm = Math.max(1, parseInt(heightCm, 10) || 10);
        payload.warehouse_address = warehouseAddress.trim();
        payload.cod_allowed = false;
      } else if (fulfillmentMode === 'EXTERNAL_LINK') {
        payload.stock_quantity = 0;
        payload.delivery_type = 'EXTERNAL';
        payload.delivery_mode = 'EXTERNAL_LINK';
        payload.external_url = externalUrl.trim();
        payload.resell_enabled = 0;
        payload.billing_mode = 'ONE_TIME';
      } else if (fulfillmentMode === 'MANUAL_SERVICE') {
        payload.stock_quantity = Math.max(0, parseInt(stockQuantity, 10) || 0);
        payload.delivery_type = 'MANUAL';
        payload.delivery_mode = 'MANUAL';
      } else if (fulfillmentMode === 'R2_FILE') {
        payload.delivery_type = 'AUTO';
        payload.delivery_mode = 'R2_FILE';
      } else if (fulfillmentMode === 'WEBHOOK') {
        payload.delivery_type = 'AUTO';
        payload.delivery_mode = 'WEBHOOK';
        payload.webhook_url = webhookUrl.trim();
      } else {
        payload.delivery_type = 'AUTO';
        payload.delivery_mode = 'INVENTORY';
        if (requiresInitialCodesForAutoVault) {
          payload.require_initial_codes = true;
        }
        if (parsedInitialCodes.uniqueCodes.length > 0) {
          payload.initial_codes = parsedInitialCodes.uniqueCodes;
        }
      }

      const endpoint = isEditMode ? `/api/seller/products/${editingProduct.id}` : '/api/seller/products';
      const method = isEditMode ? 'PUT' : 'POST';

      const res = await fetch(endpoint, {
        method,
        headers: getHeaders(),
        body: JSON.stringify(payload),
      });
      const data: any = await res.json().catch(() => ({}));

      if (res.ok && data?.success) {
        const status = data.status || data.product?.status;
        const isScamRejection = status === 'REJECTED' && Array.isArray(data.ai_rule_flags) &&
          data.ai_rule_flags.includes('SCAM_IDENTIFIER_MATCH_IN_LISTING');
        onSaved(
          isScamRejection ? t('sellerProductEditor.scamScreeningRejected') : data.message || t('sellerProductEditor.saveSuccess'),
          status
        );
        onClose();
      } else {
        setErrorMsg(data?.code === 'SCAM_SCREENING_UNAVAILABLE'
          ? t('sellerProductEditor.scamScreeningUnavailable')
          : data?.error || t('sellerProductEditor.saveFailed'));
      }
    } catch {
      setErrorMsg(t('sellerProductEditor.saveFailed'));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="seller-prod-editor-title"
      onClose={onClose}
      className="m-auto w-full max-w-4xl rounded-2xl border border-border bg-card text-foreground p-0 shadow-2xl [overscroll-behavior:contain] backdrop:bg-black/65 backdrop:backdrop-blur-xs backdrop:overflow-hidden backdrop:[overscroll-behavior:contain]"
    >
      {isOpen && (
        <form onSubmit={handleSubmit} className="flex flex-col max-h-[90vh]">
          {/* Sticky Dialog Header */}
          <div className="px-5 py-4 border-b border-border flex items-center justify-between gap-3 bg-card sticky top-0 z-10">
            <div>
              <h1 id="seller-prod-editor-title" className="text-base sm:text-lg font-extrabold text-foreground">
                {isEditMode
                  ? t('sellerProductEditor.editTitle')
                  : t('sellerProductEditor.createTitle')}
              </h1>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('sellerProductEditor.subtitle')}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={t('sellerProductEditor.closeBtn')}
              className="p-2 rounded-xl hover:bg-muted text-muted-foreground hover:text-foreground cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Scrollable Form Body */}
          <div className="p-5 overflow-y-auto space-y-6 text-xs">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-destructive/10 border border-destructive/30 text-destructive font-semibold flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
            )}

            {/* 1. GALLERY UP TO DYNAMIC QUOTA PHOTOS */}
            <SellerProductGalleryUploader
              images={images}
              onChange={setImages}
              getHeaders={getHeaders}
              maxImages={resolvedMaxImages}
            />

            {/* 2. BASIC MULTI-INDUSTRY IDENTITY */}
            <div className="p-4 rounded-2xl bg-muted/25 border border-border space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-primary" />
                  <span>{t('sellerProductEditor.basicSectionTitle')}</span>
                </span>
                <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-amber-600 dark:text-amber-400">
                  <input
                    type="checkbox"
                    checked={isFeatured}
                    onChange={(e) => setIsFeatured(e.target.checked)}
                    className="rounded text-primary"
                  />
                  <Star className="w-3.5 h-3.5 fill-current" />
                  <span>{t('sellerProductEditor.pinFeaturedLabel')}</span>
                </label>
              </div>

              <div>
                <label className="block font-semibold mb-1">{t('sellerProductEditor.productNameLabel')} *</label>
                <input
                  type="text"
                  required
                  autoFocus
                  maxLength={160}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder={t('sellerProductEditor.productNamePlaceholder')}
                  className="w-full px-3.5 py-2 rounded-xl border border-border bg-background text-sm font-medium focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.industryLabel')} *</label>
                  <select
                    value={
                      !isPhysicalProductMode && !canonicalSelectedDigital
                        ? DIGITAL_CATEGORIES_LIST[0].slug
                        : industryId
                    }
                    onChange={(e) => handleSelectIndustry(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-medium focus:outline-none focus:border-primary"
                  >
                    {isPhysicalProductMode ? (
                      <>
                        <optgroup label={t('sellerDigitalCategories.physicalGroup')}>
                          {physicalIndustryOptions.map((opt) => (
                            <option key={opt.id} value={opt.id}>
                              {opt.icon} {getLocalizedSellerIndustryLabel(opt.id, language, t)}
                            </option>
                          ))}
                        </optgroup>
                        <optgroup label={t('sellerDigitalCategories.digitalGroup')}>
                          {DIGITAL_CATEGORIES_LIST.map((cat) => (
                            <option key={cat.slug} value={cat.slug}>
                              {getDigitalCategoryLabel(cat.slug)}
                            </option>
                          ))}
                        </optgroup>
                      </>
                    ) : (
                      DIGITAL_CATEGORIES_LIST.map((cat) => (
                        <option key={cat.slug} value={cat.slug}>
                          {getDigitalCategoryLabel(cat.slug)}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.shopCollectionLabel')}</label>
                  <input
                    type="text"
                    maxLength={60}
                    list="seller-shop-collections-datalist"
                    value={shopCategory}
                    onChange={(e) => setShopCategory(e.target.value)}
                    placeholder={t('sellerProductEditor.shopCollectionPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                  />
                  <datalist id="seller-shop-collections-datalist">
                    {shopCategories.map((col) => (
                      <option key={col} value={col} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.skuLabel')}</label>
                  <input
                    type="text"
                    maxLength={50}
                    value={sku}
                    onChange={(e) => setSku(e.target.value)}
                    placeholder="SKU-001"
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              {shopCategories.length > 0 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <span className="text-[11px] text-muted-foreground">{t('sellerProductEditor.quickPickCollection')}:</span>
                  {shopCategories.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => setShopCategory(col)}
                      className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border cursor-pointer ${
                        shopCategory === col
                          ? 'bg-primary text-primary-foreground border-primary'
                          : 'bg-background border-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {col}
                    </button>
                  ))}
                </div>
              )}

              <div>
                <label className="block font-semibold mb-1">{t('sellerProductEditor.descriptionLabel')}</label>
                <textarea
                  rows={3}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder={t('sellerProductEditor.descriptionPlaceholder')}
                  className="w-full px-3.5 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary leading-relaxed"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  {t('sellerProductEditor.emptyFieldsHiddenHelper')}
                </p>
              </div>

              <div>
                <div className="flex items-center justify-between gap-2 mb-1">
                  <label className="font-semibold flex items-center gap-1.5">
                    <BookOpen className="w-3.5 h-3.5 text-primary" />
                    <span>{t('sellerProductEditor.usageGuideLabel')}</span>
                  </label>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {usageGuideText.length}/3000
                  </span>
                </div>
                <textarea
                  rows={3}
                  maxLength={3000}
                  data-testid="seller-editor-usage-guide-input"
                  value={usageGuideText}
                  onChange={(e) => setUsageGuideText(e.target.value)}
                  placeholder={t('sellerProductEditor.usageGuidePlaceholder')}
                  className="w-full px-3.5 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary leading-relaxed"
                />
                <p className="text-[11px] text-muted-foreground mt-1">
                  {t('sellerProductEditor.usageGuideHelper')}
                </p>
              </div>
            </div>

            {/* 3. PRICING, STOCK & STRUCTURED VARIANTS */}
            <div className="p-4 rounded-2xl bg-muted/25 border border-border space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-primary" />
                  <span>{t('sellerProductEditor.pricingVariantsTitle')}</span>
                </span>
                <button
                  type="button"
                  onClick={handleAddVariant}
                  className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('sellerProductEditor.addVariantBtn')}</span>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    {fulfillmentMode === 'EXTERNAL_LINK'
                      ? t('externalLink.referencePriceLabel')
                      : t('sellerProductEditor.sellingPriceLabel')}{' '}
                    *
                  </label>
                  <input
                    type="number"
                    required
                    min={1}
                    max={resolvedMaxOrderPrice}
                    value={priceCore}
                    onChange={(e) => setPriceCore(e.target.value)}
                    placeholder="99"
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.originalPriceLabel')}</label>
                  <input
                    type="number"
                    min={1}
                    value={originalPriceCore}
                    onChange={(e) => setOriginalPriceCore(e.target.value)}
                    placeholder="150"
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary"
                  />
                </div>
                {fulfillmentMode !== 'AUTO_VAULT' && fulfillmentMode !== 'EXTERNAL_LINK' && fulfillmentMode !== 'R2_FILE' && (
                  <div>
                    <label className="block font-semibold mb-1">{t('sellerProductEditor.stockQuantityLabel')} *</label>
                    <input
                      type="number"
                      min={0}
                      step={1}
                      value={stockQuantity}
                      onChange={(e) => setStockQuantity(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-border bg-background font-bold focus:outline-none focus:border-primary"
                    />
                  </div>
                )}
              </div>

              {variants.length > 0 && (
                <div className="space-y-2 pt-1">
                  <div className="text-[11px] text-muted-foreground font-medium">
                    {t('sellerProductEditor.variantsHelper')}
                  </div>
                  {variants.map((v, idx) => (
                    <div
                      key={v.id}
                      className="grid grid-cols-12 gap-2 items-center p-2 rounded-xl bg-background border border-border"
                    >
                      <input
                        type="text"
                        value={v.name}
                        onChange={(e) => handleUpdateVariant(idx, { name: e.target.value })}
                        placeholder={t('sellerProductEditor.variantNamePlaceholder')}
                        className="col-span-5 px-2.5 py-1.5 rounded-lg border border-border bg-muted/30"
                      />
                      <input
                        type="number"
                        min={1}
                        value={v.price_core}
                        onChange={(e) => handleUpdateVariant(idx, { price_core: parseInt(e.target.value, 10) || 1 })}
                        placeholder={t('sellerProductEditor.sellingPriceLabel')}
                        className="col-span-3 px-2.5 py-1.5 rounded-lg border border-border bg-muted/30 font-bold"
                      />
                      <input
                        type="number"
                        min={0}
                        value={v.stock_quantity ?? 10}
                        onChange={(e) =>
                          handleUpdateVariant(idx, { stock_quantity: Math.max(0, parseInt(e.target.value, 10) || 0) })
                        }
                        placeholder={t('sellerPanelsExt.variantQtyPlaceholder')}
                        className="col-span-3 px-2.5 py-1.5 rounded-lg border border-border bg-muted/30"
                      />
                      <button
                        type="button"
                        onClick={() => setVariants(variants.filter((_, i) => i !== idx))}
                        aria-label={t('common.delete')}
                        className="col-span-1 p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 4. CUSTOM SPECIFICATIONS KEY-VALUE BUILDER */}
            <div className="p-4 rounded-2xl bg-muted/25 border border-border space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-bold text-foreground flex items-center gap-1.5">
                  <ListChecks className="w-4 h-4 text-primary" />
                  <span>{t('sellerProductEditor.specsSectionTitle')}</span>
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleApplySuggestedSpecs}
                    className="px-2.5 py-1 rounded-lg border border-border bg-background hover:bg-muted text-foreground font-semibold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Sparkles className="w-3 h-3 text-amber-500" />
                    <span>{t('sellerProductEditor.suggestSpecsBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleAddSpec}
                    className="px-2.5 py-1 rounded-lg bg-primary/10 hover:bg-primary/20 text-primary font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('sellerProductEditor.addSpecBtn')}</span>
                  </button>
                </div>
              </div>

              {specs.length === 0 ? (
                <p className="text-[11px] text-muted-foreground">{t('sellerProductEditor.specsEmptyHint')}</p>
              ) : (
                <div className="space-y-2">
                  {specs.map((sp, idx) => (
                    <div key={idx} className="grid grid-cols-12 gap-2 items-center">
                      <input
                        type="text"
                        value={sp.label}
                        onChange={(e) =>
                          setSpecs(specs.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)))
                        }
                        placeholder={t('sellerProductEditor.specKeyPlaceholder')}
                        className="col-span-4 px-2.5 py-1.5 rounded-lg border border-border bg-background font-semibold"
                      />
                      <input
                        type="text"
                        value={sp.value}
                        onChange={(e) =>
                          setSpecs(specs.map((item, i) => (i === idx ? { ...item, value: e.target.value } : item)))
                        }
                        placeholder={t('sellerProductEditor.specValPlaceholder')}
                        className="col-span-7 px-2.5 py-1.5 rounded-lg border border-border bg-background"
                      />
                      <button
                        type="button"
                        onClick={() => setSpecs(specs.filter((_, i) => i !== idx))}
                        aria-label={t('common.delete')}
                        className="col-span-1 p-1.5 rounded-lg text-muted-foreground hover:text-destructive flex justify-center cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* 5. FULFILLMENT & DELIVERY MODE */}
            <div className="p-4 rounded-2xl bg-muted/25 border border-border space-y-3.5">
              <div className="font-bold text-foreground">{t('sellerProductEditor.fulfillmentSectionTitle')}</div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
                <button
                  type="button"
                  onClick={() => setFulfillmentMode('AUTO_VAULT')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    fulfillmentMode === 'AUTO_VAULT' || fulfillmentMode === 'WEBHOOK' || fulfillmentMode === 'R2_FILE'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-xs">
                    <Zap className="w-4 h-4 text-primary shrink-0" />
                    <span>{t('sellerProductEditor.modeAutoTitle')}</span>
                  </div>
                  <p className="text-[11px] opacity-85 mt-1">{t('sellerProductEditor.modeAutoDesc')}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setFulfillmentMode('MANUAL_SERVICE')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    fulfillmentMode === 'MANUAL_SERVICE'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-xs">
                    <Wrench className="w-4 h-4 text-primary shrink-0" />
                    <span>{t('sellerProductEditor.modeManualTitle')}</span>
                  </div>
                  <p className="text-[11px] opacity-85 mt-1">{t('sellerProductEditor.modeManualDesc')}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setFulfillmentMode('SHIPPING')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    fulfillmentMode === 'SHIPPING'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-xs">
                    <Truck className="w-4 h-4 text-primary shrink-0" />
                    <span>{t('sellerProductEditor.modeShippingTitle')}</span>
                  </div>
                  <p className="text-[11px] opacity-85 mt-1">{t('sellerProductEditor.modeShippingDesc')}</p>
                </button>

                <button
                  type="button"
                  onClick={() => setFulfillmentMode('EXTERNAL_LINK')}
                  className={`p-3 rounded-xl border text-left transition cursor-pointer ${
                    fulfillmentMode === 'EXTERNAL_LINK'
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-background text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 font-extrabold text-xs">
                    <ExternalLink className="w-4 h-4 text-primary shrink-0" />
                    <span>{t('externalLink.modeExternalTitle')}</span>
                  </div>
                  <p className="text-[11px] opacity-85 mt-1">{t('externalLink.modeExternalDesc')}</p>
                </button>
              </div>

              {fulfillmentMode === 'SHIPPING' && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.weightGramsLabel')} *</label>
                      <input
                        type="number"
                        required
                        min={1}
                        value={weightGrams}
                        onChange={(e) => setWeightGrams(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.dimensionsLabel')}</label>
                      <div className="grid grid-cols-3 gap-1.5">
                        <input
                          type="number"
                          min={1}
                          value={lengthCm}
                          onChange={(e) => setLengthCm(e.target.value)}
                          placeholder={t('sellerPanelsExt.dimLengthShort')}
                          className="px-2 py-2 rounded-xl border border-border bg-background text-center"
                        />
                        <input
                          type="number"
                          min={1}
                          value={widthCm}
                          onChange={(e) => setWidthCm(e.target.value)}
                          placeholder={t('sellerPanelsExt.dimWidthShort')}
                          className="px-2 py-2 rounded-xl border border-border bg-background text-center"
                        />
                        <input
                          type="number"
                          min={1}
                          value={heightCm}
                          onChange={(e) => setHeightCm(e.target.value)}
                          placeholder={t('sellerPanelsExt.dimHeightShort')}
                          className="px-2 py-2 rounded-xl border border-border bg-background text-center"
                        />
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-center">
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.warehouseLabel')} *</label>
                      <input
                        type="text"
                        required
                        value={warehouseAddress}
                        onChange={(e) => setWarehouseAddress(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                    <div className="pt-4 space-y-1">
                      <label className="inline-flex items-center gap-2 cursor-not-allowed font-semibold text-muted-foreground opacity-80">
                        <input
                          type="checkbox"
                          checked={false}
                          disabled
                          readOnly
                          className="w-4 h-4 rounded text-primary cursor-not-allowed"
                        />
                        <span>{t('sellerProductEditor.codAllowedLabel')}</span>
                        <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-300 border border-amber-200 dark:border-amber-500/30">
                          {t('pw.comingSoon')}
                        </span>
                      </label>
                      <p className="text-[10px] text-muted-foreground leading-snug">{t('pw.codDisabledHint')}</p>
                    </div>
                  </div>
                </div>
              )}

              {fulfillmentMode === 'MANUAL_SERVICE' && (
                <div className="pt-1">
                  <label className="block font-semibold mb-1">{t('sellerProductEditor.buyerPromptLabel')}</label>
                  <input
                    type="text"
                    maxLength={180}
                    value={buyerNotePrompt}
                    onChange={(e) => setBuyerNotePrompt(e.target.value)}
                    placeholder={t('sellerProductEditor.buyerPromptPlaceholder')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                  />
                </div>
              )}

              {(fulfillmentMode === 'AUTO_VAULT' || fulfillmentMode === 'WEBHOOK' || fulfillmentMode === 'R2_FILE') && (
                <div className="space-y-3 pt-1">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.autoSourceLabel')}</label>
                      <select
                        value={fulfillmentMode}
                        onChange={(e) => setFulfillmentMode(e.target.value as FulfillmentModeUi)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      >
                        <option value="AUTO_VAULT">{t('sellerProductEditor.autoSourceVault')}</option>
                        <option value="R2_FILE">{t('r2Releases.autoSourceR2File')}</option>
                        <option value="WEBHOOK">{t('sellerProductEditor.autoSourceWebhook')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.lowStockAlertLabel')}</label>
                      <input
                        type="number"
                        min={1}
                        value={lowStockThreshold}
                        onChange={(e) => setLowStockThreshold(parseInt(e.target.value, 10) || 2)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                  </div>

                  {fulfillmentMode === 'AUTO_VAULT' && (
                    <div
                      data-testid="seller-editor-initial-codes-box"
                      className="p-3.5 rounded-xl border border-primary/30 bg-primary/5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="font-bold text-foreground flex items-center gap-1.5">
                          <KeyRound className="w-4 h-4 text-primary shrink-0" />
                          <span>
                            {isEditMode
                              ? t('sellerProductEditor.quickAddCodesTitle')
                              : t('sellerProductEditor.initialCodesTitle')}
                            {requiresInitialCodesForAutoVault && !saveAsPaused && existingVaultStockCount === 0 ? ' *' : ''}
                          </span>
                        </label>
                        {isEditMode && (
                          <span
                            data-testid="seller-editor-live-stock-badge"
                            className={`px-2 py-0.5 rounded-full text-[11px] font-bold border ${
                              existingVaultStockCount > 0
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40'
                            }`}
                          >
                            {t('sellerProductEditor.liveVaultStockCount', { count: existingVaultStockCount })}
                          </span>
                        )}
                      </div>

                      {isEditMode && existingVaultStockCount === 0 && (
                        <div
                          data-testid="seller-editor-zero-stock-warning"
                          className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-[11px] font-medium flex items-start gap-2"
                        >
                          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                          <span>{t('sellerProductEditor.zeroStockEditWarning')}</span>
                        </div>
                      )}

                      <textarea
                        rows={4}
                        data-testid="seller-editor-initial-codes-input"
                        value={initialCodesText}
                        onChange={(e) => setInitialCodesText(e.target.value)}
                        placeholder={t('sellerProductEditor.initialCodesPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono text-xs focus:outline-none focus:border-primary"
                      />

                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            data-testid="seller-editor-valid-codes-count"
                            className={`font-bold ${
                              parsedInitialCodes.overLimit
                                ? 'text-destructive'
                                : parsedInitialCodes.uniqueCodes.length > 0
                                  ? 'text-emerald-700 dark:text-emerald-400'
                                  : 'text-muted-foreground'
                            }`}
                          >
                            {t('sellerProductEditor.validCodesCount', {
                              count: parsedInitialCodes.uniqueCodes.length,
                              max: MAX_INITIAL_CODES_UI,
                            })}
                          </span>
                          {parsedInitialCodes.duplicateCount > 0 && (
                            <span
                              data-testid="seller-editor-duplicate-codes-warning"
                              className="px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-800 dark:text-amber-300 font-semibold"
                            >
                              {t('sellerProductEditor.duplicateCodesIgnored', {
                                count: parsedInitialCodes.duplicateCount,
                              })}
                            </span>
                          )}
                        </div>
                        <label className="inline-flex items-center gap-1.5 cursor-pointer font-semibold text-muted-foreground hover:text-foreground">
                          <input
                            type="checkbox"
                            data-testid="seller-editor-save-paused-checkbox"
                            checked={saveAsPaused}
                            onChange={(e) => setSaveAsPaused(e.target.checked)}
                            className="rounded text-primary"
                          />
                          <span>{t('sellerProductEditor.saveAsPausedLabel')}</span>
                        </label>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        {t('sellerProductEditor.initialCodesHelper')}
                      </p>
                    </div>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">{t('contractSla.licenseTypeLabel')}</label>
                      <select
                        value={licenseType}
                        onChange={(e) => setLicenseType(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      >
                        <option value="PERSONAL">{t('contractSla.licensePersonal')}</option>
                        <option value="COMMERCIAL">{t('contractSla.licenseCommercial')}</option>
                        <option value="TEAM">{t('contractSla.licenseTeam')}</option>
                        <option value="EXTENDED_RESELL">{t('contractSla.licenseExtendedResell')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('contractSla.refundPolicyLabel')}</label>
                      <select
                        value={refundPolicyCode}
                        onChange={(e) => setRefundPolicyCode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      >
                        <option value="REPLACE_ON_DEFECT">{t('contractSla.refundReplaceOnDefect')}</option>
                        <option value="PRO_RATA_LEASE">{t('contractSla.refundProRataLease')}</option>
                        <option value="FINAL_AFTER_REVEAL">{t('contractSla.refundFinalAfterReveal')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('contractSla.artifactFormatLabel')}</label>
                      <input
                        type="text"
                        maxLength={48}
                        value={artifactFormat}
                        onChange={(e) => setArtifactFormat(e.target.value)}
                        placeholder={t('contractSla.artifactFormatPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                  </div>

                  {fulfillmentMode === 'R2_FILE' && (
                    <SellerR2ReleasesPanel productId={editingProduct?.id} getHeaders={getHeaders} />
                  )}

                  {fulfillmentMode === 'WEBHOOK' && (
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerProductEditor.webhookUrlLabel')} *</label>
                      <input
                        type="url"
                        required
                        value={webhookUrl}
                        onChange={(e) => setWebhookUrl(e.target.value)}
                        placeholder="https://..."
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono"
                      />
                    </div>
                  )}
                </div>
              )}
              {(fulfillmentMode === 'R2_FILE' || fulfillmentMode === 'WEBHOOK' || fulfillmentMode === 'MANUAL_SERVICE') && (
                <div className="space-y-3 p-3 rounded-xl border border-border bg-background/60">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">{t('productTrial.modeLabel')}</label>
                      <select
                        value={trialMode}
                        onChange={(e) => setTrialMode(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      >
                        <option value="NONE">{t('productTrial.modeNone')}</option>
                        {fulfillmentMode === 'R2_FILE' && (
                          <option value="R2_PREVIEW">{t('productTrial.modeR2Preview')}</option>
                        )}
                        <option value="REMOTE_MCP_TRIAL">{t('productTrial.modeRemoteMcp')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('productTrial.maxCallsLabel')}</label>
                      <input
                        type="number"
                        min={1}
                        max={50}
                        value={trialMaxCalls}
                        onChange={(e) => setTrialMaxCalls(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('productTrial.dailyQuotaLabel')}</label>
                      <input
                        type="number"
                        min={1}
                        max={1000}
                        value={trialDailyShopQuota}
                        onChange={(e) => setTrialDailyShopQuota(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                  </div>
                  {fulfillmentMode === 'R2_FILE' && trialMode === 'R2_PREVIEW' && editingProduct?.id && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-border/60 text-xs">
                      <span className="font-semibold">{t('productTrial.uploadPreview')}:</span>
                      <input
                        type="file"
                        onChange={(e) => setPreviewFile(e.target.files?.[0] || null)}
                        className="text-xs max-w-[220px]"
                      />
                      <button
                        type="button"
                        disabled={!previewFile || uploadingPreview}
                        onClick={async () => {
                          if (!previewFile || !editingProduct?.id || uploadingPreview) return;
                          setUploadingPreview(true);
                          setPreviewUploadMsg('');
                          try {
                            const hdrs = { ...getHeaders() };
                            delete hdrs['Content-Type'];
                            hdrs['X-File-Name'] = encodeURIComponent(previewFile.name);
                            const res = await fetch(
                              `/api/seller/products/${encodeURIComponent(editingProduct.id)}/trial-preview`,
                              {
                                method: 'PUT',
                                headers: hdrs,
                                body: previewFile,
                              }
                            );
                            const data: any = await res.json().catch(() => ({}));
                            if (res.ok && data?.success) {
                              setPreviewUploadMsg(data.preview_file_name || t('r2Releases.uploadSuccess'));
                              setPreviewFile(null);
                            } else {
                              setPreviewUploadMsg(data?.error || t('r2Releases.uploadFailed'));
                            }
                          } catch {
                            setPreviewUploadMsg(t('r2Releases.uploadFailed'));
                          } finally {
                            setUploadingPreview(false);
                          }
                        }}
                        className="px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer disabled:opacity-50"
                      >
                        {uploadingPreview ? t('r2Releases.uploading') : t('r2Releases.uploadBtn')}
                      </button>
                      {previewUploadMsg && (
                        <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 truncate max-w-[220px]">
                          {previewUploadMsg}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
              {fulfillmentMode === 'EXTERNAL_LINK' && (() => {
                const preview = previewExternalUrlClient(externalUrl);
                const platformLabel =
                  getExternalPlatformMeta(preview.platform)?.label || t('externalLink.otherExternalLabel');
                const previewErrKey =
                  preview.errorCode === 'HTTPS_REQUIRED'
                    ? 'externalLink.errHttpsRequired'
                    : preview.errorCode === 'INVALID_PORT'
                      ? 'externalLink.errInvalidPort'
                      : preview.errorCode === 'USERINFO_FORBIDDEN'
                        ? 'externalLink.errUserinfoForbidden'
                        : preview.errorCode === 'RAW_IP_FORBIDDEN'
                          ? 'externalLink.errRawIpForbidden'
                          : preview.errorCode === 'OWN_PLATFORM_FORBIDDEN'
                            ? 'externalLink.errOwnPlatformForbidden'
                            : preview.errorCode === 'BLIND_SHORTENER'
                              ? 'externalLink.errBlindShortener'
                              : 'externalLink.errInvalidUrl';
                return (
                  <div className="space-y-2.5 pt-1">
                    <div>
                      <label className="block font-semibold mb-1">{t('externalLink.urlInputLabel')} *</label>
                      <input
                        type="url"
                        required
                        value={externalUrl}
                        onChange={(e) => setExternalUrl(e.target.value)}
                        placeholder="https://shopee.vn/..."
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background font-mono text-xs"
                      />
                    </div>
                    {externalUrl.trim() ? (
                      preview.valid ? (
                        <div className="space-y-1.5">
                          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 font-bold text-[11px]">
                            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {t('externalLink.autoDetectedBadge', {
                                platform: platformLabel,
                                domain: preview.domain,
                              })}
                            </span>
                          </div>
                          {preview.platform === 'OTHER_EXTERNAL' && (
                            <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                              {t('externalLink.otherExternalPendingNote')}
                            </p>
                          )}
                        </div>
                      ) : (
                        <p className="text-[11px] text-destructive font-semibold">{t(previewErrKey)}</p>
                      )
                    ) : (
                      <p className="text-[11px] text-muted-foreground">{t('externalLink.urlInputHelper')}</p>
                    )}
                    <p className="text-[11px] text-muted-foreground">{t('externalLink.resellLockedHint')}</p>
                  </div>
                );
              })()}
              {/* UNIFIED WARRANTY TOGGLE FOR ALL FULFILLMENT MODES */}
              <div
                data-testid="seller-editor-warranty-section"
                className="p-3.5 rounded-xl border border-border bg-background/70 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-foreground flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>{t('sellerProductEditor.warrantyToggleTitle')}</span>
                  </span>
                  <div className="inline-flex rounded-xl border border-border bg-muted/40 p-0.5 gap-1">
                    <button
                      type="button"
                      data-testid="seller-editor-warranty-yes"
                      aria-pressed={warrantyEnabled}
                      onClick={() => {
                        setWarrantyEnabled(true);
                        if (!warrantyHours || warrantyHours <= 0) setWarrantyHours(24);
                      }}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        warrantyEnabled
                          ? 'bg-emerald-600 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('sellerProductEditor.warrantyOptionYes')}
                    </button>
                    <button
                      type="button"
                      data-testid="seller-editor-warranty-no"
                      aria-pressed={!warrantyEnabled}
                      onClick={() => setWarrantyEnabled(false)}
                      className={`px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                        !warrantyEnabled
                          ? 'bg-slate-700 text-white shadow-xs'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {t('sellerProductEditor.warrantyOptionNo')}
                    </button>
                  </div>
                </div>

                {warrantyEnabled ? (
                  <div className="space-y-3">
                    <div className="space-y-1.5">
                      <label className="block font-semibold">{t('sellerProductEditor.warrantyHoursLabel')}</label>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {WARRANTY_PRESET_HOURS.map((hrs) => {
                          const label =
                            hrs === 168
                              ? `7 ${t('sellerProductEditor.daysUnit')} (168h)`
                              : hrs === 720
                                ? `30 ${t('sellerProductEditor.daysUnit')} (720h)`
                                : `${hrs}h`;
                          const active = warrantyHours === hrs;
                          return (
                            <button
                              key={hrs}
                              type="button"
                              onClick={() => setWarrantyHours(hrs)}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border transition cursor-pointer ${
                                active
                                  ? 'border-emerald-600 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {label}
                            </button>
                          );
                        })}
                        <div className="inline-flex items-center gap-1.5 ml-auto">
                          <span className="text-[11px] text-muted-foreground font-medium">
                            {t('sellerProductEditor.warrantyCustomHoursLabel')}:
                          </span>
                          <input
                            type="number"
                            min={1}
                            max={8760}
                            data-testid="seller-editor-warranty-hours-input"
                            value={warrantyHours}
                            onChange={(e) => {
                              const parsed = parseInt(e.target.value, 10);
                              setWarrantyHours(Number.isFinite(parsed) ? Math.max(1, Math.min(8760, parsed)) : 1);
                            }}
                            className="w-20 px-2 py-1 rounded-lg border border-border bg-background text-center font-mono font-bold"
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <div className="flex items-center justify-between gap-2 mb-1">
                        <label className="font-semibold">{t('sellerProductEditor.warrantyPolicyTextLabel')}</label>
                        <span className="text-[11px] font-mono text-muted-foreground">
                          {warrantyPolicyText.length}/2000
                        </span>
                      </div>
                      <textarea
                        rows={3}
                        maxLength={2000}
                        data-testid="seller-editor-warranty-policy-input"
                        value={warrantyPolicyText}
                        onChange={(e) => setWarrantyPolicyText(e.target.value)}
                        placeholder={t('sellerProductEditor.warrantyPolicyTextPlaceholder')}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background focus:outline-none focus:border-primary leading-relaxed"
                      />
                      <p className="text-[11px] text-muted-foreground mt-1">
                        {t('sellerProductEditor.warrantyPolicyTextHelper')}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p
                    data-testid="seller-editor-no-warranty-notice"
                    className="text-[11px] text-muted-foreground"
                  >
                    {t('sellerProductEditor.noWarrantyNotice')}
                  </p>
                )}
              </div>
            </div>

            {/* 5. Daily / Cycle Billing (Direct SePay Required) */}
            {fulfillmentMode !== 'EXTERNAL_LINK' && (
            <div className="p-4 rounded-2xl bg-muted/30 border border-border/80 space-y-3 text-xs">
              <div className="font-bold text-foreground uppercase tracking-wide flex items-center justify-between gap-2">
                <span>{t('sellerBilling.editorBillingTitle')}</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">{t('sellerBilling.editorBillingModeLabel')}</label>
                  <select
                    value={billingMode}
                    onChange={(e) => setBillingMode(e.target.value as 'ONE_TIME' | 'PREPAID_CYCLE' | 'POSTPAID_DAILY')}
                    className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                  >
                    <option value="ONE_TIME">{t('sellerBilling.editorBillingOneTime')}</option>
                    <option value="PREPAID_CYCLE">{t('sellerBilling.editorBillingPrepaid')}</option>
                    <option value="POSTPAID_DAILY">{t('sellerBilling.editorBillingPostpaid')}</option>
                  </select>
                </div>
                {billingMode !== 'ONE_TIME' && (
                  <div>
                    <label className="block font-semibold mb-1">{t('sellerBilling.editorBillingIntervalLabel')}</label>
                    <select
                      value={billingIntervalHours}
                      onChange={(e) => setBillingIntervalHours(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                    >
                      <option value="24">24h (1 {t('sellerProductEditor.daysUnit')})</option>
                      <option value="72">72h (3 {t('sellerProductEditor.daysUnit')})</option>
                      <option value="168">168h (7 {t('sellerProductEditor.daysUnit')})</option>
                      <option value="720">720h (30 {t('sellerProductEditor.daysUnit')})</option>
                    </select>
                  </div>
                )}
              </div>

              {billingMode !== 'ONE_TIME' && (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block font-semibold mb-1">
                        {t('sellerBilling.editorBillingUnitPriceLabel', { coreUnit: brand.coreUnitName })}
                      </label>
                      <input
                        type="number"
                        min={1000}
                        value={billingUnitPriceCore}
                        onChange={(e) => setBillingUnitPriceCore(e.target.value)}
                        placeholder={priceCore || '50000'}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerBilling.editorBillingGraceLabel')}</label>
                      <input
                        type="number"
                        min={5}
                        max={4320}
                        value={billingGraceMinutes}
                        onChange={(e) => setBillingGraceMinutes(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                    <div>
                      <label className="block font-semibold mb-1">{t('sellerBilling.editorBillingDepositLabel')}</label>
                      <input
                        type="number"
                        min={0}
                        value={billingDepositCore}
                        onChange={(e) => setBillingDepositCore(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-border bg-background"
                      />
                    </div>
                  </div>
                  <p className="text-[11px] text-amber-700 dark:text-amber-300 font-medium">
                    {t('sellerBilling.editorBillingSepayNote')}
                  </p>
                </>
              )}
            </div>
            )}
          </div>

          {/* Sticky Dialog Footer */}
          <div className="px-5 py-3.5 border-t border-border bg-card flex items-center justify-end gap-2.5 sticky bottom-0 z-10">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 rounded-xl border border-border hover:bg-muted text-xs font-semibold cursor-pointer"
            >
              {t('sellerProductEditor.cancelBtn')}
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 rounded-xl bg-primary text-primary-foreground text-xs font-extrabold shadow-sm hover:opacity-95 disabled:opacity-50 cursor-pointer"
            >
              {submitting
                ? t('sellerProductEditor.savingBtn')
                : isEditMode
                  ? t('sellerProductEditor.saveChangesBtn')
                  : t('sellerProductEditor.publishProductBtn')}
            </button>
          </div>
        </form>
      )}
    </dialog>
  );
};
