import React, { useState, useEffect } from 'react';
import {
  Plus,
  Trash2,
  Upload,
  Copy,
  Check,
  Boxes,
  Edit2,
  Search,
  X,
  Ban,
  CheckCircle2,
  FolderPlus,
  Tag,
  Layers,
  Link2,
  ExternalLink,
  ShieldCheck,
  Sparkles,
  Eye,
  EyeOff,
  Zap,
  Gift,
  RotateCcw,
  History,
  AlertTriangle,
  RefreshCw,
} from 'lucide-react';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { DuplicateCodesModal, DuplicateCodeItem } from '../components/ui/DuplicateCodesModal';
import { ImageUploadInput } from '../components/ui/ImageUploadInput';
import { ProductGalleryUpload } from '../components/ui/ProductGalleryUpload';
import { SearchableGameSelect } from '../components/ui/SearchableGameSelect';
import { QuickFomoAdjustModal } from '../components/ui/QuickFomoAdjustModal';
import { PackageManagerSection } from '../components/ui/PackageManagerSection';
import type { ProductPackageVariant } from '../../types/game';
import { groupStoreProductsByGame, getProductPackages } from '../../utils/productPackageUtils';
import { adminDataService } from '../services/adminDataService';
import { marketingService } from '../../services/marketingService';
import { InventoryItem, GameAdminRecord } from '../types/adminTypes';
import { formatCore, formatCurrencyVND, smartVietnameseMatch } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import {
  computeGroupAvailableStock,
  computeGroupSoldCodeCount,
  computeInventoryScopeBreakdown,
  countProductInventoryByStatus,
  isSellerOrManualProduct,
  matchesInventoryItemToProduct,
  resolveProductDisplayStock,
} from '../../utils/inventoryStockReconcile';
import type { StoreProduct, StoreCategory } from '../../types/game';

interface CodeInventoryModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const CodeInventoryModule: React.FC<CodeInventoryModuleProps> = ({ onShowToast }) => {
  const { language, t } = useLanguage();
  const localeTag = getStorefrontLocaleTag(language);
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [games, setGames] = useState<GameAdminRecord[]>([]);
  const [lastInventoryLoadedAt, setLastInventoryLoadedAt] = useState<string | null>(
    () => adminDataService.getInventorySyncStatus().lastLoadedAt
  );
  const [inventorySyncError, setInventorySyncError] = useState<string | null>(
    () => adminDataService.getInventorySyncStatus().error
  );
  const [isRefreshingInventory, setIsRefreshingInventory] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedGameFilter, setSelectedGameFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortFilter, setSortFilter] = useState<'NEWEST' | 'PRICE_ASC' | 'PRICE_DESC' | 'STOCK'>('NEWEST');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // --- SHOW / HIDE VIRTUAL METRICS TOGGLE (DEV-ONLY in Production) ---
  const isDevMode = Boolean((import.meta as any).env?.DEV);
  const [showVirtualStats, setShowVirtualStats] = useState<boolean>(() => {
    if (!isDevMode || typeof window === 'undefined') return false;
    return localStorage.getItem('pine_admin_show_virtual_stats') !== 'false';
  });

  const [showAdminSold, setShowAdminSold] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('pine_admin_show_sold_store') !== 'false' && localStorage.getItem('pine_store_global_show_sold') !== 'false';
  });

  const [showAdminStock, setShowAdminStock] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('pine_admin_show_stock_store') !== 'false';
  });

  // --- VIEW MODE: GROUPED (THEO GAME) VS FLAT (TẤT CẢ GÓI LẺ) ---
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>(() => {
    if (typeof window === 'undefined') return 'grouped';
    return (localStorage.getItem('pine_admin_store_view_mode') as 'grouped' | 'flat') || 'grouped';
  });

  // --- QUICK FOMO ADJUST MODAL STATE ---
  const [fomoAdjustProduct, setFomoAdjustProduct] = useState<StoreProduct | null>(null);

  // --- CATEGORIES MANAGEMENT STATE ---
  const [categoriesList, setCategoriesList] = useState<StoreCategory[]>([]);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('📦');
  const [deletingCat, setDeletingCat] = useState<StoreCategory | null>(null);

  // --- CREATE / EDIT PRODUCT MODAL STATE ---
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<StoreProduct | null>(null);
  const [productForm, setProductForm] = useState(() => ({
    title: '',
    game_slug: '',
    game_name: '',
    package_type: 'pack',
    category: 'pack',
    category_label: t('admCommExt.invDefaultCatLabel'),
    badge: t('admCommExt.invDefaultBadge'),
    original_price: 15000,
    discount_percent: 0,
    current_price: 15000,
    stock_quantity: 0,
    show_sold_count: true,
    virtual_sold_count: 0,
    description: '',
    guide_links: [{ id: 'guide_1', text: t('admCommExt.invDefaultGuideText'), url: '' }] as Array<{ id: string; text: string; url: string }>,
    guide_url: '',
    guide_text: t('admCommExt.invDefaultGuideText'),
    show_guide_link: true,
    show_warranty: false,
    warranty_text: t('admCommExt.invDefaultWarrantyText'),
    cover_image_url: '/package-placeholder.svg',
    product_images: ['/package-placeholder.svg'] as string[],
    is_active: true,
    sale_mode: 'normal' as 'normal' | 'escalating',
    escalating_base_price: 2000,
    escalating_step: 500,
    escalating_max_price: '' as string | number,
    escalating_completed_count: 0,
    escalating_current_price: 2000,
    first_purchase_enabled: true,
    first_purchase_price: '' as string | number,
    first_purchase_max_price: '' as string | number,
    product_type: 'digital' as 'digital' | 'physical',
    brand: '',
    origin: '',
    warranty_period: '',
    shipping_fee: 0,
  }));

  // --- ESCALATING PRICE MANAGEMENT STATE ---
  const [resetModalProduct, setResetModalProduct] = useState<StoreProduct | null>(null);
  const [resetReason, setResetReason] = useState(() => t('admCommExt.invDefaultResetReason'));
  const [isResetting, setIsResetting] = useState(false);

  const [historyModalProduct, setHistoryModalProduct] = useState<StoreProduct | null>(null);
  const [historyData, setHistoryData] = useState<{
    orders: any[];
    resets: any[];
    abuse_warning: boolean;
    abuse_details?: string;
  } | null>(null);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);

  // --- BATCH IMPORT MODAL STATE (NHẬP KHO) ---
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [selectedProductForBatch, setSelectedProductForBatch] = useState<StoreProduct | null>(null);
  const [batchLines, setBatchLines] = useState('');
  const [batchPrice, setBatchPrice] = useState(13500);

  // --- DUPLICATE CODES WARNING MODAL STATE ---
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [duplicateItems, setDuplicateItems] = useState<DuplicateCodeItem[]>([]);
  const [pendingAllItems, setPendingAllItems] = useState<Array<Omit<InventoryItem, 'id' | 'createdAt'>>>([]);
  const [pendingUniqueItems, setPendingUniqueItems] = useState<Array<Omit<InventoryItem, 'id' | 'createdAt'>>>([]);

  // --- INVENTORY DETAILS MODAL STATE (KHO CHI TIẾT) ---
  const [detailProduct, setDetailProduct] = useState<StoreProduct | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [selectedDetailIds, setSelectedDetailIds] = useState<string[]>([]);
  const [isBulkDeleteDetailOpen, setIsBulkDeleteDetailOpen] = useState(false);

  // Delete Confirm Modal
  const [deletingProduct, setDeletingProduct] = useState<StoreProduct | null>(null);
  const [deletingInventoryItem, setDeletingInventoryItem] = useState<InventoryItem | null>(null);

  useEffect(() => {
    setGames(adminDataService.getGames());
    loadData();

    const handleSync = () => {
      setGames(adminDataService.getGames());
      loadData();
    };

    window.addEventListener('pine_admin_data_updated', handleSync);
    window.addEventListener('storage', handleSync);
    return () => {
      window.removeEventListener('pine_admin_data_updated', handleSync);
      window.removeEventListener('storage', handleSync);
    };
  }, []);

  const loadData = () => {
    const prods = adminDataService.getStoreProducts();
    setStoreProducts(prods);

    const inv = adminDataService.getInventory();
    setInventory(inv);

    const cats = adminDataService.getStoreCategories();
    setCategoriesList(cats);

    const invStatus = adminDataService.getInventorySyncStatus();
    setLastInventoryLoadedAt(invStatus.lastLoadedAt);
    setInventorySyncError(invStatus.error);
  };

  const handleRefreshInventory = async () => {
    setIsRefreshingInventory(true);
    try {
      await adminDataService.fetchFromCloudflareKV();
      loadData();
    } finally {
      setIsRefreshingInventory(false);
    }
  };

  const handleCopy = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    onShowToast(t('admCommExt.invCopiedCodeTitle'), val, 'info');
  };

  // --- PRODUCT FORM HANDLERS ---
  const handleOpenCreateProduct = () => {
    setEditingProduct(null);
    const defaultGame = games[0];
    const defaultCat = categoriesList[0] || { id: 'pack', label: t('admCommExt.invDefaultCatLabel') };
    const initialCover = (defaultGame?.icon_url && !defaultGame.icon_url.startsWith('/game_icons/')) ? defaultGame.icon_url : '/package-placeholder.svg';
    setProductForm({
      title: '',
      game_slug: defaultGame?.slug || '',
      game_name: defaultGame?.name || '',
      package_type: defaultCat.id,
      category: defaultCat.id,
      category_label: defaultCat.label,
      badge: t('admCommExt.invDefaultBadge'),
      original_price: 15000,
      discount_percent: 0,
      current_price: 15000,
      stock_quantity: 0,
      show_sold_count: true,
      virtual_sold_count: 0,
      description: t('admCommExt.invDefaultDesc'),
      guide_links: [{ id: 'guide_1', text: t('admCommExt.invDefaultGuideText'), url: '' }],
      guide_url: '',
      guide_text: t('admCommExt.invDefaultGuideText'),
      show_guide_link: true,
      show_warranty: false,
      warranty_text: t('admCommExt.invDefaultWarrantyText'),
      cover_image_url: initialCover,
      product_images: initialCover ? [initialCover] : [],
      is_active: true,
      sale_mode: 'normal',
      escalating_base_price: 2000,
      escalating_step: 500,
      escalating_max_price: '',
      escalating_completed_count: 0,
      escalating_current_price: 2000,
      first_purchase_enabled: true,
      first_purchase_price: '',
      first_purchase_max_price: '',
      product_type: 'digital',
      brand: '',
      origin: '',
      warranty_period: '',
      shipping_fee: 0,
    });
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (prod: StoreProduct) => {
    setEditingProduct(prod);
    const catId = prod.category || prod.package_type || 'pack';
    const foundCat = categoriesList.find((c) => c.id === catId);

    let initialGuideLinks: Array<{ id: string; text: string; url: string }> = [];
    if (Array.isArray(prod.guide_links) && prod.guide_links.length > 0) {
      initialGuideLinks = prod.guide_links.map((item, idx) => ({
        id: item.id || `guide_${idx + 1}`,
        text: item.text || t('admCommExt.invDefaultGuideText'),
        url: item.url || '',
      }));
    } else if (prod.guide_url) {
      initialGuideLinks = [{
        id: 'guide_1',
        text: prod.guide_text || t('admCommExt.invDefaultGuideText'),
        url: prod.guide_url || '',
      }];
    } else {
      initialGuideLinks = [{ id: 'guide_1', text: t('admCommExt.invDefaultGuideText'), url: '' }];
    }

    const existingImages = (Array.isArray(prod.product_images) && prod.product_images.length > 0)
      ? prod.product_images
      : (prod.cover_image_url ? [prod.cover_image_url] : (prod.game_icon_url ? [prod.game_icon_url] : []));

    setProductForm({
      title: prod.title,
      game_slug: prod.game_slug,
      game_name: prod.game_name,
      package_type: catId,
      category: catId,
      category_label: prod.category_label || (foundCat ? foundCat.label : catId),
      badge: prod.badge || '',
      original_price: prod.original_price,
      discount_percent: prod.discount_percent,
      current_price: prod.current_price,
      stock_quantity: prod.stock_quantity || 0,
      show_sold_count: prod.show_sold_count !== false,
      virtual_sold_count: prod.virtual_sold_count || 0,
      description: prod.description || '',
      guide_links: initialGuideLinks,
      guide_url: prod.guide_url || initialGuideLinks[0]?.url || '',
      guide_text: prod.guide_text || initialGuideLinks[0]?.text || t('admCommExt.invDefaultGuideText'),
      show_guide_link: prod.show_guide_link !== false,
      show_warranty: prod.show_warranty === true,
      warranty_text: prod.warranty_text || t('admCommExt.invDefaultWarrantyText'),
      cover_image_url: prod.cover_image_url || existingImages[0] || '',
      product_images: existingImages,
      is_active: prod.is_active,
      sale_mode: (prod.sale_mode || 'normal') as any,
      escalating_base_price: prod.escalating_base_price ?? prod.current_price ?? 2000,
      escalating_step: prod.escalating_step ?? 500,
      escalating_max_price: prod.escalating_max_price ?? '',
      escalating_completed_count: prod.escalating_completed_count ?? 0,
      escalating_current_price: prod.escalating_current_price ?? prod.current_price ?? 2000,
      first_purchase_enabled: prod.first_purchase_enabled !== false,
      first_purchase_price: (prod.first_purchase_price !== null && prod.first_purchase_price !== undefined) ? prod.first_purchase_price : '',
      first_purchase_max_price: (prod.first_purchase_max_price !== null && prod.first_purchase_max_price !== undefined) ? prod.first_purchase_max_price : '',
      product_type: prod.product_type || 'digital',
      brand: prod.brand || '',
      origin: prod.origin || '',
      warranty_period: prod.warranty_period || '',
      shipping_fee: prod.shipping_fee || 0,
    });
    setIsProductModalOpen(true);
  };

  // --- ESCALATING API HANDLERS ---
  const handleOpenResetModal = (prod: StoreProduct) => {
    setResetModalProduct(prod);
    setResetReason(t('admCommExt.invDefaultResetReason'));
  };

  const handleConfirmResetEscalating = async () => {
    if (!resetModalProduct) return;
    setIsResetting(true);
    try {
      const token = localStorage.getItem('pine_admin_token') || localStorage.getItem('pine_auth_token') || '';
      const res = await fetch('/api/admin/escalating/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': token ? `Bearer ${token}` : '',
        },
        body: JSON.stringify({
          productId: resetModalProduct.id,
          reason: resetReason.trim() || t('admCommExt.invDefaultAdminResetReason'),
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        onShowToast(t('admCommExt.commonSuccess'), t('admCommExt.invResetEscOkDesc', { title: resetModalProduct.title }), 'success');
        setResetModalProduct(null);
        await adminDataService.fetchFromCloudflareKV();
        setStoreProducts([...adminDataService.getStoreProducts()]);
      } else {
        onShowToast(t('admCommExt.commonError'), data?.message || t('admCommExt.invResetEscErrDesc'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('admCommExt.commonError'), err?.message || t('admCommExt.commonServerError'), 'error');
    } finally {
      setIsResetting(false);
    }
  };

  const handleOpenHistoryModal = async (prod: StoreProduct) => {
    setHistoryModalProduct(prod);
    setHistoryData(null);
    setIsLoadingHistory(true);
    try {
      const token = localStorage.getItem('pine_admin_token') || localStorage.getItem('pine_auth_token') || '';
      const res = await fetch(`/api/admin/escalating/history?product_id=${encodeURIComponent(prod.id)}`, {
        headers: {
          'Authorization': token ? `Bearer ${token}` : '',
        },
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setHistoryData(data);
      } else {
        onShowToast(t('admCommExt.commonError'), data?.message || t('admCommExt.invHistoryLoadErr'), 'error');
      }
    } catch (err: any) {
      onShowToast(t('admCommExt.commonError'), err?.message || t('admCommExt.invHistoryLoadErr'), 'error');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleAddGuideLink = () => {
    setProductForm((prev) => ({
      ...prev,
      guide_links: [
        ...prev.guide_links,
        { id: `guide_${Date.now()}`, text: t('admCommExt.invDefaultGuideText'), url: '' },
      ],
    }));
  };

  const handleRemoveGuideLink = (index: number) => {
    setProductForm((prev) => ({
      ...prev,
      guide_links: prev.guide_links.filter((_, i) => i !== index),
    }));
  };

  const handleUpdateGuideLink = (index: number, field: 'text' | 'url', value: string) => {
    setProductForm((prev) => ({
      ...prev,
      guide_links: prev.guide_links.map((item, i) => (i === index ? { ...item, [field]: value } : item)),
    }));
  };

  const handleFormCategoryChange = (catId: string) => {
    const found = categoriesList.find((c) => c.id === catId);
    const label = found ? found.label : (catId === 'pack' ? t('admCommExt.invDefaultCatLabel') : catId);

    setProductForm((prev) => ({
      ...prev,
      category: catId,
      package_type: catId,
      category_label: label,
    }));
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.invCatNameReqErr'), 'error');
      return;
    }
    const cleanName = newCatName.trim();
    const slug = cleanName.toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd').replace(/\u0110/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `cat-${Date.now()}`;

    const updated = adminDataService.saveStoreCategory({
      id: slug,
      label: cleanName,
      icon: newCatIcon || '📦',
      isSystem: false,
    });
    setCategoriesList(updated);
    setNewCatName('');
    setNewCatIcon('📦');
    onShowToast(t('admCommExt.commonSuccess'), t('admCommExt.invCatCreatedDesc', { name: cleanName }), 'success');
  };

  const handleDeleteCategory = (cat: StoreCategory) => {
    if (cat.isSystem) {
      onShowToast(t('admCommExt.commonWarning'), t('admCommExt.invCatSystemLockErr'), 'error');
      return;
    }
    const updated = adminDataService.deleteStoreCategory(cat.id);
    setCategoriesList(updated);
    if (categoryFilter === cat.id) {
      setCategoryFilter('ALL');
    }
    setDeletingCat(null);
    onShowToast(t('admCommExt.commonSuccess'), t('admCommExt.invCatDeletedDesc', { label: cat.label }), 'info');
  };

  const handleProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.title.trim() || !productForm.game_name.trim()) {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.invProdNameGameReqErr'), 'error');
      return;
    }

    const targetId = editingProduct?.id || `sp_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;
    const finalStock = resolveProductDisplayStock(
      {
        id: targetId,
        sku: (editingProduct as any)?.sku,
        seller_id: (editingProduct as any)?.seller_id,
        product_type: productForm.product_type || 'digital',
        delivery_type: (editingProduct as any)?.delivery_type,
        fulfillment_mode: (editingProduct as any)?.fulfillment_mode,
        stock_quantity: Number(productForm.stock_quantity ?? editingProduct?.stock_quantity ?? 0) || 0,
      },
      adminDataService.getInventory()
    );

    const isEscalating = productForm.sale_mode === 'escalating';
    const escalatingBase = Math.max(0, Number(productForm.escalating_base_price) || 0);
    const escalatingStep = Math.max(0, Number(productForm.escalating_step) || 0);
    const escalatingMax = productForm.escalating_max_price !== '' && productForm.escalating_max_price !== null && productForm.escalating_max_price !== undefined
      ? Math.max(0, Number(productForm.escalating_max_price))
      : null;

    const firstPurchaseEnabled = isEscalating ? false : Boolean(productForm.first_purchase_enabled);
    const firstPurchasePrice = firstPurchaseEnabled && productForm.first_purchase_price !== '' && productForm.first_purchase_price !== null && productForm.first_purchase_price !== undefined
      ? Math.max(1, Number(productForm.first_purchase_price))
      : null;
    const firstPurchaseMaxPrice = firstPurchaseEnabled && productForm.first_purchase_max_price !== '' && productForm.first_purchase_max_price !== null && productForm.first_purchase_max_price !== undefined
      ? Math.max(1, Number(productForm.first_purchase_max_price))
      : null;

    const originalPrice = isEscalating ? escalatingBase : Math.max(0, Number(productForm.original_price) || 0);
    const discountPercent = isEscalating ? 0 : Math.max(0, Math.min(100, Number(productForm.discount_percent) || 0));
    const calculatedPrice = isEscalating
      ? escalatingBase
      : (discountPercent > 0 ? Math.round(originalPrice * (1 - discountPercent / 100)) : originalPrice);

    const chosenCat = productForm.category || productForm.package_type || 'pack';
    const foundCat = categoriesList.find((c) => c.id === chosenCat);
    const chosenCatLabel = productForm.category_label || (foundCat ? foundCat.label : chosenCat);

    const cleanGuideLinks = (productForm.guide_links || [])
      .map((item) => ({
        id: item.id,
        text: (item.text || '').trim(),
        url: (item.url || '').trim(),
      }))
      .filter((item) => item.text || item.url);

    const primaryUrl = cleanGuideLinks.find((l) => l.url)?.url || (productForm.guide_url || '').trim();
    const primaryText = cleanGuideLinks.find((l) => l.text)?.text || t('admCommExt.invDefaultGuideText');

    const finalImages = (productForm.product_images || []).filter((img) => typeof img === 'string' && img.trim().length > 0);
    const coverImg = (finalImages[0] || productForm.cover_image_url || '').trim();

    adminDataService.saveStoreProductItem({
      id: targetId,
      title: productForm.title.trim(),
      game_slug: productForm.game_slug.trim().toLowerCase(),
      game_name: productForm.game_name.trim(),
      package_type: chosenCat,
      category: chosenCat,
      category_label: chosenCatLabel,
      badge: (productForm.badge || '').trim(),
      original_price: originalPrice,
      discount_percent: discountPercent,
      current_price: calculatedPrice,
      stock_quantity: finalStock,
      created_at: editingProduct?.created_at || (editingProduct as any)?.createdAt || new Date().toISOString(),
      show_sold_count: productForm.show_sold_count,
      virtual_sold_count: Number(productForm.virtual_sold_count) || 0,
      description: productForm.description.trim(),
      guide_links: cleanGuideLinks,
      guide_url: primaryUrl,
      guide_text: primaryText,
      show_guide_link: productForm.show_guide_link,
      show_warranty: Boolean(productForm.show_warranty),
      warranty_text: (productForm.warranty_text || '').trim() || t('admCommExt.invDefaultWarrantyText'),
      cover_image_url: coverImg,
      game_icon_url: coverImg || undefined,
      product_images: finalImages.length > 0 ? finalImages : (coverImg ? [coverImg] : []),
      is_active: productForm.is_active,
      sale_mode: isEscalating ? 'escalating' : 'normal',
      escalating_base_price: isEscalating ? escalatingBase : null,
      escalating_step: isEscalating ? escalatingStep : null,
      escalating_max_price: isEscalating ? escalatingMax : null,
      first_purchase_enabled: firstPurchaseEnabled,
      first_purchase_price: firstPurchasePrice,
      first_purchase_max_price: firstPurchaseMaxPrice,
      product_type: productForm.product_type || 'digital',
      brand: (productForm.brand || '').trim(),
      origin: (productForm.origin || '').trim(),
      warranty_period: (productForm.warranty_period || '').trim(),
      shipping_fee: Number(productForm.shipping_fee) || 0,
      attributes: (editingProduct as any)?.attributes || [],
      variants: (editingProduct as any)?.variants || [],
    });

    onShowToast(
      t('admCommExt.commonSuccess'),
      editingProduct
        ? t('admCommExt.invProdUpdatedDesc', { title: productForm.title })
        : t('admCommExt.invProdCreatedDesc', { title: productForm.title }),
      'success'
    );
    setIsProductModalOpen(false);
    loadData();
  };

  // --- BATCH IMPORT (NHẬP KHO) HANDLERS ---
  const handleOpenBatchImport = (prod: StoreProduct) => {
    setSelectedProductForBatch(prod);
    setBatchPrice(prod.current_price);
    setBatchLines('');
    setIsBatchOpen(true);
  };

  const executeImportItems = (
    itemsToImport: Array<Omit<InventoryItem, 'id' | 'createdAt'>>,
    duplicateCount: number = 0
  ) => {
    if (!selectedProductForBatch || itemsToImport.length === 0) return;

    adminDataService.addInventoryItemsBulk(itemsToImport);

    // Update stock quantity on product accurately (B1: strict ID/SKU matching, no title fallback)
    const totalAvail = countProductInventoryByStatus(
      adminDataService.getInventory(),
      selectedProductForBatch,
      'AVAILABLE'
    );
    selectedProductForBatch.stock_quantity = isSellerOrManualProduct(selectedProductForBatch)
      ? Math.max(0, Number(selectedProductForBatch.stock_quantity ?? 0) || 0)
      : totalAvail;
    adminDataService.saveStoreProductItem(selectedProductForBatch);
    adminDataService.pushFullStateToKV();

    onShowToast(
      t('admCommExt.invImportOkTitle'),
      duplicateCount > 0
        ? t('admCommExt.invImportOkDupDesc', { count: itemsToImport.length, title: selectedProductForBatch.title, dupCount: duplicateCount, total: totalAvail })
        : t('admCommExt.invImportOkDesc', { count: itemsToImport.length, title: selectedProductForBatch.title, total: totalAvail }),
      'success'
    );
    setIsBatchOpen(false);
    setIsDuplicateModalOpen(false);
    setBatchLines('');
    setDuplicateItems([]);
    setPendingAllItems([]);
    setPendingUniqueItems([]);
    loadData();
  };

  const handleBatchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedProductForBatch) return;

    const lines = batchLines
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    if (lines.length === 0) {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.invBatchMinLineErr'), 'error');
      return;
    }

    const existingCodesSet = new Set(
      adminDataService.getInventory().map((i) => i.codeValue?.trim().toLowerCase())
    );
    const seenInBatchSet = new Set<string>();

    const allItems: Array<Omit<InventoryItem, 'id' | 'createdAt'>> = [];
    const uniqueItems: Array<Omit<InventoryItem, 'id' | 'createdAt'>> = [];
    const detectedDuplicates: DuplicateCodeItem[] = [];

    for (const line of lines) {
      const parts = line.split(/[|,\t]+/).map((p) => p.trim());
      const code = parts[0];
      const serial = parts[1] || undefined;
      if (code) {
        const lowerCode = code.toLowerCase();
        const itemObj: Omit<InventoryItem, 'id' | 'createdAt'> = {
          sku: selectedProductForBatch.id,
          productName: selectedProductForBatch.title,
          codeValue: code,
          serial: serial,
          price: batchPrice,
          status: 'AVAILABLE',
        };

        allItems.push(itemObj);

        if (existingCodesSet.has(lowerCode)) {
          detectedDuplicates.push({
            code,
            serial,
            reason: 'ALREADY_IN_INVENTORY',
            reasonText: t('admCommExt.invDupAlreadyInVault'),
          });
        } else if (seenInBatchSet.has(lowerCode)) {
          detectedDuplicates.push({
            code,
            serial,
            reason: 'DUPLICATE_IN_INPUT',
            reasonText: t('admCommExt.invDupInInput'),
          });
        } else {
          seenInBatchSet.add(lowerCode);
          uniqueItems.push(itemObj);
        }
      }
    }

    if (allItems.length === 0) {
      onShowToast(t('admCommExt.commonError'), t('admCommExt.invBatchNoValidErr'), 'error');
      return;
    }

    // Nếu phát hiện có mã trùng -> Hiển thị modal cảnh báo hỏi xác nhận
    if (detectedDuplicates.length > 0) {
      setDuplicateItems(detectedDuplicates);
      setPendingAllItems(allItems);
      setPendingUniqueItems(uniqueItems);
      setIsDuplicateModalOpen(true);
      return;
    }

    // Không có mã trùng -> nạp thẳng vào kho
    executeImportItems(allItems, 0);
  };

  const handleConfirmImportAll = () => {
    executeImportItems(pendingAllItems, duplicateItems.length);
  };

  const handleConfirmImportUniqueOnly = () => {
    if (!selectedProductForBatch) return;
    executeImportItems(pendingUniqueItems, 0);
  };

  // --- KHO CHI TIẾT ---
  const handleOpenDetail = (prod: StoreProduct) => {
    setDetailProduct(prod);
    setSelectedDetailIds([]);
    setIsDetailOpen(true);
  };

  const handleDeleteProductConfirm = () => {
    if (!deletingProduct) return;
    adminDataService.deleteStoreProduct(deletingProduct.id);
    onShowToast(t('admCommExt.invDeletedTitle'), t('admCommExt.invDeletedProdDesc', { title: deletingProduct.title }), 'info');
    setDeletingProduct(null);
    loadData();
  };

  const handleDeleteInventoryConfirm = () => {
    if (!deletingInventoryItem) return;
    adminDataService.deleteInventoryItem(deletingInventoryItem.id);

    // Sync product stock quantity strictly by ID/SKU (B1: no title fallback)
    const targetProd = storeProducts.find((p) => matchesInventoryItemToProduct(deletingInventoryItem, p));
    if (targetProd && !isSellerOrManualProduct(targetProd)) {
      const remainingCount = countProductInventoryByStatus(adminDataService.getInventory(), targetProd, 'AVAILABLE');
      targetProd.stock_quantity = remainingCount;
      adminDataService.saveStoreProductItem(targetProd);
    }

    onShowToast(t('admCommExt.invDeletedCodeTitle'), t('admCommExt.invDeletedCodeDesc'), 'info');
    setDeletingInventoryItem(null);
    loadData();
  };

  const handleBulkDeleteDetailConfirm = () => {
    if (selectedDetailIds.length === 0 || !detailProduct) return;
    const count = adminDataService.deleteInventoryItemsBulk(selectedDetailIds);

    if (!isSellerOrManualProduct(detailProduct)) {
      const remainingCount = countProductInventoryByStatus(adminDataService.getInventory(), detailProduct, 'AVAILABLE');
      detailProduct.stock_quantity = remainingCount;
      adminDataService.saveStoreProductItem(detailProduct);
    }

    onShowToast(t('admCommExt.invBulkDeletedTitle'), t('admCommExt.invBulkDeletedDesc', { count, title: detailProduct.title }), 'success');
    setSelectedDetailIds([]);
    setIsBulkDeleteDetailOpen(false);
    loadData();
  };

  // Toggle Hết Hàng / Còn Hàng
  const handleToggleStock = (prod: StoreProduct) => {
    const res = adminDataService.toggleProductStock(prod.id, 'store');
    if (res.success) {
      onShowToast(
        res.isNowInStock ? t('admCommExt.invRestockedTitle') : t('admCommExt.invOutStockTitle'),
        res.isNowInStock
          ? t('admCommExt.invRestockedDesc', { title: prod.title, count: res.count })
          : t('admCommExt.invOutStockDesc', { title: prod.title }),
        res.isNowInStock ? 'success' : 'info'
      );
      loadData();
    }
  };

  // Filter & Search with smart Vietnamese matching
  const filteredProducts = storeProducts.filter((p) => {
    if (selectedGameFilter !== 'ALL' && p.game_slug !== selectedGameFilter) return false;
    if (categoryFilter !== 'ALL') {
      const target = categoryFilter.toLowerCase().trim();
      const pType = (p.package_type || '').toLowerCase().trim();
      const pCat = (p.category || '').toLowerCase().trim();
      const pCatLabel = (p.category_label || '').toLowerCase().trim();
      if (pType !== target && pCat !== target && pCatLabel !== target) return false;
    }
    if (!searchQuery.trim()) return true;
    return smartVietnameseMatch(
      [p.title, p.game_name, p.game_slug, p.description, p.package_type, p.category, p.category_label, p.badge],
      searchQuery
    );
  }).sort((a, b) => {
    if (sortFilter === 'PRICE_ASC') return a.current_price - b.current_price;
    if (sortFilter === 'PRICE_DESC') return b.current_price - a.current_price;
    if (sortFilter === 'STOCK') return (b.stock_quantity || 0) - (a.stock_quantity || 0);
    return 0; // NEWEST default
  });

  const stockBreakdown = computeInventoryScopeBreakdown(storeProducts as any[], inventory);
  const totalSoldAllCodes = stockBreakdown.platformSoldCodes + stockBreakdown.sellerAutoVaultSoldCodes;

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* P2.1 Dedicated Inventory Sync Status Strip (Strictly separate from Dashboard KPI lastSyncedAt) */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        {inventorySyncError ? (
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-amber-700 dark:text-amber-300">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              {t('admCommExt.invSyncErrStrip', { error: inventorySyncError })}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
            <span
              className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300"
              title={t('admCommExt.invSnapshotTitle')}
            >
              {t('admCommExt.invSnapshotBadge')}
            </span>
            <span>
              {t('admCommExt.invLastSyncedPrefix')}{' '}
              <strong className="font-mono">
                {lastInventoryLoadedAt
                  ? new Date(lastInventoryLoadedAt).toLocaleTimeString(localeTag)
                  : '—'}
              </strong>
            </span>
          </div>
        )}
        <button
          type="button"
          disabled={isRefreshingInventory}
          onClick={() => void handleRefreshInventory()}
          className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 cursor-pointer"
        >
          <RefreshCw className={`h-3 w-3 ${isRefreshingInventory ? 'animate-spin' : ''}`} />
          <span>
            {isRefreshingInventory
              ? t('admCommExt.invSyncingBtn')
              : t('admCommExt.invSyncBtn')}
          </span>
        </button>
      </div>

      {/* Top Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>{t('admCommExt.invHeaderTitle')}</span>
              <span className="text-xs bg-violet-50 text-violet-600 px-2 py-0.5 rounded-full dark:bg-violet-950/50 dark:text-violet-300 font-mono tabular-nums">
                {t('admCommExt.invPacksBadge', { count: storeProducts.length })}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('admCommExt.invHeaderSub')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Game Filter — Lightweight filterable combobox instead of 593-option native select */}
            <div className="relative min-w-[210px] max-w-[260px]">
              <SearchableGameSelect
                games={games}
                selectedGameSlug={selectedGameFilter === 'ALL' ? '' : selectedGameFilter}
                onSelectGame={(g) => setSelectedGameFilter(g?.slug || 'ALL')}
                label=""
                allowClear
                placeholder={t('admCommExt.invAllGamesCount', { count: games.length })}
                clearLabel={t('admCommExt.invAllGamesCount', { count: games.length })}
              />
            </div>

            {/* Search */}
            <div className="relative min-w-[200px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label={t('admCommExt.invSearchAria')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('admCommExt.invSearchPlaceholder')}
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-1.5 text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-0.5"
                  aria-label={t('admCommExt.invClearSearch')}
                  title={t('admCommExt.invClearSearch')}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Sort */}
            <select
              aria-label={t('admCommExt.invSortAria')}
              value={sortFilter}
              onChange={(e) => setSortFilter(e.target.value as any)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <option value="NEWEST">{t('admCommExt.invSortNewest')}</option>
              <option value="PRICE_ASC">{t('admCommExt.invSortPriceAsc')}</option>
              <option value="PRICE_DESC">{t('admCommExt.invSortPriceDesc')}</option>
              <option value="STOCK">{t('admCommExt.invSortStock')}</option>
            </select>

            {/* BỘ LỌC HIỂN THỊ CỘT TRỰC QUAN (ĐÃ BÁN, HÀNG CÒN, SỐ ẢO) */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 px-1 uppercase tracking-wider">{t('admCommExt.invDisplayLabel')}</span>
              {/* Nút 1: Đã bán */}
              <button
                type="button"
                onClick={async () => {
                  const next = !showAdminSold;
                  setShowAdminSold(next);
                  localStorage.setItem('pine_admin_show_sold_store', String(next));
                  localStorage.setItem('pine_store_global_show_sold', String(next));
                  window.dispatchEvent(new CustomEvent('pine_store_settings_updated', { detail: { showSold: next } }));
                  window.dispatchEvent(new Event('pine_sold_count_updated'));
                  try {
                    await adminDataService.pushFullStateToKV(true);
                  } catch (e) {}
                  onShowToast(
                    t('admCommExt.invDisplayConfigTitle'),
                    next ? t('admCommExt.invDisplaySoldOnDesc') : t('admCommExt.invDisplaySoldOffDesc'),
                    'success'
                  );
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  showAdminSold
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                }`}
                title={showAdminSold ? t('admCommExt.invToggleSoldHideTitle') : t('admCommExt.invToggleSoldShowTitle')}
              >
                {showAdminSold ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>{t('admCommExt.invToggleSold')}</span>
              </button>

              {/* Nút 2: Hàng còn */}
              <button
                type="button"
                onClick={() => {
                  const next = !showAdminStock;
                  setShowAdminStock(next);
                  localStorage.setItem('pine_admin_show_stock_store', String(next));
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  showAdminStock
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                }`}
                title={showAdminStock ? t('admCommExt.invToggleStockHideTitle') : t('admCommExt.invToggleStockShowTitle')}
              >
                {showAdminStock ? <Boxes className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>{t('admCommExt.invToggleStock')}</span>
              </button>

              {/* Nút 3: Số ảo Web (Chỉ hiện trong chế độ Dev nội bộ — ẩn ở Production theo D5) */}
              {Boolean((import.meta as any).env?.DEV) && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !showVirtualStats;
                    setShowVirtualStats(next);
                    localStorage.setItem('pine_admin_show_virtual_stats', String(next));
                  }}
                  className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                    showVirtualStats
                      ? 'bg-purple-600 text-white shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                  }`}
                  title={showVirtualStats ? t('admCommExt.invToggleVirtualHideTitle') : t('admCommExt.invToggleVirtualShowTitle')}
                >
                  {showVirtualStats ? <Sparkles className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  <span>{t('admCommExt.invToggleVirtual')}</span>
                </button>
              )}
            </div>

            {/* VIEW MODE TOGGLE (NHÓM THEO GAME VS TẤT CẢ GÓI LẺ) */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setViewMode('grouped');
                  localStorage.setItem('pine_admin_store_view_mode', 'grouped');
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'grouped'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={t('admCommExt.invViewGroupedTitle')}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{t('admCommExt.invViewGrouped')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('flat');
                  localStorage.setItem('pine_admin_store_view_mode', 'flat');
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'flat'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={t('admCommExt.invViewFlatTitle')}
              >
                <Tag className="h-3.5 w-3.5" />
                <span>{t('admCommExt.invViewFlat')}</span>
              </button>
            </div>

            {/* Create Category Button */}
            <button
              onClick={() => setIsCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 px-3.5 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 shadow-sm cursor-pointer transition-colors"
              title={t('admCommExt.invCreateCatTitle')}
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t('admCommExt.invCreateCatBtn')}</span>
            </button>

            {/* Create Product Button */}
            <button
              onClick={handleOpenCreateProduct}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2 text-xs font-bold text-white shadow hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t('admCommExt.invCreatePackBtn')}</span>
            </button>
          </div>
        </div>

        {/* Category Tabs Filter */}
        <div className="mt-4 flex items-center gap-1.5 overflow-x-auto scrollbar-none border-b border-slate-100 pb-3 dark:border-slate-800">
          <button
            onClick={() => setCategoryFilter('ALL')}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
              categoryFilter === 'ALL'
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
            }`}
          >
            <Boxes className="w-3.5 h-3.5" />
            <span>{t('admCommExt.invAllPacksTab')}</span>
          </button>

          {(() => {
            const seenLabels = new Set<string>();
            return categoriesList.filter((cat) => {
              const norm = String(cat?.label || cat?.id || '').trim().toLowerCase();
              if (!norm || seenLabels.has(norm)) return false;
              seenLabels.add(norm);
              return true;
            });
          })().map((cat) => {
            const isCurrent = categoryFilter === cat.id;
            return (
              <button
                key={cat.id}
                onClick={() => setCategoryFilter(cat.id)}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isCurrent
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 hover:bg-slate-200 text-slate-600 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-300'
                }`}
              >
                <span>{cat.icon || '📦'}</span>
                <span>{cat.label}</span>
              </button>
            );
          })}

          <button
            onClick={() => setIsCategoryModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 transition-all cursor-pointer shadow-sm ml-1"
            title={t('admCommExt.invAddCatTitle')}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('admCommExt.invAddBtn')}</span>
          </button>
        </div>

        {/* Mini KPI Bar (P2.1: Strictly separate Platform Vault vs Seller AUTO_VAULT vs Manual/Physical Units) */}
        <div className="mt-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {t('admCommExt.invKpiTotalPacks')}
            </span>
            <strong className="text-slate-800 dark:text-slate-200 font-mono text-sm">
              {stockBreakdown.totalPackages}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {t('admCommExt.invKpiPlatformSellerSplit', { platform: stockBreakdown.platformPackageCount, seller: stockBreakdown.sellerAutoVaultPackageCount })}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {t('admCommExt.invKpiPlatformAvail')}
            </span>
            <strong className="text-emerald-600 dark:text-emerald-400 font-mono text-sm">
              {t('admCommExt.invCodesCount', { count: stockBreakdown.platformAvailableCodes })}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {t('admCommExt.invKpiScopePlatform')}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/40">
            <span className="text-slate-400 block text-[11px]">
              {t('admCommExt.invKpiSellerAvail')}
            </span>
            <strong className="text-teal-600 dark:text-teal-400 font-mono text-sm">
              {t('admCommExt.invCodesCount', { count: stockBreakdown.sellerAutoVaultAvailableCodes })}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {t('admCommExt.invKpiScopeSeller')}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {t('admCommExt.invKpiManualUnits')}
            </span>
            <strong className="text-amber-600 dark:text-amber-400 font-mono text-sm">
              {t('admCommExt.invUnitsCount', { count: stockBreakdown.manualOrPhysicalUnits })}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {t('admCommExt.invKpiScopeManual')}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800 col-span-2 md:col-span-1">
            <span className="text-slate-400 block text-[11px]">
              {t('admCommExt.invKpiSoldTotal')}
            </span>
            <strong className="text-indigo-600 dark:text-indigo-400 font-mono text-sm">
              {t('admCommExt.invCodesCount', { count: totalSoldAllCodes })}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {t('admCommExt.invKpiPlatformSellerSplit', { platform: stockBreakdown.platformSoldCodes, seller: stockBreakdown.sellerAutoVaultSoldCodes })}
            </span>
          </div>
        </div>
      </div>

      {/* Product Cards Grid (Matching Screenshot 2) */}
      {viewMode === 'grouped' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groupStoreProductsByGame(filteredProducts).map((parentProd) => {
            const pkgs = getProductPackages(parentProd);
            const groupProducts = pkgs.map((pkg) => storeProducts.find((p) => p.id === pkg.id) || { ...parentProd, id: pkg.id });
            const groupAvailableStock = computeGroupAvailableStock(groupProducts, inventory);
            const groupSoldStock = computeGroupSoldCodeCount(groupProducts, inventory);

            const minPrice = Math.min(...pkgs.map((p) => p.price));

            return (
              <div
                key={parentProd.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-sm hover:border-indigo-500/50 transition-all flex flex-col justify-between space-y-3 group"
              >
                <div>
                  {/* Header Badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        🎮 {parentProd.game_name}
                      </span>
                      {parentProd.badge && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          {parentProd.badge}
                        </span>
                      )}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono">
                        {t('admCommExt.invSubPacksCount', { count: pkgs.length })}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        groupAvailableStock > 0
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      {groupAvailableStock > 0 ? t('admCommExt.invStatusOnSale') : t('admCommExt.invStatusSoldOut')}
                    </span>
                  </div>

                  {/* Body Content */}
                  <div className="mt-3 flex items-start gap-3">
                    <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                      <img
                        src={(parentProd.cover_image_url && !parentProd.cover_image_url.startsWith('/game_icons/')) ? parentProd.cover_image_url : (parentProd.game_icon_url && !parentProd.game_icon_url.startsWith('/game_icons/')) ? parentProd.game_icon_url : '/package-placeholder.svg'}
                        alt={parentProd.game_name}
                        className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          target.onerror = null;
                          target.src = '/package-placeholder.svg';
                        }}
                      />
                    </div>

                    <div className="flex-1 min-w-0">
                      <h4 className="font-bold text-sm text-slate-900 dark:text-white line-clamp-1">
                        {parentProd.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                        {parentProd.description || t('admCommExt.invGroupDescFallback')}
                      </p>
                    </div>
                  </div>

                  {/* Overview Price & Stock */}
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] text-slate-400 font-medium">{t('admCommExt.invPriceFrom')}</span>
                        <span className="font-mono text-base font-black text-amber-500 dark:text-amber-400">
                          {formatCurrencyVND(minPrice, language)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-indigo-500 font-mono">
                        {t('admCommExt.invEquivLabel', { amount: formatCore(minPrice, language) })}
                      </span>
                    </div>

                    <div className="text-right space-y-0.5 font-mono text-[11px]">
                      {showAdminStock && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admCommExt.invTotalStockPrefix')} </span>
                          <strong className={`text-xs ${groupAvailableStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {groupAvailableStock > 0 ? t('admCommExt.invCodesCount', { count: groupAvailableStock }) : t('admCommExt.prodOutOfStock')}
                          </strong>
                        </div>
                      )}
                      {showAdminSold && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admCommExt.invTotalSoldPrefix')} </span>
                          <strong className="text-slate-700 dark:text-slate-300 text-xs">{groupSoldStock}</strong>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Variants / Packages Table */}
                  <div className="mt-3 pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-600 dark:text-slate-300">
                      <span className="flex items-center gap-1.5">
                        <Layers className="w-3.5 h-3.5 text-indigo-500" />
                        <span>{t('admCommExt.invSubPacksHeading', { count: pkgs.length })}</span>
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                      {pkgs.map((pkg) => {
                        const originalProd = storeProducts.find((p) => p.id === pkg.id) || parentProd;
                        const subStock = resolveProductDisplayStock(originalProd, inventory);

                        return (
                          <div
                            key={pkg.id}
                            className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span className="font-bold text-slate-900 dark:text-white truncate">
                                  {pkg.name}
                                </span>
                                {pkg.badge && (
                                  <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                                    {pkg.badge}
                                  </span>
                                )}
                                <span
                                  className={`text-[9px] font-bold font-mono px-1.5 py-0.2 rounded ${
                                    subStock > 0
                                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                      : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400'
                                  }`}
                                >
                                  {subStock > 0 ? t('admCommExt.prodStockCount', { count: subStock }) : t('admCommExt.invNoCodes')}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 mt-0.5 font-mono text-[11px]">
                                <span className="font-bold text-amber-600 dark:text-amber-400">
                                  {formatCurrencyVND(pkg.price, language)}
                                </span>
                                <span className="text-slate-400">({formatCore(pkg.price, language)})</span>
                              </div>
                            </div>

                            {/* Action Buttons for Sub Package */}
                            <div className="flex items-center gap-1 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleOpenBatchImport(originalProd)}
                                className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-300 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                title={t('admCommExt.invImportSubTitle')}
                              >
                                <Upload className="w-2.5 h-2.5" />
                                <span>{t('admCommExt.invImportShortBtn')}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenDetail(originalProd)}
                                className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:hover:bg-teal-900/50 dark:text-teal-300 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                title={t('admCommExt.invViewVaultTitle')}
                              >
                                <Boxes className="w-2.5 h-2.5" />
                                <span>{t('admCommExt.invVaultShortBtn')}</span>
                              </button>

                              {isDevMode && (
                                <button
                                  type="button"
                                  onClick={() => setFomoAdjustProduct(originalProd)}
                                  className="px-1.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-0.5 border border-amber-500/20"
                                  title={t('admCommExt.invFomoSubTitle')}
                                >
                                  <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                                  <span>{t('admCommExt.invVirtualShort')}</span>
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => handleToggleStock(originalProd)}
                                className={`px-1.5 py-1 rounded-lg text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-0.5 ${
                                  subStock > 0
                                    ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400'
                                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400'
                                }`}
                                title={subStock > 0 ? t('admCommExt.invMarkSoldOutTitle') : t('admCommExt.invMarkInStockTitle')}
                              >
                                {subStock > 0 ? <Ban className="w-2.5 h-2.5" /> : <CheckCircle2 className="w-2.5 h-2.5" />}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditProduct(originalProd)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-200 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title={t('admCommExt.invEditPackTitle')}
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                                <span>{t('admCommExt.commonEdit')}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeletingProduct(originalProd)}
                                className="px-1.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 text-[10px] font-bold transition-colors cursor-pointer"
                                title={t('admCommExt.invDeletePackTitle')}
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {filteredProducts.map((prod) => {
          const displayStock = resolveProductDisplayStock(prod, inventory);

          return (
            <div
              key={prod.id}
              className="rounded-xl border border-slate-200 bg-white p-3.5 sm:p-4 dark:border-slate-800 dark:bg-slate-900 shadow-xs hover:border-indigo-500/50 transition-all flex flex-col justify-between space-y-2.5 group"
            >
              <div>
                {/* Header Badge */}
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-1.5">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                      🎮 {prod.game_name}
                    </span>
                    {prod.show_guide_link !== false && (() => {
                      const count = (Array.isArray(prod.guide_links) && prod.guide_links.length > 0)
                        ? prod.guide_links.filter((l) => l && (l.url?.trim() || l.text?.trim())).length
                        : (prod.guide_url?.trim() ? 1 : 0);
                      if (count === 0) return null;
                      return (
                        <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800" title={t('admCommExt.invGuideLinksCountTitle', { count })}>
                          <Link2 className="w-2.5 h-2.5" />
                          {count > 1 ? t('admCommExt.invGuideCountBadge', { count }) : t('admCommExt.invHasGuideBadge')}
                        </span>
                      );
                    })()}
                  </div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    displayStock > 0
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {displayStock > 0 ? t('admCommExt.invStatusOnSale') : t('admCommExt.invStatusSoldOut')}
                  </span>
                </div>

                {/* Body Content */}
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="h-11 w-11 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                    <img
                      src={(prod.cover_image_url && !prod.cover_image_url.startsWith('/game_icons/')) ? prod.cover_image_url : (prod.game_icon_url && !prod.game_icon_url.startsWith('/game_icons/')) ? prod.game_icon_url : '/package-placeholder.svg'}
                      alt={prod.title}
                      className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                      onError={(e) => {
                        const target = e.target as HTMLImageElement;
                        target.onerror = null;
                        target.src = '/package-placeholder.svg';
                      }}
                    />
                  </div>

                  <div className="flex-1 min-w-0">
                    <h4 className="font-bold text-xs text-slate-900 dark:text-white truncate">
                      {prod.title}
                    </h4>
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5 leading-snug">
                      {prod.description || t('admCommExt.invFlatDescFallback')}
                    </p>
                  </div>
                </div>

                {/* Price & Stock Display */}
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="font-mono text-sm font-black text-amber-500 dark:text-amber-400">
                        {formatCurrencyVND(prod.sale_mode === 'escalating' ? (prod.escalating_current_price ?? prod.current_price) : prod.current_price, language)}
                      </span>
                      {prod.sale_mode === 'escalating' ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500 border border-amber-500/40 inline-flex items-center gap-0.5">
                          <Zap className="w-2.5 h-2.5" />
                          {t('admCommExt.invEscStepPerOrder', { step: formatCore(prod.escalating_step || 0, language) })}
                        </span>
                      ) : (
                        prod.original_price > prod.current_price && (
                          <>
                            <span className="font-mono text-[10px] text-slate-400 line-through">
                              {formatCurrencyVND(prod.original_price, language)}
                            </span>
                            <span className="text-[9px] font-bold text-rose-500">
                              -{prod.discount_percent}%
                            </span>
                          </>
                        )
                      )}
                    </div>
                    <span className="text-[9px] font-bold text-indigo-500 font-mono">
                      {t('admCommExt.invEquivLabel', { amount: formatCore(prod.sale_mode === 'escalating' ? (prod.escalating_current_price ?? prod.current_price) : prod.current_price, language) })}
                    </span>
                  </div>

                  <div className="text-right space-y-0.5">
                    {/* Tầng 1: Kho Thật */}
                    <div className="text-[11px] font-mono">
                      {showAdminStock && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admCommExt.invStockPrefix')} </span>
                          <strong className={`text-xs ${displayStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {displayStock > 0 ? t('admCommExt.invCodesCount', { count: displayStock }) : t('admCommExt.prodOutOfStock')}
                          </strong>
                        </>
                      )}
                      {showAdminStock && showAdminSold && <span className="text-slate-400 font-sans text-[10px] ml-1">| </span>}
                      {showAdminSold && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admCommExt.invSoldPrefix')} </span>
                          <strong className="text-slate-700 dark:text-slate-300 text-xs">{prod.sold_count || 0}</strong>
                        </>
                      )}
                      {!showAdminStock && !showAdminSold && (
                        <span className="text-[10px] text-slate-400 italic">{t('admCommExt.invHiddenStockSold')}</span>
                      )}
                    </div>

                    {/* Tầng 2: Web FOMO (Chỉ hiện khi bật công tắc Hiện Số Ảo ở chế độ DEV) */}
                    {isDevMode && showVirtualStats && (() => {
                      const webStock = marketingService.getDisplayStock(prod.id, displayStock);
                      const webSold = marketingService.getSoldDisplay(prod);
                      const isStockFomoDiff = webStock !== displayStock;
                      const isSoldFomoDiff = webSold !== (prod.sold_count || 0);

                      return (
                        <div className="flex items-center justify-end gap-1 font-mono text-[10px] bg-slate-50 dark:bg-slate-800/60 px-1.5 py-0.5 rounded-md border border-slate-200/60 dark:border-slate-700/60">
                          <span className="text-amber-500 font-sans text-[9px] font-bold flex items-center gap-0.5">
                            <Sparkles className="w-2.5 h-2.5" />
                            Web:
                          </span>
                          {showAdminStock && (
                            <span className={`font-bold ${webStock > 0 ? 'text-indigo-600 dark:text-indigo-400' : 'text-rose-500'}`}>
                              {t('admCommExt.invWebStockShort', { count: webStock })}
                            </span>
                          )}
                          {showAdminStock && showAdminSold && <span className="text-slate-300 dark:text-slate-600">|</span>}
                          {showAdminSold && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">
                              {t('admCommExt.invWebSoldShort', { count: webSold })}
                            </span>
                          )}
                          {(isStockFomoDiff || isSoldFomoDiff) && (
                            <span className="inline-flex items-center px-1 rounded text-[8px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20" title={t('admCommExt.invHasVirtualFomoTitle')}>
                              {t('admCommExt.invVirtualShort')}
                            </span>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>

              {/* Action Buttons Row */}
              <div className="pt-2 flex items-center justify-between gap-1.5 border-t border-slate-100 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1">
                  <button
                    onClick={() => handleOpenBatchImport(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <Upload className="h-3 w-3 text-indigo-600 dark:text-indigo-400" />
                    <span>{t('admCommExt.invImportBtn')}</span>
                  </button>

                  <button
                    onClick={() => handleOpenDetail(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <Boxes className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                    <span>{t('admCommExt.invDetailBtn')}</span>
                  </button>

                  {/* NÚT CHỈNH SỐ ẢO (DEV-ONLY in Production) */}
                  {isDevMode && (
                    <button
                      type="button"
                      onClick={() => setFomoAdjustProduct(prod)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold transition-colors cursor-pointer border border-amber-500/25 shadow-xs"
                      title={t('admCommExt.invFomoBtnTitle')}
                    >
                      <Sparkles className="h-3 w-3 text-amber-500" />
                      <span>{t('admCommExt.invFomoBtn')}</span>
                    </button>
                  )}

                  {/* Nút Chọn Hết Hàng / Còn Hàng */}
                  <button
                    type="button"
                    onClick={() => handleToggleStock(prod)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      displayStock > 0
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50'
                    }`}
                    title={displayStock > 0 ? t('admCommExt.invClickSoldOutTitle') : t('admCommExt.invClickInStockTitle')}
                  >
                    {displayStock > 0 ? (
                      <>
                        <Ban className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                        <span>{t('admCommExt.prodOutOfStock')}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        <span>{t('admCommExt.invInStockBtn')}</span>
                      </>
                    )}
                  </button>

                  {/* Nút Nâng Giá: Lịch sử & Đặt lại */}
                  {prod.sale_mode === 'escalating' && (
                    <>
                      <button
                        type="button"
                        onClick={() => handleOpenHistoryModal(prod)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold transition-colors cursor-pointer border border-indigo-500/25"
                        title={t('admCommExt.invHistoryBtnTitle')}
                      >
                        <History className="h-3 w-3 text-indigo-500" />
                        <span>{t('admCommExt.invHistoryBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenResetModal(prod)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition-colors cursor-pointer border border-rose-500/25"
                        title={t('admCommExt.invResetBtnTitle')}
                      >
                        <RotateCcw className="h-3 w-3 text-rose-500" />
                        <span>{t('admCommExt.invResetBtn')}</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleOpenEditProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title={t('admCommExt.invEditCodePackTitle')}
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>{t('admCommExt.commonEdit')}</span>
                  </button>
                  <button
                    onClick={() => setDeletingProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title={t('admCommExt.invDeleteCodePackTitle')}
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t('admCommExt.commonDelete')}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}

      {/* CREATE / EDIT PRODUCT MODAL (WITH COMPRESSED IMAGE UPLOAD) */}
      <FormModal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        title={editingProduct ? t('admCommExt.invModalEditTitle') : t('admCommExt.invModalCreateTitle')}
        subtitle={t('admCommExt.invModalSubtitle')}
        maxWidth="lg"
      >
        <form onSubmit={handleProductSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <SearchableGameSelect
                games={games}
                selectedGameSlug={productForm.game_slug}
                onSelectGame={(g) => {
                  setProductForm((p) => ({
                    ...p,
                    game_slug: g.slug,
                    game_name: g.name,
                    cover_image_url: g.icon_url || p.cover_image_url,
                  }));
                }}
                label={t('admCommExt.invFieldGameLabel')}
                required
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.invFieldTitleLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={productForm.title}
                onChange={(e) => setProductForm((p) => ({ ...p, title: e.target.value }))}
                placeholder={t('admCommExt.invFieldTitlePlaceholder')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* Cấu Hình Đa Ngành & Loại Hàng (Universal Product Schema) */}
          <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-slate-800/60 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                <Boxes className="w-3.5 h-3.5" />
                <span>{t('admCommExt.invFieldTypeHeading')}</span>
              </span>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name="product_type"
                    checked={productForm.product_type === 'physical'}
                    onChange={() => setProductForm((p) => ({ ...p, product_type: 'physical' }))}
                    className="text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{t('admCommExt.invRadioPhysical')}</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name="product_type"
                    checked={productForm.product_type !== 'physical'}
                    onChange={() => setProductForm((p) => ({ ...p, product_type: 'digital' }))}
                    className="text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">{t('admCommExt.invRadioDigital')}</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admCommExt.invFieldBrandLabel')}</label>
                <input
                  type="text"
                  value={productForm.brand || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, brand: e.target.value }))}
                  placeholder={t('admCommExt.invFieldBrandPlaceholder')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admCommExt.invFieldOriginLabel')}</label>
                <input
                  type="text"
                  value={productForm.origin || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, origin: e.target.value }))}
                  placeholder={t('admCommExt.invFieldOriginPlaceholder')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admCommExt.invFieldWarrantyPeriodLabel')}</label>
                <input
                  type="text"
                  value={productForm.warranty_period || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, warranty_period: e.target.value }))}
                  placeholder={t('admCommExt.invFieldWarrantyPeriodPlaceholder')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admCommExt.invFieldCatLabel')} <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="text-[11px] text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 font-semibold cursor-pointer"
                >
                  {t('admCommExt.invCreateCatInlineBtn')}
                </button>
              </div>
              <select
                value={productForm.category || productForm.package_type || 'pack'}
                onChange={(e) => handleFormCategoryChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer"
              >
                {categoriesList.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.icon || '📦'} {c.label} ({c.id})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                {t('admCommExt.invFieldBadgeLabel')}
              </label>
              <input
                type="text"
                value={productForm.badge || ''}
                onChange={(e) => setProductForm((p) => ({ ...p, badge: e.target.value }))}
                placeholder={t('admCommExt.invFieldBadgePlaceholder')}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* 1. Thiết Lập Giá Bán Tiêu Chuẩn */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.invFieldOrigPriceLabel')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="number"
                min={0}
                required
                value={productForm.original_price === 0 ? '' : productForm.original_price}
                onChange={(e) => {
                  const val = e.target.value === '' ? 0 : Number(e.target.value);
                  const disc = productForm.discount_percent || 0;
                  setProductForm((p) => ({
                    ...p,
                    original_price: val,
                    current_price: disc > 0 ? Math.round(val * (1 - disc / 100)) : val,
                  }));
                }}
                placeholder={t('admCommExt.invFieldOrigPricePlaceholder')}
                className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.invFieldDiscountLabel')}
              </label>
              <input
                type="number"
                min={0}
                max={100}
                value={productForm.discount_percent === 0 ? '' : productForm.discount_percent}
                onChange={(e) => {
                  const disc = e.target.value === '' ? 0 : Math.min(100, Math.max(0, Number(e.target.value)));
                  const orig = productForm.original_price || 0;
                  setProductForm((p) => ({
                    ...p,
                    discount_percent: disc,
                    current_price: disc > 0 ? Math.round(orig * (1 - disc / 100)) : orig,
                  }));
                }}
                placeholder="0"
                className="mt-1 w-full font-mono rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-2.5 text-xs flex items-center justify-between border border-slate-200/60 dark:border-slate-700/60">
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">{t('admCommExt.invFinalListedPriceLabel')}</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
              {formatCurrencyVND(
                productForm.discount_percent > 0
                  ? Math.round((productForm.original_price || 0) * (1 - (productForm.discount_percent || 0) / 100))
                  : (productForm.original_price || 0),
                language
              )}
            </span>
          </div>

          {/* 2. Mục Cấu Hình Riêng: Ưu Đãi Mua Lần Đầu (First Purchase Offer) */}
          <div className="p-3.5 rounded-2xl bg-purple-500/5 dark:bg-purple-950/20 border border-purple-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-purple-500/20 text-purple-600 dark:text-purple-400 flex items-center justify-center">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {t('admCommExt.invFirstOfferTitle')}
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {t('admCommExt.invFirstOfferSub')}
                  </p>
                </div>
              </div>

              {/* Công tắc Bật/Tắt Ưu Đãi Lần Đầu */}
              <button
                type="button"
                onClick={() => {
                  const nextVal = !productForm.first_purchase_enabled;
                  setProductForm((p) => ({
                    ...p,
                    first_purchase_enabled: nextVal,
                    // Nếu bật Ưu đãi lần đầu thì tự động tắt Nâng Giá
                    sale_mode: nextVal ? 'normal' : p.sale_mode,
                  }));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                  productForm.first_purchase_enabled
                    ? 'bg-purple-600 text-white border-purple-600 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700 hover:border-purple-400'
                }`}
              >
                {productForm.first_purchase_enabled ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>{t('admCommExt.invToggleOn')}</span>
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>{t('admCommExt.invToggleOff')}</span>
                  </>
                )}
              </button>
            </div>

            {productForm.first_purchase_enabled ? (
              <div className="space-y-2.5 pt-1">
                {productForm.sale_mode === 'escalating' && (
                  <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/30 text-[11px] text-purple-600 dark:text-purple-400 flex items-center gap-1.5 font-medium">
                    <Sparkles className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                    <span>{t('admCommExt.invEscAutoOffNote')}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admCommExt.invFirstPriceLabel')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={productForm.first_purchase_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, first_purchase_price: val }));
                      }}
                      placeholder={t('admCommExt.invFirstPricePlaceholder')}
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {t('admCommExt.invFirstPriceHint')}
                    </span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admCommExt.invFirstCapLabel')}
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={productForm.first_purchase_max_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, first_purchase_max_price: val }));
                      }}
                      placeholder={t('admCommExt.invFirstCapPlaceholder')}
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      {t('admCommExt.invFirstCapHint')}
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/50 text-[11px] text-slate-500 dark:text-slate-400">
                {t('admCommExt.invFirstOfferDisabledNote')}
              </div>
            )}
          </div>

          {/* 3. Mục Cấu Hình Riêng: Hình Thức Nâng Giá (Escalating Price) */}
          <div className="p-3.5 rounded-2xl bg-amber-500/5 dark:bg-amber-950/20 border border-amber-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                    {t('admCommExt.invEscTitle')}
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {t('admCommExt.invEscSub')}
                  </p>
                </div>
              </div>

              {/* Công tắc Bật/Tắt Nâng Giá */}
              <button
                type="button"
                onClick={() => {
                  const isNowEsc = productForm.sale_mode !== 'escalating';
                  setProductForm((p) => ({
                    ...p,
                    sale_mode: isNowEsc ? 'escalating' : 'normal',
                    // Bật Nâng Giá thì tự động tắt Ưu đãi mua lần đầu (không cộng dồn)
                    first_purchase_enabled: isNowEsc ? false : p.first_purchase_enabled,
                  }));
                }}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer border ${
                  productForm.sale_mode === 'escalating'
                    ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 font-black border-amber-500 shadow-sm'
                    : 'bg-white dark:bg-slate-800 text-slate-500 border-slate-300 dark:border-slate-700 hover:border-amber-400'
                }`}
              >
                {productForm.sale_mode === 'escalating' ? (
                  <>
                    <Zap className="w-3.5 h-3.5 text-slate-950" />
                    <span>{t('admCommExt.invToggleOn')}</span>
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>{t('admCommExt.invToggleOff')}</span>
                  </>
                )}
              </button>
            </div>

            {productForm.sale_mode === 'escalating' ? (
              <div className="space-y-3 pt-1">
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong>{t('admCommExt.invImportantNoteLabel')}</strong> {t('admCommExt.invEscExcludeFirstNote')}
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admCommExt.invEscBaseLabel')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={productForm.escalating_base_price === 0 ? '' : productForm.escalating_base_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? 0 : Number(e.target.value);
                        setProductForm((p) => ({ ...p, escalating_base_price: val }));
                      }}
                      placeholder={t('admCommExt.invEscBasePlaceholder')}
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">{t('admCommExt.invEscBaseHint')}</span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admCommExt.invEscStepLabel')} <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={productForm.escalating_step === 0 ? '' : productForm.escalating_step}
                      onChange={(e) => {
                        const val = e.target.value === '' ? 0 : Number(e.target.value);
                        setProductForm((p) => ({ ...p, escalating_step: val }));
                      }}
                      placeholder={t('admCommExt.invEscStepPlaceholder')}
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">{t('admCommExt.invEscStepHint')}</span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admCommExt.invEscMaxLabel')}
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={productForm.escalating_max_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, escalating_max_price: val }));
                      }}
                      placeholder={t('admCommExt.invEscMaxPlaceholder')}
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">{t('admCommExt.invOptionalHint')}</span>
                  </div>
                </div>

                {/* Box Thống Kê & Nút Thao Tác Nâng Giá */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">{t('admCommExt.invEscCompletedLabel')}</span>
                    <span className="font-mono font-bold text-foreground">
                      {t('admCommExt.invTurnsCount', { count: productForm.escalating_completed_count })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">{t('admCommExt.invEscNextPriceLabel')}</span>
                    <span className="font-mono font-black text-amber-500 text-sm">
                      {formatCore(
                        productForm.escalating_max_price !== '' && productForm.escalating_max_price !== null && Number(productForm.escalating_max_price) > 0
                          ? Math.min(
                              Number(productForm.escalating_max_price),
                              Number(productForm.escalating_base_price || 0) + Number(productForm.escalating_completed_count) * Number(productForm.escalating_step || 0)
                            )
                          : Number(productForm.escalating_base_price || 0) + Number(productForm.escalating_completed_count) * Number(productForm.escalating_step || 0),
                        language
                      )}
                    </span>
                  </div>

                  {editingProduct && (
                    <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => handleOpenHistoryModal(editingProduct)}
                        className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-600 dark:text-indigo-400 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <History className="w-3.5 h-3.5" />
                        <span>{t('admCommExt.invViewHistoryBtn')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenResetModal(editingProduct)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>{t('admCommExt.invResetToZeroBtn')}</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/50 text-[11px] text-slate-500 dark:text-slate-400">
                {t('admCommExt.invEscDisabledNote')}
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admCommExt.invFieldDescLabel')}
            </label>
            <textarea
              rows={2}
              value={productForm.description}
              onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))}
              placeholder={t('admCommExt.invFieldDescPlaceholder')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Compressed Image Gallery Upload Component */}
          <ProductGalleryUpload
            label={t('admCommExt.invGalleryLabel')}
            images={productForm.product_images || []}
            onChange={(imgs) => {
              setProductForm((p) => ({
                ...p,
                product_images: imgs,
                cover_image_url: imgs[0] || '',
              }));
            }}
            helperText={t('admCommExt.invGalleryHelper')}
          />

          {/* Sold Count & Virtual Display Configuration */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  {t('admCommExt.invShowSoldTitle')}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('admCommExt.invShowSoldSub')}
                </span>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={productForm.show_sold_count}
                  onChange={(e) => setProductForm((p) => ({ ...p, show_sold_count: e.target.checked }))}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

            {isDevMode && productForm.show_sold_count && (
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
                  <span>{t('admCommExt.invVirtualSoldLabel')}</span>
                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-normal">
                    {t('admCommExt.invVirtualSoldPreview', {
                      total: (editingProduct?.sold_count || 0) + (Number(productForm.virtual_sold_count) || 0),
                      real: editingProduct?.sold_count || 0,
                      virtual: Number(productForm.virtual_sold_count) || 0,
                    })}
                  </span>
                </label>
                <input
                  type="number"
                  min={0}
                  value={productForm.virtual_sold_count}
                  onChange={(e) => setProductForm((p) => ({ ...p, virtual_sold_count: Math.max(0, parseInt(e.target.value, 10) || 0) }))}
                  placeholder="0"
                  className="mt-1 w-full font-mono rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}
          </div>

          {/* Guide Links & Visibility Configuration */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Link2 className="w-4 h-4 text-indigo-500" />
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {t('admCommExt.invGuideLinksTitle')}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('admCommExt.invGuideLinksSub')}
                  </span>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={productForm.show_guide_link}
                  onChange={(e) => setProductForm((p) => ({ ...p, show_guide_link: e.target.checked }))}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-indigo-600"></div>
              </label>
            </div>

            {productForm.show_guide_link && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t('admCommExt.invGuideListCount', { count: productForm.guide_links.length })}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddGuideLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-400 dark:hover:bg-indigo-900/50 text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('admCommExt.invAddGuideBtn')}</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {productForm.guide_links.map((linkItem, idx) => (
                    <div
                      key={linkItem.id || idx}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 space-y-2 relative group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-indigo-600 dark:text-indigo-400 flex items-center gap-1.5">
                          <span>{t('admCommExt.invGuideRowIndex', { index: idx + 1 })}</span>
                        </span>
                        {productForm.guide_links.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGuideLink(idx)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                            title={t('admCommExt.invRemoveGuideTitle')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            {t('admCommExt.invGuideDisplayTextLabel')}
                          </label>
                          <input
                            type="text"
                            value={linkItem.text}
                            onChange={(e) => handleUpdateGuideLink(idx, 'text', e.target.value)}
                            placeholder={t('admCommExt.invGuideDisplayTextPlaceholder')}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            {t('admCommExt.invGuideUrlLabel')}
                          </label>
                          <input
                            type="text"
                            value={linkItem.url}
                            onChange={(e) => handleUpdateGuideLink(idx, 'url', e.target.value)}
                            placeholder="https://example.com/redeem-guide"
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1">
                  <p>{t('admCommExt.invGuideTip1')}</p>
                  <p>{t('admCommExt.invGuideTip2')}</p>
                </div>
              </div>
            )}
          </div>

          {/* Warranty Configuration (Cam Kết Bảo Hành) */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {t('admCommExt.invWarrantyTitle')}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('admCommExt.invWarrantySub')}
                  </span>
                </div>
              </div>
              <label className="relative inline-flex items-center cursor-pointer shrink-0">
                <input
                  type="checkbox"
                  checked={productForm.show_warranty}
                  onChange={(e) => setProductForm((p) => ({ ...p, show_warranty: e.target.checked }))}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-600"></div>
              </label>
            </div>

            {productForm.show_warranty && (
              <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60">
                <label className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 block mb-1">
                  {t('admCommExt.invWarrantyTextLabel')}
                </label>
                <input
                  type="text"
                  value={productForm.warranty_text}
                  onChange={(e) => setProductForm((p) => ({ ...p, warranty_text: e.target.value }))}
                  placeholder={t('admCommExt.invWarrantyTextPlaceholder')}
                  className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-emerald-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            )}
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsProductModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>{editingProduct ? t('admCommExt.invSubmitUpdatePack') : t('admCommExt.invSubmitCreatePack')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* BATCH IMPORT MODAL (NHẬP KHO HÀNG LOẠT) */}
      <FormModal
        isOpen={isBatchOpen}
        onClose={() => setIsBatchOpen(false)}
        title={t('admCommExt.invBatchModalTitle', { title: selectedProductForBatch?.title || '' })}
        subtitle={t('admCommExt.invBatchModalSub')}
        maxWidth="lg"
      >
        <form onSubmit={handleBatchSubmit} className="space-y-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs flex items-center justify-between">
            <div>
              <span className="text-slate-400 block text-[11px]">{t('admCommExt.invBatchProductLabel')}</span>
              <strong className="text-slate-900 dark:text-white font-bold">{selectedProductForBatch?.title}</strong>
            </div>
            <div className="text-right font-mono">
              <span className="text-slate-400 block text-[11px]">{t('admCommExt.invBatchUnitPriceLabel')}</span>
              <strong className="text-emerald-600 font-bold">{formatCurrencyVND(batchPrice, language)}</strong>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admCommExt.invBatchCodesLabel')} <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] font-mono text-indigo-600 font-bold">
                {t('admCommExt.invBatchDetectedCount', { count: batchLines.split('\n').filter((l) => l.trim()).length })}
              </span>
            </div>
            <textarea
              required
              rows={8}
              value={batchLines}
              onChange={(e) => setBatchLines(e.target.value)}
              placeholder={t('admCommExt.invBatchCodesPlaceholder')}
              className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-3 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsBatchOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{t('admCommExt.invBatchSubmitBtn')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* KHO CHI TIẾT MODAL */}
      <FormModal
        isOpen={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedDetailIds([]);
        }}
        title={t('admCommExt.invDetailModalTitle', { title: detailProduct?.title || '' })}
        subtitle={t('admCommExt.invDetailModalSub')}
        maxWidth="xl"
      >
        <div className="space-y-4">
          {detailProduct && (() => {
            const productCodes = inventory
              .filter((i) => matchesInventoryItemToProduct(i, detailProduct))
              .sort((a, b) => {
                const order: Record<string, number> = { AVAILABLE: 1, HOLD: 2, SOLD: 3 };
                const rankA = order[a.status || 'AVAILABLE'] ?? 2;
                const rankB = order[b.status || 'AVAILABLE'] ?? 2;
                if (rankA !== rankB) return rankA - rankB;
                return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
              });

            const availCount = productCodes.filter((i) => i.status === 'AVAILABLE').length;
            const soldCount = productCodes.filter((i) => i.status === 'SOLD').length;
            const isAllSelected = productCodes.length > 0 && productCodes.every((i) => selectedDetailIds.includes(i.id));

            return (
              <>
                {/* Detail Toolbar */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-xl bg-slate-100 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={isAllSelected}
                        onChange={() => {
                          if (isAllSelected) {
                            setSelectedDetailIds([]);
                          } else {
                            setSelectedDetailIds(productCodes.map((i) => i.id));
                          }
                        }}
                        className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800"
                      />
                      <span>{t('admCommExt.invSelectAllCodes', { count: productCodes.length })}</span>
                    </label>

                    <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800/50">
                        {t('admCommExt.invAvailCountBadge', { count: availCount })}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300 font-bold">
                        {t('admCommExt.invIssuedCountBadge', { count: soldCount })}
                      </span>
                    </div>
                  </div>

                  {selectedDetailIds.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setIsBulkDeleteDetailOpen(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold transition-all shadow-sm cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>{t('admCommExt.invDeleteSelectedBtn', { count: selectedDetailIds.length })}</span>
                    </button>
                  )}
                </div>

                {/* List of Codes */}
                <div className="max-h-[55vh] overflow-y-auto space-y-2">
                  {productCodes.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      {t('admCommExt.invEmptyVaultMsg')}
                    </div>
                  ) : (
                    productCodes.map((item) => {
                      const isSelected = selectedDetailIds.includes(item.id);

                      return (
                        <div
                          key={item.id}
                          className={`p-3 rounded-xl border transition-all flex items-center justify-between text-xs ${
                            isSelected
                              ? 'border-indigo-500/50 bg-indigo-50/40 dark:bg-indigo-950/30'
                              : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40'
                          }`}
                        >
                          <div className="flex items-center gap-3">
                            <input
                              type="checkbox"
                              checked={isSelected}
                              onChange={() => {
                                if (isSelected) {
                                  setSelectedDetailIds(selectedDetailIds.filter((id) => id !== item.id));
                                } else {
                                  setSelectedDetailIds([...selectedDetailIds, item.id]);
                                }
                              }}
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800"
                            />
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700">
                              {item.codeValue}
                            </span>
                            {item.serial && (
                              <span className="text-[11px] font-mono text-slate-400">
                                SN: {item.serial}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                item.status === 'AVAILABLE'
                                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {item.status === 'AVAILABLE' ? t('admCommExt.invCodeAvailBadge') : t('admCommExt.invCodeIssuedBadge')}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleCopy(item.codeValue, item.id)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              title={t('admCommExt.commonCopy')}
                            >
                              {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingInventoryItem(item)}
                              className="p-1 rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              title={t('admCommExt.invDeleteCodeTitle')}
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              </>
            );
          })()}

          <div className="flex items-center justify-end pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => {
                setIsDetailOpen(false);
                setSelectedDetailIds([]);
              }}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonClose')}
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Product Modal */}
      <ConfirmModal
        isOpen={!!deletingProduct}
        onClose={() => setDeletingProduct(null)}
        onConfirm={handleDeleteProductConfirm}
        title={t('admCommExt.invConfirmDelPackTitle')}
        message={t('admCommExt.invConfirmDelPackMsg', { title: deletingProduct?.title || '' })}
        confirmText={t('admCommExt.invConfirmDelPackBtn')}
        variant="danger"
      />

      {/* Delete Single Code Modal */}
      <ConfirmModal
        isOpen={!!deletingInventoryItem}
        onClose={() => setDeletingInventoryItem(null)}
        onConfirm={handleDeleteInventoryConfirm}
        title={t('admCommExt.invConfirmDelCodeTitle')}
        message={t('admCommExt.invConfirmDelCodeMsg', { code: deletingInventoryItem?.codeValue || '' })}
        confirmText={t('admCommExt.invConfirmDelCodeBtn')}
        variant="danger"
      />

      {/* Delete Bulk Inventory Codes Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteDetailOpen}
        onClose={() => setIsBulkDeleteDetailOpen(false)}
        onConfirm={handleBulkDeleteDetailConfirm}
        title={t('admCommExt.invConfirmBulkDelTitle')}
        message={t('admCommExt.invConfirmBulkDelMsg', { count: selectedDetailIds.length, title: detailProduct?.title || '' })}
        confirmText={t('admCommExt.invConfirmBulkDelBtn', { count: selectedDetailIds.length })}
        variant="danger"
      />

      {/* CẢNH BÁO MÃ TRÙNG LẶP MODAL */}
      <DuplicateCodesModal
        isOpen={isDuplicateModalOpen}
        onClose={() => setIsDuplicateModalOpen(false)}
        onConfirmAll={handleConfirmImportAll}
        onConfirmUniqueOnly={pendingUniqueItems.length > 0 ? handleConfirmImportUniqueOnly : undefined}
        productTitle={selectedProductForBatch?.title}
        totalInputCount={pendingAllItems.length}
        duplicates={duplicateItems}
        newCount={pendingUniqueItems.length}
      />

      {/* QUẢN LÝ DANH MỤC GÓI CODE MODAL */}
      <FormModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        title={t('admCommExt.invCatModalTitle')}
        subtitle={t('admCommExt.invCatModalSub')}
        maxWidth="lg"
      >
        <div className="space-y-6">
          {/* Form thêm mới */}
          <form onSubmit={handleCreateCategory} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FolderPlus className="h-4 w-4 text-indigo-500" />
              {t('admCommExt.invCatCreateHeading')}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  {t('admCommExt.invCatNameLabel')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder={t('admCommExt.invCatNamePlaceholder')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  {t('admCommExt.invCatIconLabel')}
                </label>
                <div className="flex items-center gap-1.5">
                  <input
                    type="text"
                    value={newCatIcon}
                    onChange={(e) => setNewCatIcon(e.target.value)}
                    maxLength={4}
                    className="w-16 text-center text-base rounded-xl border border-slate-200 bg-white py-1.5 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <div className="flex-1 flex items-center gap-1 overflow-x-auto py-0.5">
                    {['📦', '🎫', '🎁', '🎮', '💎', '⚡', '✨', '🔥'].map((emoji) => (
                      <button
                        key={emoji}
                        type="button"
                        onClick={() => setNewCatIcon(emoji)}
                        className={`p-1 text-sm rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700 transition cursor-pointer ${
                          newCatIcon === emoji ? 'bg-indigo-100 dark:bg-indigo-950/60 ring-1 ring-indigo-500' : ''
                        }`}
                      >
                        {emoji}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <div className="flex justify-end pt-1">
              <button
                type="submit"
                className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition shadow-sm cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                {t('admCommExt.invCatSubmitBtn')}
              </button>
            </div>
          </form>

          {/* Danh sách danh mục hiện có */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('admCommExt.invCatListHeading', { count: categoriesList.length })}
              </h4>
              <span className="text-[11px] text-slate-400">
                {t('admCommExt.invCatSystemProtectHint')}
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
              {categoriesList.map((cat) => {
                const count = storeProducts.filter((p) => (p.category === cat.id || p.package_type === cat.id)).length;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between p-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                        {cat.icon || '📦'}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-white">
                            {cat.label}
                          </span>
                          {cat.isSystem ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              {t('admCommExt.invCatSystemBadge')}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                              {t('admCommExt.invCatCustomBadge')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          ID: <code className="font-mono text-slate-500">{cat.id}</code> • {t('admCommExt.invCatProdCount', { count })}
                        </div>
                      </div>
                    </div>

                    <div>
                      {cat.isSystem ? (
                        <span className="text-xs text-slate-400 italic px-2">{t('admCommExt.invCatFixedBadge')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletingCat(cat)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          title={t('admCommExt.invDeleteCatTitle')}
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsCategoryModalOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admCommExt.commonClose')}
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Category Modal */}
      <ConfirmModal
        isOpen={!!deletingCat}
        onClose={() => setDeletingCat(null)}
        onConfirm={() => deletingCat && handleDeleteCategory(deletingCat)}
        title={t('admCommExt.invConfirmDelCatTitle')}
        message={t('admCommExt.invConfirmDelCatMsg', { label: deletingCat?.label || '' })}
        confirmText={t('admCommExt.invConfirmDelCatBtn')}
        variant="danger"
      />

      {/* Quick FOMO Adjust Modal (DEV-ONLY in Production) */}
      {isDevMode && fomoAdjustProduct && (
        <QuickFomoAdjustModal
          isOpen={!!fomoAdjustProduct}
          onClose={() => setFomoAdjustProduct(null)}
          itemType="store_product"
          itemId={fomoAdjustProduct.id}
          itemTitle={fomoAdjustProduct.title}
          gameName={fomoAdjustProduct.game_name}
          realStock={resolveProductDisplayStock(fomoAdjustProduct, inventory)}
          realSoldOrClaimed={fomoAdjustProduct.sold_count || 0}
          onSuccess={() => {
            setStoreProducts(adminDataService.getStoreProducts());
            setInventory(adminDataService.getInventory());
          }}
          onShowToast={onShowToast}
        />
      )}

      {/* MODAL: ĐẶT LẠI THANG GIÁ NÂNG GIÁ (RESET ESCALATING PRICE) */}
      <FormModal
        isOpen={!!resetModalProduct}
        onClose={() => !isResetting && setResetModalProduct(null)}
        title={t('admCommExt.invResetModalTitle')}
        description={t('admCommExt.invResetModalDesc', {
          title: resetModalProduct?.title || '',
          price: formatCore(resetModalProduct?.escalating_base_price ?? resetModalProduct?.current_price ?? 0, language),
        })}
      >
        <div className="space-y-4 text-left">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>{t('admCommExt.invImportantNoteLabel')}</span>
            </div>
            <p className="leading-relaxed">
              {t('admCommExt.invResetWarnBody')}
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              {t('admCommExt.invResetReasonLabel')} <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder={t('admCommExt.invResetReasonPlaceholder')}
              className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              disabled={isResetting}
              onClick={() => setResetModalProduct(null)}
              className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer transition-all"
            >
              {t('admCommExt.commonCancel')}
            </button>
            <button
              type="button"
              disabled={isResetting || !resetReason.trim()}
              onClick={handleConfirmResetEscalating}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer transition-all disabled:opacity-50 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isResetting ? t('admCommExt.invResettingBtn') : t('admCommExt.invConfirmResetBtn')}</span>
            </button>
          </div>
        </div>
      </FormModal>

      {/* MODAL: LỊCH SỬ LƯỢT MUA & CẢNH BÁO GOM HÀNG */}
      <FormModal
        isOpen={!!historyModalProduct}
        onClose={() => setHistoryModalProduct(null)}
        title={t('admCommExt.invHistModalTitle')}
        description={t('admCommExt.invHistModalDesc', { title: historyModalProduct?.title || '' })}
      >
        <div className="space-y-4 text-left max-h-[75vh] overflow-y-auto pr-1">
          {isLoadingHistory ? (
            <div className="py-8 text-center text-xs text-muted-foreground animate-pulse">
              {t('admCommExt.invHistLoading')}
            </div>
          ) : !historyData ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              {t('admCommExt.invHistEmpty')}
            </div>
          ) : (
            <>
              {/* Cảnh báo gom hàng / dồn đơn */}
              {historyData.abuse_warning && (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 animate-bounce" />
                    <span>{t('admCommExt.invHistAbuseTitle')}</span>
                  </div>
                  <p className="leading-relaxed">
                    {historyData.abuse_details || t('admCommExt.invHistAbuseDefault')}
                  </p>
                </div>
              )}

              {/* Thông tin thang giá hiện tại */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t('admCommExt.invHistBaseLabel')}</span>
                  <strong className="font-mono text-foreground">{formatCore(historyModalProduct?.escalating_base_price ?? historyModalProduct?.current_price ?? 0, language)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t('admCommExt.invHistStepLabel')}</span>
                  <strong className="font-mono text-amber-500">+{formatCore(historyModalProduct?.escalating_step ?? 0, language)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t('admCommExt.invHistSoldTurnsLabel')}</span>
                  <strong className="font-mono text-emerald-500">{t('admCommExt.invTurnsCount', { count: historyData.orders?.length || 0 })}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">{t('admCommExt.invHistCapLabel')}</span>
                  <strong className="font-mono text-foreground">{historyModalProduct?.escalating_max_price ? formatCore(historyModalProduct.escalating_max_price, language) : t('admCommExt.invHistNoCap')}</strong>
                </div>
              </div>

              {/* Danh sách đơn hàng đã mua */}
              <div>
                <h5 className="font-bold text-xs text-foreground mb-2 flex items-center justify-between">
                  <span>{t('admCommExt.invHistOrdersHeading', { count: historyData.orders?.length || 0 })}</span>
                  <span className="text-[10px] text-muted-foreground font-normal">{t('admCommExt.invHistOrdersHint')}</span>
                </h5>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {(!historyData.orders || historyData.orders.length === 0) ? (
                    <div className="p-3 rounded-xl bg-muted/40 text-center text-xs text-muted-foreground italic">
                      {t('admCommExt.invHistNoOrders')}
                    </div>
                  ) : (
                    historyData.orders.map((o: any, idx: number) => (
                      <div
                        key={o.id || idx}
                        className="p-2.5 rounded-xl bg-card border border-border flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <span className="font-mono font-bold text-amber-400 text-[11px]">#{idx + 1}</span>
                            <span className="font-bold text-foreground truncate">{o.buyer_name || o.buyer_email || t('admCommExt.commonCustomer')}</span>
                            {o.buyer_email && (
                              <span className="text-[10px] text-muted-foreground truncate hidden sm:inline">({o.buyer_email})</span>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono block mt-0.5">
                            {new Date(o.created_at).toLocaleString(localeTag)} • {t('admCommExt.invHistOrderPrefix')}: {o.id}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-bold text-emerald-400 block text-xs">
                            {formatCore(o.price_paid || o.total_amount, language)}
                          </span>
                          <span className="text-[9px] text-slate-400 uppercase font-bold">{t('admCommExt.commonSuccess')}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Nhật ký kiểm toán các lần Đặt Lại (Resets Audit) */}
              <div>
                <h5 className="font-bold text-xs text-foreground mb-2 flex items-center justify-between">
                  <span>{t('admCommExt.invHistResetsHeading', { count: historyData.resets?.length || 0 })}</span>
                </h5>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {(!historyData.resets || historyData.resets.length === 0) ? (
                    <div className="p-3 rounded-xl bg-muted/40 text-center text-xs text-muted-foreground italic">
                      {t('admCommExt.invHistNoResets')}
                    </div>
                  ) : (
                    historyData.resets.map((r: any, idx: number) => (
                      <div
                        key={r.id || idx}
                        className="p-2 rounded-xl bg-muted/30 border border-border/70 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <RotateCcw className="w-3 h-3 text-rose-400 shrink-0" />
                            <span className="font-bold text-foreground truncate">{r.admin_name || t('admCommExt.invAdminFallback')}</span>
                            <span className="text-[10px] text-slate-400">{t('admCommExt.invHistResetAction')}</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 italic">
                            &quot;{r.reason || t('admCommExt.invHistResetReasonFallback')}&quot;
                          </p>
                        </div>
                        <div className="text-right shrink-0 text-[10px] text-muted-foreground">
                          <span className="block font-mono">{t('admCommExt.invHistBeforeReset', { count: r.previous_completed_count })}</span>
                          <span className="block">{new Date(r.reset_at).toLocaleString(localeTag)}</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="pt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setHistoryModalProduct(null)}
                  className="px-4 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-xs font-bold cursor-pointer transition-all"
                >
                  {t('admCommExt.commonClose')}
                </button>
              </div>
            </>
          )}
        </div>
      </FormModal>
    </div>
  );
};
