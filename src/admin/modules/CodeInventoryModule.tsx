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
  const { language } = useLanguage();
  const isEn = language === 'en';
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
  const [productForm, setProductForm] = useState({
    title: '',
    game_slug: '3q-dao-dao-dao',
    game_name: '3Q Đào Đào Đào',
    package_type: 'pack',
    category: 'pack',
    category_label: 'Gói nạp',
    badge: 'HOT BÁN CHẠY',
    original_price: 15000,
    discount_percent: 0,
    current_price: 15000,
    stock_quantity: 0,
    show_sold_count: true,
    virtual_sold_count: 0,
    description: '',
    guide_links: [{ id: 'guide_1', text: 'Xem hướng dẫn chi tiết tại đây', url: '' }] as Array<{ id: string; text: string; url: string }>,
    guide_url: '',
    guide_text: 'Xem hướng dẫn chi tiết tại đây',
    show_guide_link: true,
    show_warranty: false,
    warranty_text: 'Bảo hành hoàn tiền 100%',
    cover_image_url: '/game_icons/3q-dao-dao-dao.webp',
    product_images: ['/game_icons/3q-dao-dao-dao.webp'] as string[],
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
  });

  // --- ESCALATING PRICE MANAGEMENT STATE ---
  const [resetModalProduct, setResetModalProduct] = useState<StoreProduct | null>(null);
  const [resetReason, setResetReason] = useState('Đổi đợt phát hành mới');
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
    onShowToast('Đã sao chép mã', val, 'info');
  };

  // --- PRODUCT FORM HANDLERS ---
  const handleOpenCreateProduct = () => {
    setEditingProduct(null);
    const defaultGame = games[0];
    const defaultCat = categoriesList[0] || { id: 'pack', label: 'Gói nạp' };
    const initialCover = defaultGame?.icon_url || '/game_icons/3q-dao-dao-dao.webp';
    setProductForm({
      title: '',
      game_slug: defaultGame?.slug || '3q-dao-dao-dao',
      game_name: defaultGame?.name || '3Q Đào Đào Đào',
      package_type: defaultCat.id,
      category: defaultCat.id,
      category_label: defaultCat.label,
      badge: 'HOT BÁN CHẠY',
      original_price: 15000,
      discount_percent: 0,
      current_price: 15000,
      stock_quantity: 0,
      show_sold_count: true,
      virtual_sold_count: 0,
      description: 'Gồm các mã giftcode độc quyền, mỗi tài khoản sử dụng 1 lần.',
      guide_links: [{ id: 'guide_1', text: 'Xem hướng dẫn chi tiết tại đây', url: '' }],
      guide_url: '',
      guide_text: 'Xem hướng dẫn chi tiết tại đây',
      show_guide_link: true,
      show_warranty: false,
      warranty_text: 'Bảo hành hoàn tiền 100%',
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
        text: item.text || 'Xem hướng dẫn chi tiết tại đây',
        url: item.url || '',
      }));
    } else if (prod.guide_url) {
      initialGuideLinks = [{
        id: 'guide_1',
        text: prod.guide_text || 'Xem hướng dẫn chi tiết tại đây',
        url: prod.guide_url || '',
      }];
    } else {
      initialGuideLinks = [{ id: 'guide_1', text: 'Xem hướng dẫn chi tiết tại đây', url: '' }];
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
      guide_text: prod.guide_text || initialGuideLinks[0]?.text || 'Xem hướng dẫn chi tiết tại đây',
      show_guide_link: prod.show_guide_link !== false,
      show_warranty: prod.show_warranty === true,
      warranty_text: prod.warranty_text || 'Bảo hành hoàn tiền 100%',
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
    setResetReason('Đổi đợt phát hành mới');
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
          reason: resetReason.trim() || 'Quản trị viên đặt lại thang giá',
        }),
      });
      const data: any = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        onShowToast('Thành công', `Đã đặt lại thang giá cho ${resetModalProduct.title} về mức ban đầu.`, 'success');
        setResetModalProduct(null);
        await adminDataService.fetchFromCloudflareKV();
        setStoreProducts([...adminDataService.getStoreProducts()]);
      } else {
        onShowToast('Lỗi', data?.message || 'Không thể đặt lại thang giá.', 'error');
      }
    } catch (err: any) {
      onShowToast('Lỗi', err?.message || 'Không thể kết nối đến máy chủ.', 'error');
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
        onShowToast('Lỗi', data?.message || 'Không thể tải lịch sử lượt mua.', 'error');
      }
    } catch (err: any) {
      onShowToast('Lỗi', err?.message || 'Không thể tải lịch sử lượt mua.', 'error');
    } finally {
      setIsLoadingHistory(false);
    }
  };

  const handleAddGuideLink = () => {
    setProductForm((prev) => ({
      ...prev,
      guide_links: [
        ...prev.guide_links,
        { id: `guide_${Date.now()}`, text: 'Xem hướng dẫn chi tiết tại đây', url: '' },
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
    const label = found ? found.label : (catId === 'pack' ? 'Gói nạp' : catId);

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
      onShowToast('Lỗi', 'Vui lòng nhập tên danh mục gói code.', 'error');
      return;
    }
    const cleanName = newCatName.trim();
    const slug = cleanName.toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd').replace(/Đ/g, 'd')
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
    onShowToast('Thành công', `Đã tạo danh mục "${cleanName}".`, 'success');
  };

  const handleDeleteCategory = (cat: StoreCategory) => {
    if (cat.isSystem) {
      onShowToast('Cảnh báo', 'Không thể xóa danh mục mặc định của hệ thống.', 'error');
      return;
    }
    const updated = adminDataService.deleteStoreCategory(cat.id);
    setCategoriesList(updated);
    if (categoryFilter === cat.id) {
      setCategoryFilter('ALL');
    }
    setDeletingCat(null);
    onShowToast('Thành công', `Đã xóa danh mục "${cat.label}".`, 'info');
  };

  const handleProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.title.trim() || !productForm.game_name.trim()) {
      onShowToast('Lỗi', 'Vui lòng nhập tên gói và chọn tựa game.', 'error');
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
    const primaryText = cleanGuideLinks.find((l) => l.text)?.text || 'Xem hướng dẫn chi tiết tại đây';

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
      warranty_text: (productForm.warranty_text || '').trim() || 'Bảo hành hoàn tiền 100%',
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
      'Thành công',
      editingProduct
        ? `Đã cập nhật gói ${productForm.title}.`
        : `Đã tạo gói sản phẩm ${productForm.title} mới.`,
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
      'Nhập kho thành công!',
      duplicateCount > 0
        ? `Đã nạp thành công ${itemsToImport.length} mã vào gói "${selectedProductForBatch.title}" (bao gồm ${duplicateCount} mã trùng lặp). Tổng kho hiện có: ${totalAvail} mã.`
        : `Đã nạp thêm ${itemsToImport.length} mã vào gói "${selectedProductForBatch.title}". Tổng kho hiện có: ${totalAvail} mã.`,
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
      onShowToast('Lỗi', 'Vui lòng nhập ít nhất một dòng mã code.', 'error');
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
            reasonText: 'Đã có trong kho',
          });
        } else if (seenInBatchSet.has(lowerCode)) {
          detectedDuplicates.push({
            code,
            serial,
            reason: 'DUPLICATE_IN_INPUT',
            reasonText: 'Trùng trong danh sách dán',
          });
        } else {
          seenInBatchSet.add(lowerCode);
          uniqueItems.push(itemObj);
        }
      }
    }

    if (allItems.length === 0) {
      onShowToast('Lỗi', 'Không tìm thấy mã hợp lệ nào để nhập.', 'error');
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
    onShowToast('Đã xóa', `Đã xóa gói "${deletingProduct.title}".`, 'info');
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

    onShowToast('Đã xóa mã', 'Mã code đã được xóa khỏi kho.', 'info');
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

    onShowToast('Đã xóa thành công', `Đã xóa ${count} mã khỏi kho của gói "${detailProduct.title}".`, 'success');
    setSelectedDetailIds([]);
    setIsBulkDeleteDetailOpen(false);
    loadData();
  };

  // Toggle Hết Hàng / Còn Hàng
  const handleToggleStock = (prod: StoreProduct) => {
    const res = adminDataService.toggleProductStock(prod.id, 'store');
    if (res.success) {
      onShowToast(
        res.isNowInStock ? 'Đã mở bán lại' : 'Đã chọn hết hàng',
        res.isNowInStock
          ? `Gói "${prod.title}" đã chuyển sang trạng thái còn hàng (${res.count} mã).`
          : `Gói "${prod.title}" đã được đánh dấu hết hàng.`,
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
              {isEn
                ? `Inventory sync issue (${inventorySyncError}) — displaying last loaded snapshot`
                : `Lỗi đồng bộ kho mã (${inventorySyncError}) — đang hiển thị bản chụp gần nhất`}
            </span>
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2 text-slate-500 dark:text-slate-400">
            <span
              className="inline-flex items-center rounded-full border border-indigo-500/30 bg-indigo-500/10 px-2 py-0.5 text-[10px] font-bold text-indigo-600 dark:text-indigo-300"
              title={
                isEn
                  ? 'Inventory metrics are read from the latest /api/sync snapshot; click Sync Inventory to refresh from D1.'
                  : 'Số liệu kho mã được hiển thị từ bản chụp (snapshot) /api/sync gần nhất; bấm Đồng bộ kho mã để cập nhật mới từ D1.'
              }
            >
              {isEn ? 'Snapshot (/api/sync)' : 'Bản chụp (Snapshot · /api/sync)'}
            </span>
            <span>
              {isEn ? 'Last synced: ' : 'Đồng bộ kho mã (UTC+7): '}
              <strong className="font-mono">
                {lastInventoryLoadedAt
                  ? new Date(lastInventoryLoadedAt).toLocaleTimeString(isEn ? 'en-US' : 'vi-VN')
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
              ? isEn ? 'Syncing vault...' : 'Đang đồng bộ kho...'
              : isEn ? 'Sync Inventory' : 'Đồng bộ kho mã'}
          </span>
        </button>
      </div>

      {/* Top Header Card */}
      <div className="rounded-2xl border border-slate-200 bg-white p-4 sm:p-5 dark:border-slate-800 dark:bg-slate-900 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>{isEn ? 'VIP Code & Digital Package Inventory' : 'Danh Mục Code Chiết Khấu Bán VIP'}</span>
              <span className="text-xs bg-violet-50 text-violet-600 px-2 py-0.5 rounded-full dark:bg-violet-950/50 dark:text-violet-300 font-mono tabular-nums">
                {storeProducts.length} {isEn ? 'Packs' : 'Gói'}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isEn
                ? 'Manage sellable packages, real code vault stock, and storefront pricing synced to Cloudflare D1.'
                : 'Quản lý các gói giftcode bán, tồn kho mã thực tế và giá tiền tự động đồng bộ lên Web Khách.'}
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
                placeholder={isEn ? `All games (${games.length})` : `Tất cả tựa game (${games.length})`}
                clearLabel={isEn ? `All games (${games.length})` : `Tất cả tựa game (${games.length})`}
              />
            </div>

            {/* Search */}
            <div className="relative min-w-[200px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" aria-hidden="true" />
              <input
                type="text"
                aria-label={isEn ? 'Search packages by game or title' : 'Tìm theo game, tiêu đề gói'}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={isEn ? 'Search game, package title...' : 'Tìm theo game, tiêu đề gói...'}
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-1.5 text-xs text-slate-900 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-0.5"
                  aria-label={isEn ? 'Clear search' : 'Xóa tìm kiếm'}
                  title={isEn ? 'Clear search' : 'Xóa tìm kiếm'}
                >
                  <X className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              )}
            </div>

            {/* Sort */}
            <select
              aria-label={isEn ? 'Sort packages' : 'Sắp xếp gói'}
              value={sortFilter}
              onChange={(e) => setSortFilter(e.target.value as any)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-700 focus:border-violet-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <option value="NEWEST">{isEn ? 'Newest first' : 'Mới thêm nhất'}</option>
              <option value="PRICE_ASC">{isEn ? 'Price: Low to High' : 'Giá tăng dần'}</option>
              <option value="PRICE_DESC">{isEn ? 'Price: High to Low' : 'Giá giảm dần'}</option>
              <option value="STOCK">{isEn ? 'Highest stock' : 'Tồn kho nhiều nhất'}</option>
            </select>

            {/* BỘ LỌC HIỂN THỊ CỘT TRỰC QUAN (ĐÃ BÁN, HÀNG CÒN, SỐ ẢO) */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 px-1 uppercase tracking-wider">Hiển thị:</span>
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
                    'Cấu hình hiển thị Cửa Hàng',
                    next ? 'Đã bật hiển thị "Đã bán" trên Web Khách & Admin' : 'Đã ẩn hiển thị "Đã bán" trên Web Khách & Admin',
                    'success'
                  );
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  showAdminSold
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                }`}
                title={showAdminSold ? 'Đang hiện "Đã bán" trên Web Khách & Admin (Nhấn để ẩn)' : 'Đang ẩn "Đã bán" trên Web Khách & Admin (Nhấn để hiện)'}
              >
                {showAdminSold ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>Đã bán</span>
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
                title={showAdminStock ? 'Đang hiện Hàng Còn (Nhấn để ẩn)' : 'Đang ẩn Hàng Còn (Nhấn để hiện)'}
              >
                {showAdminStock ? <Boxes className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>Hàng còn</span>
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
                  title={showVirtualStats ? 'Đang hiện Số Ảo Web (Nhấn để ẩn)' : 'Đang ẩn Số Ảo Web (Nhấn để hiện)'}
                >
                  {showVirtualStats ? <Sparkles className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  <span>Số ảo Web</span>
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
                title="Gom nhóm các gói cùng tựa game thành sản phẩm đại diện"
              >
                <Layers className="h-3.5 w-3.5" />
                <span>Nhóm theo Game</span>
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
                title="Xem danh sách tất cả các gói nạp lẻ"
              >
                <Tag className="h-3.5 w-3.5" />
                <span>Tất cả gói lẻ</span>
              </button>
            </div>

            {/* Create Category Button */}
            <button
              onClick={() => setIsCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 px-3.5 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 shadow-sm cursor-pointer transition-colors"
              title="Quản lý và tạo danh mục mới"
            >
              <FolderPlus className="h-4 w-4" />
              <span>+ Tạo Danh Mục</span>
            </button>

            {/* Create Product Button */}
            <button
              onClick={handleOpenCreateProduct}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2 text-xs font-bold text-white shadow hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>+ Tạo Gói Mới</span>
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
            <span>Tất cả gói</span>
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
            title="Thêm danh mục mới"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Thêm</span>
          </button>
        </div>

        {/* Mini KPI Bar (P2.1: Strictly separate Platform Vault vs Seller AUTO_VAULT vs Manual/Physical Units) */}
        <div className="mt-4 grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {isEn ? 'Total Store Packages:' : 'Tổng Gói Bán:'}
            </span>
            <strong className="text-slate-800 dark:text-slate-200 font-mono text-sm">
              {stockBreakdown.totalPackages}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {isEn
                ? `Platform: ${stockBreakdown.platformPackageCount} · Seller: ${stockBreakdown.sellerAutoVaultPackageCount}`
                : `Sàn: ${stockBreakdown.platformPackageCount} · Gian hàng: ${stockBreakdown.sellerAutoVaultPackageCount}`}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {isEn ? 'Platform Vault Available:' : 'Mã Sẵn Bán Kho Sàn:'}
            </span>
            <strong className="text-emerald-600 dark:text-emerald-400 font-mono text-sm">
              {stockBreakdown.platformAvailableCodes} {isEn ? 'codes' : 'mã'}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {isEn ? 'Scope: inventory_codes' : 'Nguồn: inventory_codes'}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-emerald-200/60 dark:border-emerald-900/40">
            <span className="text-slate-400 block text-[11px]">
              {isEn ? 'Seller AUTO_VAULT Available:' : 'Mã Gian Hàng (AUTO_VAULT):'}
            </span>
            <strong className="text-teal-600 dark:text-teal-400 font-mono text-sm">
              {stockBreakdown.sellerAutoVaultAvailableCodes} {isEn ? 'codes' : 'mã'}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {isEn ? 'Scope: seller_codes (IN_STOCK)' : 'Nguồn: seller_codes (IN_STOCK)'}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">
              {isEn ? 'Manual / Physical Units:' : 'Tồn Giao Tay / Vật Lý:'}
            </span>
            <strong className="text-amber-600 dark:text-amber-400 font-mono text-sm">
              {stockBreakdown.manualOrPhysicalUnits} {isEn ? 'units' : 'SP'}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {isEn ? 'Tracked separately from codes' : 'Tách riêng khỏi kho mã'}
            </span>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800 col-span-2 md:col-span-1">
            <span className="text-slate-400 block text-[11px]">
              {isEn ? 'Sold Codes (Total):' : 'Mã Đã Xuất (Tổng):'}
            </span>
            <strong className="text-indigo-600 dark:text-indigo-400 font-mono text-sm">
              {totalSoldAllCodes} {isEn ? 'codes' : 'mã'}
            </strong>
            <span className="block text-[10px] text-slate-400 mt-0.5">
              {isEn
                ? `Platform: ${stockBreakdown.platformSoldCodes} · Seller: ${stockBreakdown.sellerAutoVaultSoldCodes}`
                : `Sàn: ${stockBreakdown.platformSoldCodes} · Gian hàng: ${stockBreakdown.sellerAutoVaultSoldCodes}`}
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
                        {pkgs.length} gói nạp
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        groupAvailableStock > 0
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      {groupAvailableStock > 0 ? 'ĐANG BÁN' : 'HẾT HÀNG'}
                    </span>
                  </div>

                  {/* Body Content */}
                  <div className="mt-3 flex items-start gap-3">
                    <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                      <img
                        src={parentProd.cover_image_url || parentProd.game_icon_url || `/game_icons/${parentProd.game_slug}.webp`}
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
                        {parentProd.description || 'Gói mã quà tặng và nạp game chính hãng.'}
                      </p>
                    </div>
                  </div>

                  {/* Overview Price & Stock */}
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] text-slate-400 font-medium">Từ</span>
                        <span className="font-mono text-base font-black text-amber-500 dark:text-amber-400">
                          {formatCurrencyVND(minPrice)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-indigo-500 font-mono">
                        Quy đổi: {formatCore(minPrice)}
                      </span>
                    </div>

                    <div className="text-right space-y-0.5 font-mono text-[11px]">
                      {showAdminStock && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">Tổng kho: </span>
                          <strong className={`text-xs ${groupAvailableStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {groupAvailableStock > 0 ? `${groupAvailableStock} mã` : 'Hết hàng'}
                          </strong>
                        </div>
                      )}
                      {showAdminSold && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">Tổng bán: </span>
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
                        <span>Danh Sách Các Gói Nạp Con ({pkgs.length}):</span>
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
                                  {subStock > 0 ? `Kho: ${subStock}` : 'Hết mã'}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 mt-0.5 font-mono text-[11px]">
                                <span className="font-bold text-amber-600 dark:text-amber-400">
                                  {formatCurrencyVND(pkg.price)}
                                </span>
                                <span className="text-slate-400">({formatCore(pkg.price)})</span>
                              </div>
                            </div>

                            {/* Action Buttons for Sub Package */}
                            <div className="flex items-center gap-1 shrink-0 flex-wrap">
                              <button
                                type="button"
                                onClick={() => handleOpenBatchImport(originalProd)}
                                className="px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-300 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Nhập thêm mã vào gói này"
                              >
                                <Upload className="w-2.5 h-2.5" />
                                <span>+ Nhập kho</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenDetail(originalProd)}
                                className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:hover:bg-teal-900/50 dark:text-teal-300 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                title="Xem danh sách mã trong kho"
                              >
                                <Boxes className="w-2.5 h-2.5" />
                                <span>Kho</span>
                              </button>

                              {isDevMode && (
                                <button
                                  type="button"
                                  onClick={() => setFomoAdjustProduct(originalProd)}
                                  className="px-1.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-0.5 border border-amber-500/20"
                                  title="Chỉnh số ảo & FOMO gói này"
                                >
                                  <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                                  <span>Ảo</span>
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
                                title={subStock > 0 ? 'Đánh dấu hết hàng' : 'Mở bán lại'}
                              >
                                {subStock > 0 ? <Ban className="w-2.5 h-2.5" /> : <CheckCircle2 className="w-2.5 h-2.5" />}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditProduct(originalProd)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-200 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title="Chỉnh sửa thông tin gói"
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                                <span>Sửa</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeletingProduct(originalProd)}
                                className="px-1.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 text-[10px] font-bold transition-colors cursor-pointer"
                                title="Xóa gói này"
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
                        <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-indigo-50 text-indigo-600 dark:bg-indigo-950/40 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800" title={`Số link hướng dẫn: ${count}`}>
                          <Link2 className="w-2.5 h-2.5" />
                          {count > 1 ? `${count} HD` : 'Có HD'}
                        </span>
                      );
                    })()}
                  </div>
                  <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                    displayStock > 0
                      ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                  }`}>
                    {displayStock > 0 ? 'ĐANG BÁN' : 'HẾT HÀNG'}
                  </span>
                </div>

                {/* Body Content */}
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="h-11 w-11 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                    <img
                      src={prod.cover_image_url || prod.game_icon_url || `/game_icons/${prod.game_slug}.webp`}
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
                      {prod.description || 'Gói mã quà tặng độc quyền chính hãng.'}
                    </p>
                  </div>
                </div>

                {/* Price & Stock Display */}
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-1.5 flex-wrap">
                      <span className="font-mono text-sm font-black text-amber-500 dark:text-amber-400">
                        {formatCurrencyVND(prod.sale_mode === 'escalating' ? (prod.escalating_current_price ?? prod.current_price) : prod.current_price)}
                      </span>
                      {prod.sale_mode === 'escalating' ? (
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-500 border border-amber-500/40 inline-flex items-center gap-0.5">
                          <Zap className="w-2.5 h-2.5" />
                          +{formatCore(prod.escalating_step || 0)}/lượt
                        </span>
                      ) : (
                        prod.original_price > prod.current_price && (
                          <>
                            <span className="font-mono text-[10px] text-slate-400 line-through">
                              {formatCurrencyVND(prod.original_price)}
                            </span>
                            <span className="text-[9px] font-bold text-rose-500">
                              -{prod.discount_percent}%
                            </span>
                          </>
                        )
                      )}
                    </div>
                    <span className="text-[9px] font-bold text-indigo-500 font-mono">
                      Quy đổi: {formatCore(prod.sale_mode === 'escalating' ? (prod.escalating_current_price ?? prod.current_price) : prod.current_price)}
                    </span>
                  </div>

                  <div className="text-right space-y-0.5">
                    {/* Tầng 1: Kho Thật */}
                    <div className="text-[11px] font-mono">
                      {showAdminStock && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">Kho: </span>
                          <strong className={`text-xs ${displayStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {displayStock > 0 ? `${displayStock} mã` : 'Hết hàng'}
                          </strong>
                        </>
                      )}
                      {showAdminStock && showAdminSold && <span className="text-slate-400 font-sans text-[10px] ml-1">| </span>}
                      {showAdminSold && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">Bán: </span>
                          <strong className="text-slate-700 dark:text-slate-300 text-xs">{prod.sold_count || 0}</strong>
                        </>
                      )}
                      {!showAdminStock && !showAdminSold && (
                        <span className="text-[10px] text-slate-400 italic">Đã ẩn kho & bán</span>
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
                              Còn {webStock}
                            </span>
                          )}
                          {showAdminStock && showAdminSold && <span className="text-slate-300 dark:text-slate-600">|</span>}
                          {showAdminSold && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">
                              Bán {webSold}
                            </span>
                          )}
                          {(isStockFomoDiff || isSoldFomoDiff) && (
                            <span className="inline-flex items-center px-1 rounded text-[8px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20" title="Đang có số ảo FOMO">
                              Ảo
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
                    <span>Nhập kho</span>
                  </button>

                  <button
                    onClick={() => handleOpenDetail(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <Boxes className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                    <span>Chi tiết</span>
                  </button>

                  {/* NÚT CHỈNH SỐ ẢO (DEV-ONLY in Production) */}
                  {isDevMode && (
                    <button
                      type="button"
                      onClick={() => setFomoAdjustProduct(prod)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold transition-colors cursor-pointer border border-amber-500/25 shadow-xs"
                      title="Điều chỉnh số ảo & FOMO hiển thị ngoài web cho gói bán này"
                    >
                      <Sparkles className="h-3 w-3 text-amber-500" />
                      <span>Số ảo</span>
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
                    title={displayStock > 0 ? 'Bấm để đánh dấu hết hàng' : 'Bấm để mở bán lại'}
                  >
                    {displayStock > 0 ? (
                      <>
                        <Ban className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                        <span>Hết hàng</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        <span>Còn hàng</span>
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
                        title="Xem lịch sử lượt mua thành công và cảnh báo gom hàng"
                      >
                        <History className="h-3 w-3 text-indigo-500" />
                        <span>Lịch sử</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenResetModal(prod)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition-colors cursor-pointer border border-rose-500/25"
                        title="Đặt lại thang giá gói về ban đầu (0 lượt mua)"
                      >
                        <RotateCcw className="h-3 w-3 text-rose-500" />
                        <span>Đặt lại</span>
                      </button>
                    </>
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleOpenEditProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title="Chỉnh sửa gói code bán"
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>Sửa</span>
                  </button>
                  <button
                    onClick={() => setDeletingProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title="Xóa gói code bán"
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>Xóa</span>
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
        title={editingProduct ? 'Chỉnh Sửa Gói Code Bán' : 'Tạo Gói Code Bán Mới'}
        subtitle="Thiết lập tên gói, game, giá niêm yết và tải ảnh từ máy tính (tự động nén siêu nhẹ)."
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
                label="Chọn Tựa Game"
                required
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Tên Gói Sản Phẩm <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={productForm.title}
                onChange={(e) => setProductForm((p) => ({ ...p, title: e.target.value }))}
                placeholder="VD: Full code web / Code Triệu Vân"
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* Cấu Hình Đa Ngành & Loại Hàng (Universal Product Schema) */}
          <div className="p-3 rounded-xl border border-indigo-200 dark:border-indigo-900/50 bg-indigo-50/40 dark:bg-slate-800/60 space-y-2.5">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 flex items-center gap-1.5">
                <Boxes className="w-3.5 h-3.5" />
                <span>Loại Hàng Hóa & Vận Chuyển:</span>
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
                  <span className="font-semibold text-slate-700 dark:text-slate-300">📦 Hàng Vật Lý (Giao tận nơi)</span>
                </label>
                <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer">
                  <input
                    type="radio"
                    name="product_type"
                    checked={productForm.product_type !== 'physical'}
                    onChange={() => setProductForm((p) => ({ ...p, product_type: 'digital' }))}
                    className="text-indigo-600 focus:ring-indigo-500"
                  />
                  <span className="font-semibold text-slate-700 dark:text-slate-300">⚡ Hàng Số (Mã/Tài khoản)</span>
                </label>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">Thương Hiệu (Brand)</label>
                <input
                  type="text"
                  value={productForm.brand || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, brand: e.target.value }))}
                  placeholder="VD: Apple, Nike, POLO MAN..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">Xuất Xứ (Origin)</label>
                <input
                  type="text"
                  value={productForm.origin || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, origin: e.target.value }))}
                  placeholder="VD: Chính Hãng VN, Nhập Khẩu..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">Bảo Hành (Warranty)</label>
                <input
                  type="text"
                  value={productForm.warranty_period || ''}
                  onChange={(e) => setProductForm((p) => ({ ...p, warranty_period: e.target.value }))}
                  placeholder="VD: 12 tháng chính hãng, Đổi 7 ngày..."
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Danh Mục Phân Vùng <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="text-[11px] text-indigo-600 hover:text-indigo-700 dark:text-indigo-400 font-semibold cursor-pointer"
                >
                  + Tạo danh mục mới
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
                Badge / Nhãn Nổi Bật (Tùy chọn)
              </label>
              <input
                type="text"
                value={productForm.badge || ''}
                onChange={(e) => setProductForm((p) => ({ ...p, badge: e.target.value }))}
                placeholder="VD: HOT BÁN CHẠY, PASS MÙA MỚI, VIP..."
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          {/* 1. Thiết Lập Giá Bán Tiêu Chuẩn */}
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Giá Gốc (VND / Core) <span className="text-rose-500">*</span>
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
                placeholder="Nhập giá bất kỳ (VD: 15000, 50000...)"
                className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Chiết Khấu (%)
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
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">Giá bán niêm yết thực tế sau chiết khấu:</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
              {formatCurrencyVND(
                productForm.discount_percent > 0
                  ? Math.round((productForm.original_price || 0) * (1 - (productForm.discount_percent || 0) / 100))
                  : (productForm.original_price || 0)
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
                    Ưu Đãi Mua Lần Đầu (Riêng Cho Gói Này)
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Mỗi tài khoản được mua 1 lần giá ưu đãi cho gói này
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
                    <span>ĐANG BẬT</span>
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>ĐANG TẮT</span>
                  </>
                )}
              </button>
            </div>

            {productForm.first_purchase_enabled ? (
              <div className="space-y-2.5 pt-1">
                {productForm.sale_mode === 'escalating' && (
                  <div className="p-2 rounded-xl bg-purple-500/10 border border-purple-500/30 text-[11px] text-purple-600 dark:text-purple-400 flex items-center gap-1.5 font-medium">
                    <Sparkles className="w-3.5 h-3.5 text-purple-500 shrink-0" />
                    <span>Đã tự động tắt hình thức Nâng Giá (mỗi gói chỉ áp dụng 1 hình thức duy nhất).</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Giá Ưu Đãi Riêng (Core)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={productForm.first_purchase_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, first_purchase_price: val }));
                      }}
                      placeholder="Để trống = Mặc định 2.000 Core"
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      Khách mua lần đầu sẽ trả giá này thay vì giá niêm yết
                    </span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Trần Giá Gốc Riêng (Core)
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={productForm.first_purchase_max_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, first_purchase_max_price: val }));
                      }}
                      placeholder="Để trống = Mặc định 30.000 Core"
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 block mt-0.5">
                      Nếu giá gốc gói &gt; trần này sẽ không áp dụng ưu đãi
                    </span>
                  </div>
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/50 text-[11px] text-slate-500 dark:text-slate-400">
                Gói này không áp dụng ưu đãi mua lần đầu (luôn bán theo giá niêm yết thông thường).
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
                    Hình Thức Nâng Giá (Tăng Giá Theo Lượt Mua)
                  </h4>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    Giá tự động tăng sau mỗi lượt mua thành công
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
                    <span>ĐANG BẬT</span>
                  </>
                ) : (
                  <>
                    <X className="w-3.5 h-3.5" />
                    <span>ĐANG TẮT</span>
                  </>
                )}
              </button>
            </div>

            {productForm.sale_mode === 'escalating' ? (
              <div className="space-y-3 pt-1">
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0 mt-0.5" />
                  <span>
                    <strong>Lưu ý quan trọng:</strong> Gói Nâng Giá được tự động loại trừ khỏi Ưu đãi mua lần đầu để tránh cộng dồn hai chính sách giá khác nhau.
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Giá Ban Đầu (Core) <span className="text-rose-500">*</span>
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
                      placeholder="VD: 2000"
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">Giá cho người mua thứ 1</span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Mức Tăng / Lượt (Core) <span className="text-rose-500">*</span>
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
                      placeholder="VD: 500"
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">Cộng thêm sau mỗi đơn</span>
                  </div>

                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      Trần Giá Tối Đa (Core)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={productForm.escalating_max_price}
                      onChange={(e) => {
                        const val = e.target.value === '' ? '' : Number(e.target.value);
                        setProductForm((p) => ({ ...p, escalating_max_price: val }));
                      }}
                      placeholder="Để trống = Không trần"
                      className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-amber-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                    <span className="text-[10px] text-muted-foreground block mt-0.5">Không bắt buộc</span>
                  </div>
                </div>

                {/* Box Thống Kê & Nút Thao Tác Nâng Giá */}
                <div className="p-3 rounded-xl bg-white dark:bg-slate-900/90 border border-amber-500/30 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Số lượt đã mua thành công:</span>
                    <span className="font-mono font-bold text-foreground">
                      {productForm.escalating_completed_count} lượt
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-600 dark:text-slate-400">Giá hiện tại cho lượt tiếp theo:</span>
                    <span className="font-mono font-black text-amber-500 text-sm">
                      {formatCore(
                        productForm.escalating_max_price !== '' && productForm.escalating_max_price !== null && Number(productForm.escalating_max_price) > 0
                          ? Math.min(
                              Number(productForm.escalating_max_price),
                              Number(productForm.escalating_base_price || 0) + Number(productForm.escalating_completed_count) * Number(productForm.escalating_step || 0)
                            )
                          : Number(productForm.escalating_base_price || 0) + Number(productForm.escalating_completed_count) * Number(productForm.escalating_step || 0)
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
                        <span>Xem lịch sử lượt mua</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => handleOpenResetModal(editingProduct)}
                        className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/25 text-rose-600 dark:text-rose-400 font-bold text-xs flex items-center gap-1 cursor-pointer transition-all"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Đặt lại thang giá về 0</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ) : (
              <div className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800/50 text-[11px] text-slate-500 dark:text-slate-400">
                Gói này không áp dụng cơ chế Nâng Giá (giá không thay đổi theo lượt mua).
              </div>
            )}
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              Mô Tả Gói Code & Hướng Dẫn Sử Dụng
            </label>
            <textarea
              rows={2}
              value={productForm.description}
              onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))}
              placeholder="VD: Gồm 5 code riêng web tester. mỗi tài khoản dùng 1 lần."
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Compressed Image Gallery Upload Component */}
          <ProductGalleryUpload
            label="Album Ảnh Gói Sản Phẩm (Nhiều Ảnh)"
            images={productForm.product_images || []}
            onChange={(imgs) => {
              setProductForm((p) => ({
                ...p,
                product_images: imgs,
                cover_image_url: imgs[0] || '',
              }));
            }}
            helperText="Tải lên nhiều ảnh từ máy tính hoặc dán link URL. Ảnh đầu tiên (⭐) sẽ tự động làm ảnh bìa chính trên trang chủ và danh sách."
          />

          {/* Sold Count & Virtual Display Configuration */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  Hiển thị số lượng đã bán (Trang khách)
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Bật/tắt huy hiệu "Đã bán: X" trên sản phẩm và modal chi tiết.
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
                  <span>Số Lượng Đã Bán Ảo Bổ Sung</span>
                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-normal">
                    Khách thấy: <strong className="font-bold">{(editingProduct?.sold_count || 0) + (Number(productForm.virtual_sold_count) || 0)}</strong> (Thật: {editingProduct?.sold_count || 0} + Ảo: {Number(productForm.virtual_sold_count) || 0})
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
                    Đường Link Hướng Dẫn Cho Khách Hàng
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Bật/tắt và tùy chỉnh các dòng chữ hướng dẫn kèm liên kết trên trang khách.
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
                    Danh Sách Dòng Hướng Dẫn ({productForm.guide_links.length})
                  </span>
                  <button
                    type="button"
                    onClick={handleAddGuideLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-50 text-indigo-600 hover:bg-indigo-100 dark:bg-indigo-950/50 dark:text-indigo-400 dark:hover:bg-indigo-900/50 text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Thêm dòng hướng dẫn</span>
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
                          <span>Dòng hướng dẫn #{idx + 1}</span>
                        </span>
                        {productForm.guide_links.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGuideLink(idx)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                            title="Xóa dòng hướng dẫn này"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            Nội Dung Dòng Chữ Hiển Thị
                          </label>
                          <input
                            type="text"
                            value={linkItem.text}
                            onChange={(e) => handleUpdateGuideLink(idx, 'text', e.target.value)}
                            placeholder="VD: Xem hướng dẫn chi tiết tại đây"
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            Địa Chỉ Đường Link (URL)
                          </label>
                          <input
                            type="text"
                            value={linkItem.url}
                            onChange={(e) => handleUpdateGuideLink(idx, 'url', e.target.value)}
                            placeholder="VD: https://huongdan.com/cach-nhap-code"
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 rounded-lg bg-indigo-50/60 dark:bg-indigo-950/30 border border-indigo-100 dark:border-indigo-900/40 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1">
                  <p>
                    💡 <strong>Tùy chỉnh linh hoạt:</strong> Bạn có thể đổi chữ thành bất kỳ câu nào bạn muốn (VD: <em>"Xem video hướng dẫn nhập code tại đây"</em>, <em>"Group Zalo hỗ trợ khách hàng"</em>...).
                  </p>
                  <p>
                    🔗 Nếu câu có chữ <span className="font-bold text-indigo-600 dark:text-indigo-400 underline">"tại đây"</span>, web sẽ tự động gạch chân và gắn link vào chữ đó. Bạn có thể bấm nút <strong>"+ Thêm dòng hướng dẫn"</strong> ở trên để thêm nhiều liên kết khác nhau.
                  </p>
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
                    Cam Kết Bảo Hành (Trang Khách)
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Bật/tắt huy hiệu cam kết bảo hành trong popup chi tiết gói sản phẩm. (Mặc định: Ẩn)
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
                  Nội Dung Cam Kết Bảo Hành
                </label>
                <input
                  type="text"
                  value={productForm.warranty_text}
                  onChange={(e) => setProductForm((p) => ({ ...p, warranty_text: e.target.value }))}
                  placeholder="VD: Bảo hành hoàn tiền 100%"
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
              Hủy
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>{editingProduct ? 'Cập Nhật Gói' : 'Tạo Gói Mới'}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* BATCH IMPORT MODAL (NHẬP KHO HÀNG LOẠT) */}
      <FormModal
        isOpen={isBatchOpen}
        onClose={() => setIsBatchOpen(false)}
        title={`Nhập Kho Mã Code: ${selectedProductForBatch?.title}`}
        subtitle="Dán danh sách mã code vào ô bên dưới (mỗi dòng 1 mã). Hệ thống sẽ tự động thêm vào kho."
        maxWidth="lg"
      >
        <form onSubmit={handleBatchSubmit} className="space-y-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs flex items-center justify-between">
            <div>
              <span className="text-slate-400 block text-[11px]">Sản phẩm nhập kho:</span>
              <strong className="text-slate-900 dark:text-white font-bold">{selectedProductForBatch?.title}</strong>
            </div>
            <div className="text-right font-mono">
              <span className="text-slate-400 block text-[11px]">Giá bán mỗi mã:</span>
              <strong className="text-emerald-600 font-bold">{formatCurrencyVND(batchPrice)}</strong>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                Danh Sách Mã Code (Mỗi dòng 1 mã, hoặc CODE | SERIAL) <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] font-mono text-indigo-600 font-bold">
                {batchLines.split('\n').filter((l) => l.trim()).length} mã phát hiện
              </span>
            </div>
            <textarea
              required
              rows={8}
              value={batchLines}
              onChange={(e) => setBatchLines(e.target.value)}
              placeholder="VD:&#10;CODE-VIP-112233&#10;CODE-VIP-445566 | SN-01&#10;CODE-VIP-778899 | SN-02"
              className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-3 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsBatchOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              Hủy
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>Nạp Tất Cả Vào Kho</span>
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
        title={`Kho Chi Tiết: ${detailProduct?.title}`}
        subtitle="Danh sách các mã code thực tế trong kho sẵn sàng giao cho khách hàng."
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
                      <span>Chọn tất cả ({productCodes.length} mã)</span>
                    </label>

                    <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800/50">
                        Sẵn bán: {availCount}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300 font-bold">
                        Đã xuất: {soldCount}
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
                      <span>Xóa {selectedDetailIds.length} mã đã chọn</span>
                    </button>
                  )}
                </div>

                {/* List of Codes */}
                <div className="max-h-[55vh] overflow-y-auto space-y-2">
                  {productCodes.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      Chưa có mã code nào trong kho cho gói này. Bấm "Nhập kho" để thêm mã.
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
                              {item.status === 'AVAILABLE' ? 'Sẵn Bán' : 'Đã Xuất'}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleCopy(item.codeValue, item.id)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              title="Sao chép"
                            >
                              {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingInventoryItem(item)}
                              className="p-1 rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              title="Xóa mã"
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
              Đóng
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Product Modal */}
      <ConfirmModal
        isOpen={!!deletingProduct}
        onClose={() => setDeletingProduct(null)}
        onConfirm={handleDeleteProductConfirm}
        title="Xác Nhận Xóa Gói Sản Phẩm"
        message={`Bạn có chắc muốn xóa gói "${deletingProduct?.title}" khỏi hệ thống? Thao tác này sẽ đồng thời xóa toàn bộ mã kho liên quan.`}
        confirmText="Xóa Gói"
        variant="danger"
      />

      {/* Delete Single Code Modal */}
      <ConfirmModal
        isOpen={!!deletingInventoryItem}
        onClose={() => setDeletingInventoryItem(null)}
        onConfirm={handleDeleteInventoryConfirm}
        title="Xác Nhận Xóa Mã Code"
        message={`Bạn có chắc muốn xóa mã code ${deletingInventoryItem?.codeValue}?`}
        confirmText="Xóa Mã"
        variant="danger"
      />

      {/* Delete Bulk Inventory Codes Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteDetailOpen}
        onClose={() => setIsBulkDeleteDetailOpen(false)}
        onConfirm={handleBulkDeleteDetailConfirm}
        title="Xác Nhận Xóa Nhiều Mã Code"
        message={`Bạn có chắc muốn xóa vĩnh viễn ${selectedDetailIds.length} mã code đã chọn khỏi kho của gói "${detailProduct?.title}"?`}
        confirmText={`Xóa ${selectedDetailIds.length} mã`}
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
        title="Quản Lý Danh Mục Gói Code"
        subtitle="Tạo danh mục mới bất kỳ lúc nào để phân loại các gói nạp, thẻ tháng, pass, giftcode VIP hoặc tài khoản."
        maxWidth="lg"
      >
        <div className="space-y-6">
          {/* Form thêm mới */}
          <form onSubmit={handleCreateCategory} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FolderPlus className="h-4 w-4 text-indigo-500" />
              Tạo Danh Mục Mới
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  Tên Danh Mục <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder="VD: Gói Nạp Đá Quý, Vé Tháng VIP, Code Tân Thủ..."
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  Icon / Biểu Tượng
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
                Thêm Danh Mục
              </button>
            </div>
          </form>

          {/* Danh sách danh mục hiện có */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                Danh Sách Danh Mục ({categoriesList.length})
              </h4>
              <span className="text-[11px] text-slate-400">
                Các danh mục hệ thống mặc định được bảo vệ không thể xóa.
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
                              Hệ thống
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                              Tùy chỉnh
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Mã ID: <code className="font-mono text-slate-500">{cat.id}</code> • {count} sản phẩm
                        </div>
                      </div>
                    </div>

                    <div>
                      {cat.isSystem ? (
                        <span className="text-xs text-slate-400 italic px-2">Cố định</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletingCat(cat)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          title="Xóa danh mục"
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
              Đóng
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Category Modal */}
      <ConfirmModal
        isOpen={!!deletingCat}
        onClose={() => setDeletingCat(null)}
        onConfirm={() => deletingCat && handleDeleteCategory(deletingCat)}
        title="Xác Nhận Xóa Danh Mục"
        message={`Bạn có chắc muốn xóa danh mục "${deletingCat?.label}"? Các gói sản phẩm thuộc danh mục này vẫn được giữ nguyên trong cơ sở dữ liệu.`}
        confirmText="Xóa Danh Mục"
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
        title="Đặt Lại Thang Giá Nâng Giá"
        description={`Đưa số lượt mua gói "${resetModalProduct?.title}" về 0 và quay về giá ban đầu (${formatCore(resetModalProduct?.escalating_base_price ?? resetModalProduct?.current_price ?? 0)}).`}
      >
        <div className="space-y-4 text-left">
          <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-600 dark:text-amber-400 text-xs space-y-1">
            <div className="flex items-center gap-1.5 font-bold">
              <AlertTriangle className="w-4 h-4 text-amber-500 shrink-0" />
              <span>Lưu ý quan trọng:</span>
            </div>
            <p className="leading-relaxed">
              Hành động này sẽ reset thang tính giá của gói về lượt 1. Các đơn hàng cũ đã hoàn tất vẫn được lưu nguyên vẹn trong hệ thống và nhật ký kiểm toán sẽ ghi lại thao tác reset này.
            </p>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
              Lý Do Đặt Lại Thang Giá <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={resetReason}
              onChange={(e) => setResetReason(e.target.value)}
              placeholder="VD: Mở đợt phát hành mới, Reset sau kiểm thử..."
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
              Hủy bỏ
            </button>
            <button
              type="button"
              disabled={isResetting || !resetReason.trim()}
              onClick={handleConfirmResetEscalating}
              className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold shadow-md cursor-pointer transition-all disabled:opacity-50 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>{isResetting ? 'Đang đặt lại...' : 'Xác Nhận Đặt Lại Về 0'}</span>
            </button>
          </div>
        </div>
      </FormModal>

      {/* MODAL: LỊCH SỬ LƯỢT MUA & CẢNH BÁO GOM HÀNG */}
      <FormModal
        isOpen={!!historyModalProduct}
        onClose={() => setHistoryModalProduct(null)}
        title="Lịch Sử Lượt Mua & Kiểm Toán Nâng Giá"
        description={`Chi tiết lượt mua và nhật ký kiểm toán gói "${historyModalProduct?.title}".`}
      >
        <div className="space-y-4 text-left max-h-[75vh] overflow-y-auto pr-1">
          {isLoadingHistory ? (
            <div className="py-8 text-center text-xs text-muted-foreground animate-pulse">
              Đang tải lịch sử từ Cloudflare D1...
            </div>
          ) : !historyData ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              Không có dữ liệu lịch sử.
            </div>
          ) : (
            <>
              {/* Cảnh báo gom hàng / dồn đơn */}
              {historyData.abuse_warning && (
                <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-rose-400 text-xs space-y-1">
                  <div className="flex items-center gap-1.5 font-bold">
                    <AlertTriangle className="w-4 h-4 text-rose-500 shrink-0 animate-bounce" />
                    <span>Cảnh Báo Nghi Vấn Gom Hàng Dồn Dập:</span>
                  </div>
                  <p className="leading-relaxed">
                    {historyData.abuse_details || 'Phát hiện có từ 3 lượt mua thành công trở lên trong vòng 5 phút từ cùng tài khoản/IP.'}
                  </p>
                </div>
              )}

              {/* Thông tin thang giá hiện tại */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/80 border border-slate-200 dark:border-slate-700 grid grid-cols-2 sm:grid-cols-4 gap-2 text-xs">
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Giá ban đầu</span>
                  <strong className="font-mono text-foreground">{formatCore(historyModalProduct?.escalating_base_price ?? historyModalProduct?.current_price ?? 0)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Mức tăng/lượt</span>
                  <strong className="font-mono text-amber-500">+{formatCore(historyModalProduct?.escalating_step ?? 0)}</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Đã mua (lượt)</span>
                  <strong className="font-mono text-emerald-500">{historyData.orders?.length || 0} lượt</strong>
                </div>
                <div>
                  <span className="text-slate-500 dark:text-slate-400 block text-[10px]">Trần giá</span>
                  <strong className="font-mono text-foreground">{historyModalProduct?.escalating_max_price ? formatCore(historyModalProduct.escalating_max_price) : 'Không trần'}</strong>
                </div>
              </div>

              {/* Danh sách đơn hàng đã mua */}
              <div>
                <h5 className="font-bold text-xs text-foreground mb-2 flex items-center justify-between">
                  <span>Danh Sách Đơn Mua Thành Công ({historyData.orders?.length || 0})</span>
                  <span className="text-[10px] text-muted-foreground font-normal">Chỉ tính đơn COMPLETED sau lần reset gần nhất</span>
                </h5>
                <div className="space-y-1.5 max-h-52 overflow-y-auto pr-1">
                  {(!historyData.orders || historyData.orders.length === 0) ? (
                    <div className="p-3 rounded-xl bg-muted/40 text-center text-xs text-muted-foreground italic">
                      Chưa có lượt mua nào sau lần reset gần nhất.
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
                            <span className="font-bold text-foreground truncate">{o.buyer_name || o.buyer_email || 'Khách hàng'}</span>
                            {o.buyer_email && (
                              <span className="text-[10px] text-muted-foreground truncate hidden sm:inline">({o.buyer_email})</span>
                            )}
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono block mt-0.5">
                            {new Date(o.created_at).toLocaleString('vi-VN')} • Đơn: {o.id}
                          </span>
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-mono font-bold text-emerald-400 block text-xs">
                            {formatCore(o.price_paid || o.total_amount)}
                          </span>
                          <span className="text-[9px] text-slate-400 uppercase font-bold">Thành công</span>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Nhật ký kiểm toán các lần Đặt Lại (Resets Audit) */}
              <div>
                <h5 className="font-bold text-xs text-foreground mb-2 flex items-center justify-between">
                  <span>Nhật Ký Kiểm Toán Đặt Lại Thang Giá ({historyData.resets?.length || 0})</span>
                </h5>
                <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                  {(!historyData.resets || historyData.resets.length === 0) ? (
                    <div className="p-3 rounded-xl bg-muted/40 text-center text-xs text-muted-foreground italic">
                      Chưa từng có lần đặt lại thang giá nào cho gói này.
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
                            <span className="font-bold text-foreground truncate">{r.admin_name || 'Quản trị viên'}</span>
                            <span className="text-[10px] text-slate-400">đã reset</span>
                          </div>
                          <p className="text-[11px] text-muted-foreground mt-0.5 italic">
                            &quot;{r.reason || 'Đặt lại về 0'}&quot;
                          </p>
                        </div>
                        <div className="text-right shrink-0 text-[10px] text-muted-foreground">
                          <span className="block font-mono">Trước reset: {r.previous_completed_count} lượt</span>
                          <span className="block">{new Date(r.reset_at).toLocaleString('vi-VN')}</span>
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
                  Đóng
                </button>
              </div>
            </>
          )}
        </div>
      </FormModal>
    </div>
  );
};
