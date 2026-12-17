import React, { useState, useEffect } from 'react';
import {
  Wrench,
  Plus,
  Trash2,
  Upload,
  Copy,
  Check,
  Boxes,
  Edit2,
  Search,
  Tv,
  KeyRound,
  Server,
  Layers,
  X,
  Ban,
  CheckCircle2,
  FolderPlus,
  Tag,
  Sparkles,
  Link2,
  ExternalLink,
  ShieldCheck,
  Eye,
  EyeOff,
  Dices,
} from 'lucide-react';
import { LuckyWheelAdminManager } from '../components/LuckyWheelAdminManager';
import { FormModal } from '../components/ui/FormModal';
import { ConfirmModal } from '../components/ui/ConfirmModal';
import { DuplicateCodesModal, DuplicateCodeItem } from '../components/ui/DuplicateCodesModal';
import { ImageUploadInput } from '../components/ui/ImageUploadInput';
import { ProductGalleryUpload } from '../components/ui/ProductGalleryUpload';
import { QuickFomoAdjustModal } from '../components/ui/QuickFomoAdjustModal';
import { PackageManagerSection } from '../components/ui/PackageManagerSection';
import type { ProductPackageVariant } from '../../types/game';
import { groupUtilitiesByTheme, getProductPackages } from '../../utils/productPackageUtils';
import { adminDataService } from '../services/adminDataService';
import { marketingService } from '../../services/marketingService';
import { InventoryItem } from '../types/adminTypes';
import { UtilityProduct, UtilityCategory } from '../../types/game';
import { formatCore, smartVietnameseMatch } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';

interface UtilitiesModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
}

export const UtilitiesModule: React.FC<UtilitiesModuleProps> = ({ onShowToast }) => {
  const { t, formatCurrency } = useLanguage();
  const [utilities, setUtilities] = useState<UtilityProduct[]>([]);
  const [inventory, setInventory] = useState<InventoryItem[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [sortFilter, setSortFilter] = useState<'NEWEST' | 'PRICE_ASC' | 'PRICE_DESC' | 'STOCK'>('NEWEST');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<'utilities' | 'wheel'>('utilities');

  // --- SHOW / HIDE VIRTUAL METRICS TOGGLE (DEV-ONLY in Production) ---
  const isDevMode = Boolean((import.meta as any).env?.DEV);
  const [showVirtualStats, setShowVirtualStats] = useState<boolean>(() => {
    if (!isDevMode || typeof window === 'undefined') return false;
    return localStorage.getItem('pine_admin_show_virtual_stats') !== 'false';
  });

  const [showAdminSold, setShowAdminSold] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('pine_admin_show_sold_util') !== 'false' && localStorage.getItem('pine_utilities_global_show_sold') !== 'false';
  });

  const [showAdminStock, setShowAdminStock] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    return localStorage.getItem('pine_admin_show_stock_util') !== 'false';
  });

  // --- VIEW MODE: GROUPED (REPRESENTATIVE PRODUCT) VS FLAT (ALL INDIVIDUAL PACKAGES) ---
  const [viewMode, setViewMode] = useState<'grouped' | 'flat'>(() => {
    if (typeof window === 'undefined') return 'grouped';
    return (localStorage.getItem('pine_admin_util_view_mode') as 'grouped' | 'flat') || 'grouped';
  });

  // --- QUICK FOMO ADJUST MODAL STATE ---
  const [fomoAdjustProduct, setFomoAdjustProduct] = useState<UtilityProduct | null>(null);

  // --- CATEGORIES MANAGEMENT STATE ---
  const [categoriesList, setCategoriesList] = useState<UtilityCategory[]>([]);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatIcon, setNewCatIcon] = useState('✨');
  const [deletingCat, setDeletingCat] = useState<UtilityCategory | null>(null);

  // --- CREATE / EDIT PRODUCT MODAL STATE ---
  const [isProductModalOpen, setIsProductModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<UtilityProduct | null>(null);
  const [productForm, setProductForm] = useState(() => ({
    title: '',
    category: 'account',
    category_label: t('admOpsBExt.ut_defaultCatLabel'),
    badge: t('admOpsBExt.ut_defaultBadge'),
    original_price: 100000,
    discount_percent: 0,
    current_price: 100000,
    stock_quantity: 0,
    show_sold_count: true,
    virtual_sold_count: 0,
    description: '',
    instructions: '',
    guide_links: [{ id: 'guide_1', text: t('admOpsBExt.ut_defaultGuideText'), url: '' }] as Array<{ id: string; text: string; url: string }>,
    guide_url: '',
    guide_text: t('admOpsBExt.ut_defaultGuideText'),
    show_guide_link: true,
    show_warranty: false,
    warranty_text: t('admOpsBExt.ut_defaultWarrantyText'),
    cover_image_url: 'https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=800&auto=format&fit=crop&q=80',
    product_images: ['https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=800&auto=format&fit=crop&q=80'] as string[],
    is_active: true,
  }));

  // --- BATCH IMPORT MODAL STATE (STOCK IMPORT) ---
  const [isBatchOpen, setIsBatchOpen] = useState(false);
  const [selectedProductForBatch, setSelectedProductForBatch] = useState<UtilityProduct | null>(null);
  const [batchLines, setBatchLines] = useState('');
  const [batchPrice, setBatchPrice] = useState(80000);

  // --- DUPLICATE CODES WARNING MODAL STATE ---
  const [isDuplicateModalOpen, setIsDuplicateModalOpen] = useState(false);
  const [duplicateItems, setDuplicateItems] = useState<DuplicateCodeItem[]>([]);
  const [pendingAllItems, setPendingAllItems] = useState<Array<Omit<InventoryItem, 'id' | 'createdAt'>>>([]);
  const [pendingUniqueItems, setPendingUniqueItems] = useState<Array<Omit<InventoryItem, 'id' | 'createdAt'>>>([]);

  // --- INVENTORY DETAILS MODAL STATE (DETAILED STOCK) ---
  const [detailProduct, setDetailProduct] = useState<UtilityProduct | null>(null);
  const [isDetailOpen, setIsDetailOpen] = useState(false);
  const [selectedDetailIds, setSelectedDetailIds] = useState<string[]>([]);
  const [isBulkDeleteDetailOpen, setIsBulkDeleteDetailOpen] = useState(false);

  // Delete Confirm Modal
  const [deletingProduct, setDeletingProduct] = useState<UtilityProduct | null>(null);
  const [deletingInventoryItem, setDeletingInventoryItem] = useState<InventoryItem | null>(null);

  useEffect(() => {
    loadData();

    const handleSync = () => {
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
    const data = adminDataService.getUtilities();
    setUtilities(data);
    const inv = adminDataService.getInventory();
    setInventory(inv);
    const cats = adminDataService.getUtilityCategories();
    setCategoriesList(cats);
  };

  const handleCopy = (val: string, id: string) => {
    navigator.clipboard.writeText(val);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
    onShowToast(t('admOpsBExt.ut_copiedTitle'), val, 'info');
  };

  const handleRandomizeVirtualSoldUnder10 = () => {
    const currentList = adminDataService.getUtilities();
    let updatedCount = 0;
    currentList.forEach((u) => {
      // Only apply to items with real sold count < 10 (or under 32, excluding VIP 7D)
      const currentRealSold = Number(u.sold_count) || 0;
      if (currentRealSold < 10 && u.id !== 'ut_vs_05_vip_7d') {
        const randomSold = Math.floor(Math.random() * (212 - 32 + 1)) + 32;
        const updatedUtil: UtilityProduct = {
          ...u,
          virtual_sold_count: randomSold,
          show_sold_count: true,
          virtual_sold_updated_at: new Date().toISOString(),
        };
        adminDataService.saveUtilityItem(updatedUtil);
        const targetDisp = randomSold + currentRealSold;
        marketingService.syncProductVirtualSold(
          updatedUtil.id,
          randomSold,
          true,
          targetDisp,
          updatedUtil.virtual_sold_updated_at
        );
        updatedCount++;
      }
    });
    setUtilities(adminDataService.getUtilities());
    onShowToast?.(
      t('admOpsBExt.ut_randVirtualSuccessTitle'),
      t('admOpsBExt.ut_randVirtualSuccessDesc', { count: updatedCount }),
      'success'
    );
  };

  // --- PRODUCT FORM HANDLERS ---
  const handleOpenCreateProduct = () => {
    const defaultCat = categoriesList[0] || { id: 'account', label: t('admOpsBExt.ut_defaultCatLabel') };
    const defaultCover = 'https://images.unsplash.com/photo-1574375927938-d5a98e8ffe85?w=800&auto=format&fit=crop&q=80';
    setEditingProduct(null);
    setProductForm({
      title: '',
      category: defaultCat.id,
      category_label: defaultCat.label,
      badge: t('admOpsBExt.ut_defaultBadge'),
      original_price: 100000,
      discount_percent: 0,
      current_price: 100000,
      stock_quantity: 0,
      show_sold_count: true,
      virtual_sold_count: 0,
      description: t('admOpsBExt.ut_defaultDesc'),
      instructions: t('admOpsBExt.ut_defaultInstructions'),
      guide_links: [{ id: 'guide_1', text: t('admOpsBExt.ut_defaultGuideText'), url: '' }],
      guide_url: '',
      guide_text: t('admOpsBExt.ut_defaultGuideText'),
      show_guide_link: true,
      show_warranty: false,
      warranty_text: t('admOpsBExt.ut_defaultWarrantyText'),
      cover_image_url: defaultCover,
      product_images: [defaultCover],
      is_active: true,
    });
    setIsProductModalOpen(true);
  };

  const handleOpenEditProduct = (prod: UtilityProduct) => {
    setEditingProduct(prod);

    let initialGuideLinks: Array<{ id: string; text: string; url: string }> = [];
    if (Array.isArray(prod.guide_links) && prod.guide_links.length > 0) {
      initialGuideLinks = prod.guide_links.map((item, idx) => ({
        id: item.id || `guide_${idx + 1}`,
        text: item.text || t('admOpsBExt.ut_defaultGuideText'),
        url: item.url || '',
      }));
    } else if (prod.guide_url) {
      initialGuideLinks = [{
        id: 'guide_1',
        text: prod.guide_text || t('admOpsBExt.ut_defaultGuideText'),
        url: prod.guide_url || '',
      }];
    } else {
      initialGuideLinks = [{ id: 'guide_1', text: t('admOpsBExt.ut_defaultGuideText'), url: '' }];
    }

    const existingImages = (Array.isArray(prod.product_images) && prod.product_images.length > 0)
      ? prod.product_images
      : ((prod.cover_image_url || prod.icon_url) ? [prod.cover_image_url || prod.icon_url || ''] : []);

    setProductForm({
      title: prod.title,
      category: prod.category || 'account',
      category_label: prod.category_label || t('admOpsBExt.ut_defaultCatLabel'),
      badge: prod.badge || '',
      original_price: prod.original_price,
      discount_percent: prod.discount_percent,
      current_price: prod.current_price,
      stock_quantity: prod.stock_quantity || 0,
      show_sold_count: prod.show_sold_count !== false,
      virtual_sold_count: prod.virtual_sold_count || 0,
      description: prod.description || '',
      instructions: prod.instructions || '',
      guide_links: initialGuideLinks,
      guide_url: prod.guide_url || initialGuideLinks[0]?.url || '',
      guide_text: prod.guide_text || initialGuideLinks[0]?.text || t('admOpsBExt.ut_defaultGuideText'),
      show_guide_link: prod.show_guide_link !== false,
      show_warranty: prod.show_warranty === true,
      warranty_text: prod.warranty_text || t('admOpsBExt.ut_defaultWarrantyText'),
      cover_image_url: prod.cover_image_url || prod.icon_url || existingImages[0] || '',
      product_images: existingImages,
      is_active: prod.is_active !== false,
    });
    setIsProductModalOpen(true);
  };

  const handleAddGuideLink = () => {
    setProductForm((prev) => ({
      ...prev,
      guide_links: [
        ...prev.guide_links,
        { id: `guide_${Date.now()}`, text: t('admOpsBExt.ut_defaultGuideText'), url: '' },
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
    const label = found ? found.label : (catId === 'other' ? t('admOpsBExt.ut_catOther') : catId);

    setProductForm((prev) => ({
      ...prev,
      category: catId,
      category_label: label,
    }));
  };

  const handleCreateCategory = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCatName.trim()) {
      onShowToast(t('admOpsBExt.ut_errTitle'), t('admOpsBExt.ut_errCatNameRequired'), 'error');
      return;
    }
    const cleanName = newCatName.trim();
    const slug = cleanName.toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/\u0111/g, 'd').replace(/\u0110/g, 'd')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || `cat-${Date.now()}`;

    const updated = adminDataService.saveUtilityCategory({
      id: slug,
      label: cleanName,
      icon: newCatIcon || '✨',
      isSystem: false,
    });
    setCategoriesList(updated);
    setNewCatName('');
    setNewCatIcon('✨');
    onShowToast(t('admOpsBExt.ut_successTitle'), t('admOpsBExt.ut_catCreatedDesc', { name: cleanName }), 'success');
  };

  const handleDeleteCategory = (cat: UtilityCategory) => {
    if (cat.isSystem) {
      onShowToast(t('admOpsBExt.ut_warnTitle'), t('admOpsBExt.ut_errDeleteSystemCat'), 'error');
      return;
    }
    const updated = adminDataService.deleteUtilityCategory(cat.id);
    setCategoriesList(updated);
    if (categoryFilter === cat.id) {
      setCategoryFilter('ALL');
    }
    setDeletingCat(null);
    onShowToast(t('admOpsBExt.ut_catDeletedTitle'), t('admOpsBExt.ut_catDeletedDesc', { name: cat.label }), 'info');
  };

  const handleProductSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!productForm.title.trim()) {
      onShowToast(t('admOpsBExt.ut_errTitle'), t('admOpsBExt.ut_errPkgTitleRequired'), 'error');
      return;
    }

    const targetId = editingProduct?.id || `ut_${Date.now()}_${Math.random().toString(36).substring(2, 5)}`;
    const totalAvail = adminDataService.getInventory({ status: 'AVAILABLE' }).filter(
      (i) => i.sku === targetId || (editingProduct?.sku && i.sku === editingProduct.sku) || (i.productName && productForm.title && i.productName.trim().toLowerCase() === productForm.title.trim().toLowerCase())
    ).length;

    const finalStock = totalAvail;

    const originalPrice = Math.max(0, Number(productForm.original_price) || 0);
    const discountPercent = Math.max(0, Math.min(100, Number(productForm.discount_percent) || 0));
    const calculatedPrice = discountPercent > 0
      ? Math.round(originalPrice * (1 - discountPercent / 100))
      : originalPrice;

    const cleanGuideLinks = (productForm.guide_links || [])
      .map((item) => ({
        id: item.id,
        text: (item.text || '').trim(),
        url: (item.url || '').trim(),
      }))
      .filter((item) => item.text || item.url);

    const primaryUrl = cleanGuideLinks.find((l) => l.url)?.url || (productForm.guide_url || '').trim();
    const primaryText = cleanGuideLinks.find((l) => l.text)?.text || t('admOpsBExt.ut_defaultGuideText');

    const finalImages = (productForm.product_images || []).filter((img) => typeof img === 'string' && img.trim().length > 0);
    const coverImg = (finalImages[0] || productForm.cover_image_url || '').trim();

    adminDataService.saveUtilityItem({
      id: targetId,
      title: productForm.title.trim(),
      category: productForm.category,
      category_label: productForm.category_label,
      badge: productForm.badge.trim() || undefined,
      original_price: originalPrice,
      discount_percent: discountPercent,
      current_price: calculatedPrice,
      stock_quantity: finalStock,
      created_at: editingProduct?.created_at || (editingProduct as any)?.createdAt || new Date().toISOString(),
      show_sold_count: productForm.show_sold_count,
      virtual_sold_count: Number(productForm.virtual_sold_count) || 0,
      description: productForm.description.trim(),
      instructions: productForm.instructions.trim() || undefined,
      guide_links: cleanGuideLinks,
      guide_url: primaryUrl,
      guide_text: primaryText,
      show_guide_link: productForm.show_guide_link,
      show_warranty: Boolean(productForm.show_warranty),
      warranty_text: (productForm.warranty_text || '').trim() || t('admOpsBExt.ut_defaultWarrantyText'),
      icon_url: coverImg || undefined,
      cover_image_url: coverImg || undefined,
      product_images: finalImages.length > 0 ? finalImages : (coverImg ? [coverImg] : undefined),
      is_active: productForm.is_active,
    });

    onShowToast(
      t('admOpsBExt.ut_successTitle'),
      editingProduct
        ? t('admOpsBExt.ut_pkgUpdatedDesc', { title: productForm.title })
        : t('admOpsBExt.ut_pkgCreatedDesc', { title: productForm.title }),
      'success'
    );
    setIsProductModalOpen(false);
    loadData();
  };

  // --- BATCH IMPORT (STOCK IMPORT) HANDLERS ---
  const handleOpenBatchImport = (prod: UtilityProduct) => {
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

    // Update stock quantity on utility accurately
    const totalAvail = adminDataService.getInventory({ status: 'AVAILABLE' }).filter(
      (i) =>
        i.sku === selectedProductForBatch.id ||
        (selectedProductForBatch.sku && i.sku === selectedProductForBatch.sku) ||
        (i.productName &&
          selectedProductForBatch.title &&
          i.productName.trim().toLowerCase() === selectedProductForBatch.title.trim().toLowerCase())
    ).length;
    selectedProductForBatch.stock_quantity = totalAvail;
    adminDataService.saveUtilityItem(selectedProductForBatch);
    adminDataService.pushFullStateToKV();

    onShowToast(
      t('admOpsBExt.ut_importSuccessTitle'),
      duplicateCount > 0
        ? t('admOpsBExt.ut_importSuccessDupDesc', { count: itemsToImport.length, dupCount: duplicateCount, total: totalAvail })
        : t('admOpsBExt.ut_importSuccessDesc', { count: itemsToImport.length, title: selectedProductForBatch.title, total: totalAvail }),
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
      onShowToast(t('admOpsBExt.ut_errTitle'), t('admOpsBExt.ut_errBatchEmpty'), 'error');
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
            reasonText: t('admOpsBExt.ut_dupInInventory'),
          });
        } else if (seenInBatchSet.has(lowerCode)) {
          detectedDuplicates.push({
            code,
            serial,
            reason: 'DUPLICATE_IN_INPUT',
            reasonText: t('admOpsBExt.ut_dupInInput'),
          });
        } else {
          seenInBatchSet.add(lowerCode);
          uniqueItems.push(itemObj);
        }
      }
    }

    if (allItems.length === 0) {
      onShowToast(t('admOpsBExt.ut_errTitle'), t('admOpsBExt.ut_errNoValidCode'), 'error');
      return;
    }

    // If duplicate codes are detected -> show warning confirmation modal
    if (detectedDuplicates.length > 0) {
      setDuplicateItems(detectedDuplicates);
      setPendingAllItems(allItems);
      setPendingUniqueItems(uniqueItems);
      setIsDuplicateModalOpen(true);
      return;
    }

    // No duplicate codes -> import directly into inventory
    executeImportItems(allItems, 0);
  };

  const handleConfirmImportAll = () => {
    executeImportItems(pendingAllItems, duplicateItems.length);
  };

  const handleConfirmImportUniqueOnly = () => {
    if (!selectedProductForBatch) return;
    executeImportItems(pendingUniqueItems, 0);
  };

  // --- DETAILED INVENTORY ---
  const handleOpenDetail = (prod: UtilityProduct) => {
    setDetailProduct(prod);
    setSelectedDetailIds([]);
    setIsDetailOpen(true);
  };

  const handleDeleteProductConfirm = () => {
    if (!deletingProduct) return;
    adminDataService.deleteUtility(deletingProduct.id);
    onShowToast(t('admOpsBExt.ut_deletedTitle'), t('admOpsBExt.ut_pkgDeletedDesc', { title: deletingProduct.title }), 'info');
    setDeletingProduct(null);
    loadData();
  };

  const handleDeleteInventoryConfirm = () => {
    if (!deletingInventoryItem) return;
    const itemSku = deletingInventoryItem.sku;
    const itemProdName = deletingInventoryItem.productName;
    adminDataService.deleteInventoryItem(deletingInventoryItem.id);

    // Sync product stock quantity
    const targetProd = utilities.find(
      (p) =>
        (itemSku && (p.id === itemSku || (p.sku && p.sku === itemSku))) ||
        (itemProdName && p.title && p.title.trim().toLowerCase() === itemProdName.trim().toLowerCase())
    );
    const prodRealSku = targetProd?.sku;
    const remainingCount = adminDataService.getInventory({ status: 'AVAILABLE' }).filter(
      (i) => (itemSku && i.sku === itemSku) || (prodRealSku && i.sku === prodRealSku) || (itemProdName && i.productName && i.productName.trim().toLowerCase() === itemProdName.trim().toLowerCase())
    ).length;
    if (targetProd) {
      targetProd.stock_quantity = remainingCount;
      adminDataService.saveUtilityItem(targetProd);
    }

    onShowToast(t('admOpsBExt.ut_codeDeletedTitle'), t('admOpsBExt.ut_codeDeletedDesc'), 'info');
    setDeletingInventoryItem(null);
    loadData();
  };

  const handleBulkDeleteDetailConfirm = () => {
    if (selectedDetailIds.length === 0 || !detailProduct) return;
    const count = adminDataService.deleteInventoryItemsBulk(selectedDetailIds);

    const itemSku = detailProduct.id;
    const itemRealSku = detailProduct.sku;
    const itemProdName = detailProduct.title;
    const remainingCount = adminDataService.getInventory({ status: 'AVAILABLE' }).filter(
      (i) => (itemSku && i.sku === itemSku) || (itemRealSku && i.sku === itemRealSku) || (itemProdName && i.productName && i.productName.trim().toLowerCase() === itemProdName.trim().toLowerCase())
    ).length;
    detailProduct.stock_quantity = remainingCount;
    adminDataService.saveUtilityItem(detailProduct);

    onShowToast(t('admOpsBExt.ut_bulkDeletedTitle'), t('admOpsBExt.ut_bulkDeletedDesc', { count, title: detailProduct.title }), 'success');
    setSelectedDetailIds([]);
    setIsBulkDeleteDetailOpen(false);
    loadData();
  };

  // Toggle Out of Stock / In Stock
  const handleToggleStock = (prod: UtilityProduct) => {
    const res = adminDataService.toggleProductStock(prod.id, 'utility');
    if (res.success) {
      onShowToast(
        res.isNowInStock ? t('admOpsBExt.ut_reopenedTitle') : t('admOpsBExt.ut_markedOosTitle'),
        res.isNowInStock
          ? t('admOpsBExt.ut_reopenedDesc', { title: prod.title, count: res.count })
          : t('admOpsBExt.ut_markedOosDesc', { title: prod.title }),
        res.isNowInStock ? 'success' : 'info'
      );
      loadData();
    }
  };

  // Filter & Search with smart Vietnamese matching
  const filteredUtilities = utilities.filter((p) => {
    if (categoryFilter !== 'ALL' && p.category !== categoryFilter) return false;
    if (!searchQuery.trim()) return true;
    return smartVietnameseMatch(
      [p.title, p.description, p.category_label, p.category, p.badge, p.instructions],
      searchQuery
    );
  }).sort((a, b) => {
    if (sortFilter === 'PRICE_ASC') return a.current_price - b.current_price;
    if (sortFilter === 'PRICE_DESC') return b.current_price - a.current_price;
    if (sortFilter === 'STOCK') return (b.stock_quantity || 0) - (a.stock_quantity || 0);
    return 0; // NEWEST default
  });

  // Calculate utility-specific stock from inventory
  const utilityIdsSet = new Set(utilities.map((u) => u.id));
  const utilityTitlesSet = new Set(utilities.map((u) => u.title));
  const totalAvailableStock = inventory.filter(
    (i) => (i.sku && utilityIdsSet.has(i.sku)) || (i.productName && utilityTitlesSet.has(i.productName))
  ).filter((i) => i.status === 'AVAILABLE').length;

  const totalSoldStock = inventory.filter(
    (i) => (i.sku && utilityIdsSet.has(i.sku)) || (i.productName && utilityTitlesSet.has(i.productName))
  ).filter((i) => i.status === 'SOLD').length;

  const categories = [
    { id: 'ALL', label: t('admOpsBExt.ut_catAll'), icon: Layers, emoji: '📦' },
    ...categoriesList.map((c) => {
      let IconComp: any = Tag;
      if (c.id === 'account') IconComp = Tv;
      else if (c.id === 'key') IconComp = KeyRound;
      else if (c.id === 'tool') IconComp = Wrench;
      else if (c.id === 'service') IconComp = Server;
      return {
        id: c.id,
        label: c.label,
        icon: IconComp,
        emoji: c.icon || '✨',
        isSystem: c.isSystem,
      };
    }),
  ];

  const getCategoryIcon = (cat?: string) => {
    const found = categoriesList.find((c) => c.id === cat);
    if (found && found.icon) return found.icon;
    switch (cat) {
      case 'account':
        return '📺';
      case 'key':
        return '🔑';
      case 'tool':
        return '🛠️';
      case 'service':
        return '🖥️';
      default:
        return '✨';
    }
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Subtab Switcher */}
      <div className="flex items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        <button
          type="button"
          onClick={() => setSubTab('utilities')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            subTab === 'utilities'
              ? 'bg-indigo-600 text-white shadow-sm'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          <Wrench className="w-3.5 h-3.5" />
          <span>{t('admOpsBExt.ut_tabUtilities')}</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-black/20 text-white font-mono">
            {utilities.length}
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('wheel')}
          className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
            subTab === 'wheel'
              ? 'bg-gradient-to-r from-amber-500 to-orange-500 text-white shadow-sm'
              : 'bg-white dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 hover:bg-slate-50'
          }`}
        >
          <Dices className="w-3.5 h-3.5 text-amber-400" />
          <span>🎡 {t('admOpsBExt.ut_tabWheel')}</span>
        </button>
      </div>

      {subTab === 'wheel' ? (
        <LuckyWheelAdminManager onShowToast={onShowToast} contextTitle={t('admOpsBExt.ut_contextTitle')} />
      ) : (
        <>
          {/* Top Header Card (Matching CodeInventoryModule) */}
      <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm">
        <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 border-b border-slate-100 pb-5 dark:border-slate-800">
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>{t('admOpsBExt.ut_headerTitle')}</span>
              <span className="text-xs bg-indigo-50 text-indigo-600 px-2 py-0.5 rounded-full dark:bg-indigo-950/50 dark:text-indigo-400 font-mono">
                {t('admOpsBExt.ut_pkgCountBadge', { count: utilities.length })}
              </span>
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('admOpsBExt.ut_headerDesc')}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Search */}
            <div className="relative min-w-[220px]">
              <Search className="h-4 w-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('admOpsBExt.ut_searchPlaceholder')}
                className="w-full rounded-xl border border-slate-200 bg-white pl-9 pr-8 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer p-0.5"
                  title={t('admOpsBExt.ut_clearSearch')}
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Sort */}
            <select
              value={sortFilter}
              onChange={(e) => setSortFilter(e.target.value as any)}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-700 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
            >
              <option value="NEWEST">⚡ {t('admOpsBExt.ut_sortNewest')}</option>
              <option value="PRICE_ASC">{t('admOpsBExt.ut_sortPriceAsc')}</option>
              <option value="PRICE_DESC">{t('admOpsBExt.ut_sortPriceDesc')}</option>
              <option value="STOCK">{t('admOpsBExt.ut_sortStock')}</option>
            </select>

            {/* VISUAL COLUMN DISPLAY FILTERS (SOLD, IN STOCK, VIRTUAL NUMBERS) */}
            <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
              <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500 px-1 uppercase tracking-wider">{t('admOpsBExt.ut_displayLabel')}</span>
              {/* Button 1: Sold */}
              <button
                type="button"
                onClick={async () => {
                  const next = !showAdminSold;
                  setShowAdminSold(next);
                  localStorage.setItem('pine_admin_show_sold_util', String(next));
                  localStorage.setItem('pine_utilities_global_show_sold', String(next));
                  window.dispatchEvent(new CustomEvent('pine_utilities_settings_updated', { detail: { showSold: next } }));
                  window.dispatchEvent(new Event('pine_sold_count_updated'));
                  try {
                    await adminDataService.pushFullStateToKV(true);
                  } catch (e) {}
                  onShowToast(
                    t('admOpsBExt.ut_displayConfigTitle'),
                    next ? t('admOpsBExt.ut_soldShownDesc') : t('admOpsBExt.ut_soldHiddenDesc'),
                    'success'
                  );
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  showAdminSold
                    ? 'bg-amber-500 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                }`}
                title={showAdminSold ? t('admOpsBExt.ut_soldToggleHideTip') : t('admOpsBExt.ut_soldToggleShowTip')}
              >
                {showAdminSold ? <Eye className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>{t('admOpsBExt.ut_soldBtn')}</span>
              </button>

              {/* Button 2: In stock */}
              <button
                type="button"
                onClick={() => {
                  const next = !showAdminStock;
                  setShowAdminStock(next);
                  localStorage.setItem('pine_admin_show_stock_util', String(next));
                }}
                className={`px-2 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  showAdminStock
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-white line-through opacity-70'
                }`}
                title={showAdminStock ? t('admOpsBExt.ut_stockToggleHideTip') : t('admOpsBExt.ut_stockToggleShowTip')}
              >
                {showAdminStock ? <Boxes className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                <span>{t('admOpsBExt.ut_stockBtn')}</span>
              </button>

              {/* Button 3: Virtual Web Numbers (Internal Dev mode only — hidden in Production per D5) */}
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
                  title={showVirtualStats ? t('admOpsBExt.ut_virtualToggleHideTip') : t('admOpsBExt.ut_virtualToggleShowTip')}
                >
                  {showVirtualStats ? <Sparkles className="h-3 w-3" /> : <EyeOff className="h-3 w-3" />}
                  <span>{t('admOpsBExt.ut_virtualBtn')}</span>
                </button>
              )}
            </div>

            {/* VIEW MODE TOGGLE (REPRESENTATIVE GROUP VS ALL INDIVIDUAL PACKAGES) */}
            <div className="inline-flex items-center p-1 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shadow-2xs">
              <button
                type="button"
                onClick={() => {
                  setViewMode('grouped');
                  localStorage.setItem('pine_admin_util_view_mode', 'grouped');
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'grouped'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={t('admOpsBExt.ut_viewGroupedTip')}
              >
                <Layers className="h-3.5 w-3.5" />
                <span>{t('admOpsBExt.ut_viewGrouped')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setViewMode('flat');
                  localStorage.setItem('pine_admin_util_view_mode', 'flat');
                }}
                className={`px-2.5 py-1 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  viewMode === 'flat'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                }`}
                title={t('admOpsBExt.ut_viewFlatTip')}
              >
                <Tag className="h-3.5 w-3.5" />
                <span>{t('admOpsBExt.ut_viewFlat')}</span>
              </button>
            </div>

            {/* Add Random Virtual Numbers (Internal Dev mode only — hidden in Production per D5) */}
            {Boolean((import.meta as any).env?.DEV) && (
              <button
                type="button"
                onClick={handleRandomizeVirtualSoldUnder10}
                className="inline-flex items-center gap-1.5 rounded-xl border border-purple-200 bg-purple-50 hover:bg-purple-100 dark:border-purple-800 dark:bg-purple-950/50 dark:hover:bg-purple-900/50 px-3.5 py-2 text-xs font-bold text-purple-700 dark:text-purple-300 shadow-sm cursor-pointer transition-colors active:scale-95"
                title={t('admOpsBExt.ut_randVirtualBtnTip')}
              >
                <Sparkles className="h-4 w-4" />
                <span>{t('admOpsBExt.ut_randVirtualBtn')}</span>
              </button>
            )}

            {/* Create Category Button */}
            <button
              onClick={() => setIsCategoryModalOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-indigo-200 bg-indigo-50 hover:bg-indigo-100 dark:border-indigo-800 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 px-3.5 py-2 text-xs font-bold text-indigo-700 dark:text-indigo-300 shadow-sm cursor-pointer transition-colors"
              title={t('admOpsBExt.ut_createCatBtnTip')}
            >
              <FolderPlus className="h-4 w-4" />
              <span>{t('admOpsBExt.ut_createCatBtn')}</span>
            </button>

            {/* Create Product Button */}
            <button
              onClick={handleOpenCreateProduct}
              className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-4 py-2 text-xs font-bold text-white shadow hover:opacity-95 cursor-pointer"
            >
              <Plus className="h-4 w-4" />
              <span>{t('admOpsBExt.ut_createPkgBtn')}</span>
            </button>
          </div>
        </div>

        {/* Category Tabs Filter */}
        <div className="mt-4 flex flex-wrap items-center gap-1.5 border-b border-slate-100 pb-4 dark:border-slate-800">
          {categories.map((cat) => {
            const Icon = cat.icon;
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
                {cat.id === 'ALL' ? <Icon className="w-3.5 h-3.5" /> : <span>{cat.emoji || '✨'}</span>}
                <span>{cat.label}</span>
              </button>
            );
          })}

          <button
            onClick={() => setIsCategoryModalOpen(true)}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-indigo-50 hover:bg-indigo-100 text-indigo-700 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/60 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800/80 transition-all cursor-pointer shadow-sm ml-1"
            title={t('admOpsBExt.ut_addCatTip')}
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t('admOpsBExt.ut_addCatBtn')}</span>
          </button>
        </div>

        {/* Mini KPI Bar */}
        <div className="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_kpiTotalPkgs')}</span>
            <strong className="text-slate-800 dark:text-slate-200 font-mono text-sm">{utilities.length}</strong>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_kpiAvailable')}</span>
            <strong className="text-emerald-600 dark:text-emerald-400 font-mono text-sm">{t('admOpsBExt.ut_codesCount', { count: totalAvailableStock })}</strong>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_kpiSold')}</span>
            <strong className="text-indigo-600 dark:text-indigo-400 font-mono text-sm">{t('admOpsBExt.ut_codesCount', { count: totalSoldStock })}</strong>
          </div>
          <div className="bg-slate-50 dark:bg-slate-800/40 p-3 rounded-xl border border-slate-100 dark:border-slate-800">
            <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_kpiRate')}</span>
            <strong className="text-purple-600 dark:text-purple-400 font-bold text-xs">{t('admOpsBExt.ut_kpiRateVal')}</strong>
          </div>
        </div>
      </div>

      {/* Product Cards Grid (Matching CodeInventoryModule) */}
      {viewMode === 'grouped' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groupUtilitiesByTheme(filteredUtilities).map((parentUtil) => {
            const pkgs = getProductPackages(parentUtil);
            const pkgIdSet = new Set(pkgs.map((p) => p.id));
            const pkgNameSet = new Set(pkgs.map((p) => p.name.trim().toLowerCase()));

            const groupAvailableStock = inventory.filter(
              (i) =>
                ((i.sku && pkgIdSet.has(i.sku)) ||
                  (i.productName && pkgNameSet.has(i.productName.trim().toLowerCase()))) &&
                i.status === 'AVAILABLE'
            ).length;

            const groupSoldStock = inventory.filter(
              (i) =>
                ((i.sku && pkgIdSet.has(i.sku)) ||
                  (i.productName && pkgNameSet.has(i.productName.trim().toLowerCase()))) &&
                i.status === 'SOLD'
            ).length;

            const minPrice = Math.min(...pkgs.map((p) => p.price));

            return (
              <div
                key={parentUtil.id}
                className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900 shadow-sm hover:border-indigo-500/50 transition-all flex flex-col justify-between space-y-3 group"
              >
                <div>
                  {/* Header Badge */}
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800">
                        {getCategoryIcon(parentUtil.category)} {parentUtil.category_label || t('admOpsBExt.ut_catFallbackUpper')}
                      </span>
                      {parentUtil.badge && (
                        <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                          {parentUtil.badge}
                        </span>
                      )}
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-md bg-purple-50 text-purple-700 dark:bg-purple-950/50 dark:text-purple-300 border border-purple-200 dark:border-purple-800 font-mono">
                        {t('admOpsBExt.ut_subPkgOptionCount', { count: pkgs.length })}
                      </span>
                    </div>

                    <span
                      className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        groupAvailableStock > 0
                          ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                          : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                      }`}
                    >
                      {groupAvailableStock > 0 ? t('admOpsBExt.ut_statusOnSale') : t('admOpsBExt.ut_statusOutOfStock')}
                    </span>
                  </div>

                  {/* Body Content */}
                  <div className="mt-3 flex items-start gap-3">
                    <div className="h-12 w-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                      <img
                        src={parentUtil.cover_image_url || parentUtil.icon_url || '/package-placeholder.svg'}
                        alt={parentUtil.title}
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
                        {parentUtil.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 mt-0.5 leading-snug">
                        {parentUtil.description || t('admOpsBExt.ut_groupedDefaultDesc')}
                      </p>
                    </div>
                  </div>

                  {/* Overview Price & Stock */}
                  <div className="mt-2.5 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                    <div>
                      <div className="flex items-baseline gap-1.5">
                        <span className="text-[11px] text-slate-400 font-medium">{t('admOpsBExt.ut_priceFrom')}</span>
                        <span className="font-mono text-base font-black text-amber-500 dark:text-amber-400">
                          {formatCurrency(minPrice)}
                        </span>
                      </div>
                      <span className="text-[10px] font-bold text-indigo-500 font-mono">
                        {t('admOpsBExt.ut_convertLabel', { core: formatCore(minPrice) })}
                      </span>
                    </div>

                    <div className="text-right space-y-0.5 font-mono text-[11px]">
                      {showAdminStock && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admOpsBExt.ut_totalStockLabel')}</span>
                          <strong className={`text-xs ${groupAvailableStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {groupAvailableStock > 0 ? t('admOpsBExt.ut_codesCount', { count: groupAvailableStock }) : t('admOpsBExt.ut_outOfStockShort')}
                          </strong>
                        </div>
                      )}
                      {showAdminSold && (
                        <div>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admOpsBExt.ut_totalSoldLabel')}</span>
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
                        <span>{t('admOpsBExt.ut_subPkgListTitle', { count: pkgs.length })}</span>
                      </span>
                    </div>

                    <div className="space-y-1.5 max-h-[300px] overflow-y-auto pr-1">
                      {pkgs.map((pkg) => {
                        const originalProd = utilities.find((u) => u.id === pkg.id) || parentUtil;
                        const subStock = inventory.filter(
                          (i) =>
                            (i.sku === pkg.id ||
                              (originalProd.sku && i.sku === originalProd.sku) ||
                              (i.productName && i.productName.trim().toLowerCase() === originalProd.title.trim().toLowerCase())) &&
                            i.status === 'AVAILABLE'
                        ).length;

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
                                  {subStock > 0 ? t('admOpsBExt.ut_subStockCount', { count: subStock }) : t('admOpsBExt.ut_outOfCodes')}
                                </span>
                              </div>

                              <div className="flex items-center gap-2 mt-0.5 font-mono text-[11px]">
                                <span className="font-bold text-amber-600 dark:text-amber-400">
                                  {formatCurrency(pkg.price)}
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
                                title={t('admOpsBExt.ut_btnImportSubTip')}
                              >
                                <Upload className="w-2.5 h-2.5" />
                                <span>{t('admOpsBExt.ut_btnImportSub')}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenDetail(originalProd)}
                                className="px-2 py-1 rounded-lg bg-teal-50 hover:bg-teal-100 text-teal-700 dark:bg-teal-950/50 dark:hover:bg-teal-900/50 dark:text-teal-300 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1 shadow-2xs"
                                data-testid="btn-util-inventory-detail"
                                title={t('admOpsBExt.ut_btnStockDetailTip')}
                              >
                                <Boxes className="w-2.5 h-2.5" />
                                <span>{t('admOpsBExt.ut_btnStockDetail')}</span>
                              </button>

                              {isDevMode && (
                                <button
                                  type="button"
                                  onClick={() => setFomoAdjustProduct(originalProd)}
                                  className="px-1.5 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-0.5 border border-amber-500/20"
                                  data-testid="btn-quick-fomo-util"
                                  aria-label={t('admOpsBExt.ut_fomoAriaLabel')}
                                  title={t('admOpsBExt.ut_fomoSubTip')}
                                >
                                  <Sparkles className="w-2.5 h-2.5 text-amber-500" />
                                  <span>{t('admOpsBExt.ut_btnVirtualShort')}</span>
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
                                title={subStock > 0 ? t('admOpsBExt.ut_markOosTip') : t('admOpsBExt.ut_reopenSaleTip')}
                              >
                                {subStock > 0 ? <Ban className="w-2.5 h-2.5" /> : <CheckCircle2 className="w-2.5 h-2.5" />}
                              </button>

                              <button
                                type="button"
                                onClick={() => handleOpenEditProduct(originalProd)}
                                className="px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 dark:bg-slate-700 dark:hover:bg-slate-600 dark:text-slate-200 text-[10px] font-bold transition-colors cursor-pointer flex items-center gap-1"
                                title={t('admOpsBExt.ut_editPkgTip')}
                              >
                                <Edit2 className="w-2.5 h-2.5" />
                                <span>{t('admOpsBExt.ut_btnEdit')}</span>
                              </button>

                              <button
                                type="button"
                                onClick={() => setDeletingProduct(originalProd)}
                                className="px-1.5 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 text-[10px] font-bold transition-colors cursor-pointer"
                                title={t('admOpsBExt.ut_deletePkgSubTip')}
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
        {filteredUtilities.map((prod) => {
          const productStockCount = inventory.filter(
            (i) => (i.sku === prod.id || (prod.sku && i.sku === prod.sku) || (i.productName && i.productName.trim().toLowerCase() === prod.title.trim().toLowerCase())) && i.status === 'AVAILABLE'
          ).length;
          const displayStock = productStockCount;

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
                      {getCategoryIcon(prod.category)} {prod.category_label || (prod.category ? prod.category.toUpperCase() : t('admOpsBExt.ut_catFallbackUpper'))}
                    </span>
                    {prod.badge && (
                      <span className="text-[9px] font-bold px-1.5 py-0.2 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-400 border border-amber-200 dark:border-amber-800">
                        {prod.badge}
                      </span>
                    )}
                    {prod.show_guide_link !== false && (() => {
                      const count = (Array.isArray(prod.guide_links) && prod.guide_links.length > 0)
                        ? prod.guide_links.filter((l) => l && (l.url?.trim() || l.text?.trim())).length
                        : (prod.guide_url?.trim() ? 1 : 0);
                      if (count === 0) return null;
                      return (
                        <span className="inline-flex items-center gap-1 text-[9px] font-semibold px-1.5 py-0.2 rounded-full bg-teal-50 text-teal-600 dark:bg-teal-950/40 dark:text-teal-400 border border-teal-200 dark:border-teal-800" title={t('admOpsBExt.ut_guideLinkCountTip', { count })}>
                          <Link2 className="w-2.5 h-2.5" />
                          {count > 1 ? t('admOpsBExt.ut_guideCountShort', { count }) : t('admOpsBExt.ut_hasGuideShort')}
                        </span>
                      );
                    })()}
                  </div>
                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-bold ${
                      prod.is_active !== false && displayStock > 0
                        ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800'
                        : 'bg-rose-50 text-rose-600 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-800'
                    }`}
                  >
                    {prod.is_active !== false && displayStock > 0 ? t('admOpsBExt.ut_statusOnSale') : t('admOpsBExt.ut_statusOutOfStock')}
                  </span>
                </div>

                {/* Body Content */}
                <div className="mt-2.5 flex items-center gap-3">
                  <div className="h-11 w-11 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 shrink-0">
                    <img
                      src={prod.cover_image_url || prod.icon_url || '/package-placeholder.svg'}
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
                      {prod.description || t('admOpsBExt.ut_flatDefaultDesc')}
                    </p>
                  </div>
                </div>

                {/* Price & Stock Display */}
                <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
                  <div>
                    <div className="flex items-baseline gap-1.5">
                      <span className="font-mono text-sm font-black text-amber-500 dark:text-amber-400">
                        {formatCurrency(prod.current_price)}
                      </span>
                      {prod.original_price > prod.current_price && (
                        <>
                          <span className="font-mono text-[10px] text-slate-400 line-through">
                            {formatCurrency(prod.original_price)}
                          </span>
                          <span className="text-[9px] font-bold text-rose-500">
                            -{prod.discount_percent}%
                          </span>
                        </>
                      )}
                    </div>
                    <span className="text-[9px] font-bold text-indigo-500 font-mono">
                      {t('admOpsBExt.ut_convertLabel', { core: formatCore(prod.current_price) })}
                    </span>
                  </div>

                  <div className="text-right space-y-0.5">
                    {/* Layer 1: Real Inventory */}
                    <div className="text-[11px] font-mono">
                      {showAdminStock && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admOpsBExt.ut_stockPrefix')}</span>
                          <strong className={`text-xs ${displayStock > 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400 font-bold'}`}>
                            {displayStock > 0 ? t('admOpsBExt.ut_codesCount', { count: displayStock }) : t('admOpsBExt.ut_outOfStockShort')}
                          </strong>
                        </>
                      )}
                      {showAdminStock && showAdminSold && <span className="text-slate-400 font-sans text-[10px] ml-1">| </span>}
                      {showAdminSold && (
                        <>
                          <span className="text-slate-400 font-sans text-[10px]">{t('admOpsBExt.ut_soldPrefix')}</span>
                          <strong className="text-slate-700 dark:text-slate-300 text-xs">{prod.sold_count || 0}</strong>
                        </>
                      )}
                      {!showAdminStock && !showAdminSold && (
                        <span className="text-[10px] text-slate-400 italic">{t('admOpsBExt.ut_hiddenStockSold')}</span>
                      )}
                    </div>

                    {/* Layer 2: Web FOMO (Only shown when Virtual Numbers toggle is enabled in DEV mode) */}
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
                              {t('admOpsBExt.ut_webRemainCount', { count: webStock })}
                            </span>
                          )}
                          {showAdminStock && showAdminSold && <span className="text-slate-300 dark:text-slate-600">|</span>}
                          {showAdminSold && (
                            <span className="text-amber-600 dark:text-amber-400 font-bold">
                              {t('admOpsBExt.ut_webSoldCount', { count: webSold })}
                            </span>
                          )}
                          {(isStockFomoDiff || isSoldFomoDiff) && (
                            <span className="inline-flex items-center px-1 rounded text-[8px] font-bold bg-purple-500/10 text-purple-600 dark:text-purple-400 border border-purple-500/20" title={t('admOpsBExt.ut_fomoActiveTip')}>
                              {t('admOpsBExt.ut_virtualBadge')}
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
                    <span>{t('admOpsBExt.ut_btnImportFlat')}</span>
                  </button>

                  <button
                    data-testid="btn-util-inventory-detail-flat"
                    onClick={() => handleOpenDetail(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 text-[11px] font-bold transition-colors cursor-pointer"
                  >
                    <Boxes className="h-3 w-3 text-teal-600 dark:text-teal-400" />
                    <span>{t('admOpsBExt.ut_btnDetailFlat')}</span>
                  </button>

                  {/* ADJUST VIRTUAL NUMBERS BUTTON (DEV-ONLY in Production) */}
                  {isDevMode && (
                    <button
                      type="button"
                      data-testid="btn-quick-fomo-util-flat"
                      aria-label={t('admOpsBExt.ut_fomoAriaLabel')}
                      onClick={() => setFomoAdjustProduct(prod)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 text-[11px] font-bold transition-colors cursor-pointer border border-amber-500/25 shadow-xs"
                      title={t('admOpsBExt.ut_fomoFlatTip')}
                    >
                      <Sparkles className="h-3 w-3 text-amber-500" />
                      <span>{t('admOpsBExt.ut_btnVirtualShort')}</span>
                    </button>
                  )}

                  {/* Toggle Out of Stock / In Stock Button */}
                  <button
                    type="button"
                    onClick={() => handleToggleStock(prod)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold transition-all cursor-pointer ${
                      displayStock > 0
                        ? 'bg-rose-50 hover:bg-rose-100 text-rose-700 dark:bg-rose-950/40 dark:text-rose-400 border border-rose-200 dark:border-rose-900/50'
                        : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900/50'
                    }`}
                    title={displayStock > 0 ? t('admOpsBExt.ut_clickMarkOosTip') : t('admOpsBExt.ut_clickReopenTip')}
                  >
                    {displayStock > 0 ? (
                      <>
                        <Ban className="h-3 w-3 text-rose-600 dark:text-rose-400" />
                        <span>{t('admOpsBExt.ut_outOfStockShort')}</span>
                      </>
                    ) : (
                      <>
                        <CheckCircle2 className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        <span>{t('admOpsBExt.ut_inStockShort')}</span>
                      </>
                    )}
                  </button>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    onClick={() => handleOpenEditProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-600 dark:bg-indigo-950/50 dark:hover:bg-indigo-900/50 dark:text-indigo-400 border border-indigo-200 dark:border-indigo-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title={t('admOpsBExt.ut_editUtilPkgTip')}
                  >
                    <Edit2 className="h-3 w-3" />
                    <span>{t('admOpsBExt.ut_btnEdit')}</span>
                  </button>
                  <button
                    onClick={() => setDeletingProduct(prod)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-rose-50 hover:bg-rose-100 text-rose-600 dark:bg-rose-950/50 dark:hover:bg-rose-900/50 dark:text-rose-400 border border-rose-200 dark:border-rose-800 text-[11px] font-bold transition-all cursor-pointer shadow-2xs"
                    title={t('admOpsBExt.ut_deleteUtilPkgTip')}
                  >
                    <Trash2 className="h-3 w-3" />
                    <span>{t('admOpsBExt.ut_btnDelete')}</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>
      )}
      </>
      )}

      {/* CREATE / EDIT PRODUCT MODAL (WITH COMPRESSED IMAGE UPLOAD) */}
      <FormModal
        isOpen={isProductModalOpen}
        onClose={() => setIsProductModalOpen(false)}
        title={editingProduct ? t('admOpsBExt.ut_modalEditTitle') : t('admOpsBExt.ut_modalCreateTitle')}
        subtitle={t('admOpsBExt.ut_modalProductSub')}
        maxWidth="lg"
      >
        <form onSubmit={handleProductSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.ut_lblCategory')} <span className="text-rose-500">*</span>
                </label>
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(true)}
                  className="text-[11px] font-semibold text-indigo-600 dark:text-indigo-400 hover:text-indigo-700 dark:hover:text-indigo-300 flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="h-3 w-3" />
                  {t('admOpsBExt.ut_btnCreateCatInline')}
                </button>
              </div>
              <select
                value={productForm.category}
                onChange={(e) => handleFormCategoryChange(e.target.value)}
                className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer"
              >
                {categoriesList.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.icon ? `${cat.icon} ` : ''}{cat.label}
                  </option>
                ))}
                {!categoriesList.some((c) => c.id === productForm.category) && productForm.category && (
                  <option value={productForm.category}>{productForm.category_label || productForm.category}</option>
                )}
              </select>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblPkgTitle')} <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                required
                value={productForm.title}
                onChange={(e) => setProductForm((p) => ({ ...p, title: e.target.value }))}
                placeholder={t('admOpsBExt.ut_phPkgTitle')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblOriginalPrice')} <span className="text-rose-500">*</span>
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
                placeholder={t('admOpsBExt.ut_phOriginalPrice')}
                className="mt-1 w-full font-mono font-bold rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblDiscount')}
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
            <span className="text-slate-500 dark:text-slate-400 text-[11px]">{t('admOpsBExt.ut_lblActualPrice')}</span>
            <span className="font-mono font-bold text-emerald-600 dark:text-emerald-400 text-sm">
              {formatCurrency(
                productForm.discount_percent > 0
                  ? Math.round((productForm.original_price || 0) * (1 - (productForm.discount_percent || 0) / 100))
                  : (productForm.original_price || 0)
              )}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblBadge')}
              </label>
              <input
                type="text"
                value={productForm.badge}
                onChange={(e) => setProductForm((p) => ({ ...p, badge: e.target.value }))}
                placeholder={t('admOpsBExt.ut_phBadge')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblSaleStatus')}
              </label>
              <select
                value={productForm.is_active ? 'ACTIVE' : 'INACTIVE'}
                onChange={(e) => setProductForm((p) => ({ ...p, is_active: e.target.value === 'ACTIVE' }))}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer"
              >
                <option value="ACTIVE">🟢 {t('admOpsBExt.ut_optActive')}</option>
                <option value="INACTIVE">🔴 {t('admOpsBExt.ut_optInactive')}</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admOpsBExt.ut_lblDescription')}
            </label>
            <textarea
              rows={2}
              value={productForm.description}
              onChange={(e) => setProductForm((p) => ({ ...p, description: e.target.value }))}
              placeholder={t('admOpsBExt.ut_phDescription')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div>
            <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {t('admOpsBExt.ut_lblInstructions')}
            </label>
            <textarea
              rows={2}
              value={productForm.instructions}
              onChange={(e) => setProductForm((p) => ({ ...p, instructions: e.target.value }))}
              placeholder={t('admOpsBExt.ut_phInstructions')}
              className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          {/* Compressed Image Gallery Upload Component */}
          <ProductGalleryUpload
            label={t('admOpsBExt.ut_lblGallery')}
            images={productForm.product_images || []}
            onChange={(imgs) => {
              setProductForm((p) => ({
                ...p,
                product_images: imgs,
                cover_image_url: imgs[0] || '',
              }));
            }}
            helperText={t('admOpsBExt.ut_galleryHelper')}
          />

          {/* Sold Count & Virtual Display Configuration */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  {t('admOpsBExt.ut_lblShowSold')}
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('admOpsBExt.ut_descShowSold')}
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
                  <span>{t('admOpsBExt.ut_lblVirtualSold')}</span>
                  <span className="text-[11px] text-indigo-600 dark:text-indigo-400 font-normal">
                    {t('admOpsBExt.ut_virtualSoldPreview', {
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
                <Link2 className="w-4 h-4 text-teal-500" />
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {t('admOpsBExt.ut_lblGuideLinks')}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('admOpsBExt.ut_descGuideLinks')}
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
                <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-slate-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-teal-600"></div>
              </label>
            </div>

            {productForm.show_guide_link && (
              <div className="space-y-3 pt-1">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.ut_guideLinksCount', { count: productForm.guide_links.length })}
                  </span>
                  <button
                    type="button"
                    onClick={handleAddGuideLink}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-50 text-teal-600 hover:bg-teal-100 dark:bg-teal-950/50 dark:text-teal-400 dark:hover:bg-teal-900/50 text-[11px] font-bold cursor-pointer transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{t('admOpsBExt.ut_btnAddGuideLink')}</span>
                  </button>
                </div>

                <div className="space-y-2.5">
                  {productForm.guide_links.map((linkItem, idx) => (
                    <div
                      key={linkItem.id || idx}
                      className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700/80 space-y-2 relative group"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-[11px] font-bold text-teal-600 dark:text-teal-400 flex items-center gap-1.5">
                          <span>{t('admOpsBExt.ut_guideLinkItem', { index: idx + 1 })}</span>
                        </span>
                        {productForm.guide_links.length > 1 && (
                          <button
                            type="button"
                            onClick={() => handleRemoveGuideLink(idx)}
                            className="p-1 rounded-md text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/40 cursor-pointer transition-colors"
                            title={t('admOpsBExt.ut_removeGuideLinkTip')}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            {t('admOpsBExt.ut_lblGuideText')}
                          </label>
                          <input
                            type="text"
                            value={linkItem.text}
                            onChange={(e) => handleUpdateGuideLink(idx, 'text', e.target.value)}
                            placeholder={t('admOpsBExt.ut_phGuideText')}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>

                        <div>
                          <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                            {t('admOpsBExt.ut_lblGuideUrl')}
                          </label>
                          <input
                            type="text"
                            value={linkItem.url}
                            onChange={(e) => handleUpdateGuideLink(idx, 'url', e.target.value)}
                            placeholder={t('admOpsBExt.ut_phGuideUrl')}
                            className="w-full rounded-lg border border-slate-200 bg-slate-50 dark:bg-slate-800 p-2 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:text-white"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="p-2.5 rounded-lg bg-teal-50/60 dark:bg-teal-950/30 border border-teal-100 dark:border-teal-900/40 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed space-y-1">
                  <p>
                    💡 <strong>{t('admOpsBExt.ut_guideTip1Title')}</strong> {t('admOpsBExt.ut_guideTip1Body')}
                  </p>
                  <p>
                    🔗 {t('admOpsBExt.ut_guideTip2Body')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Warranty Configuration (Warranty Commitment) */}
          <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/80 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                <div>
                  <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                    {t('admOpsBExt.ut_lblWarranty')}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {t('admOpsBExt.ut_descWarranty')}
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
                  {t('admOpsBExt.ut_lblWarrantyText')}
                </label>
                <input
                  type="text"
                  value={productForm.warranty_text}
                  onChange={(e) => setProductForm((p) => ({ ...p, warranty_text: e.target.value }))}
                  placeholder={t('admOpsBExt.ut_phWarrantyText')}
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
              {t('admOpsBExt.ut_btnCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Check className="h-4 w-4" />
              <span>{editingProduct ? t('admOpsBExt.ut_btnUpdatePkg') : t('admOpsBExt.ut_btnCreatePkg')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* BATCH IMPORT MODAL (BULK STOCK IMPORT) */}
      <FormModal
        isOpen={isBatchOpen}
        onClose={() => setIsBatchOpen(false)}
        title={t('admOpsBExt.ut_modalBatchTitle', { title: selectedProductForBatch?.title || '' })}
        subtitle={t('admOpsBExt.ut_modalBatchSub')}
        maxWidth="lg"
      >
        <form onSubmit={handleBatchSubmit} className="space-y-4">
          <div className="rounded-xl bg-slate-50 dark:bg-slate-800/60 p-3 text-xs flex items-center justify-between">
            <div>
              <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_lblBatchProd')}</span>
              <strong className="text-slate-900 dark:text-white font-bold">{selectedProductForBatch?.title}</strong>
            </div>
            <div className="text-right font-mono">
              <span className="text-slate-400 block text-[11px]">{t('admOpsBExt.ut_lblBatchPrice')}</span>
              <strong className="text-emerald-600 font-bold">{formatCurrency(batchPrice)}</strong>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.ut_lblBatchList')} <span className="text-rose-500">*</span>
              </label>
              <span className="text-[10px] font-mono text-indigo-600 font-bold">
                {t('admOpsBExt.ut_detectedCodes', { count: batchLines.split('\n').filter((l) => l.trim()).length })}
              </span>
            </div>
            <textarea
              required
              rows={8}
              value={batchLines}
              onChange={(e) => setBatchLines(e.target.value)}
              placeholder={t('admOpsBExt.ut_phBatchList')}
              className="mt-1 w-full font-mono text-xs rounded-xl border border-slate-200 bg-white p-3 text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setIsBatchOpen(false)}
              className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 cursor-pointer"
            >
              {t('admOpsBExt.ut_btnCancel')}
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:bg-indigo-700 cursor-pointer"
            >
              <Upload className="h-4 w-4" />
              <span>{t('admOpsBExt.ut_btnImportAll')}</span>
            </button>
          </div>
        </form>
      </FormModal>

      {/* DETAILED INVENTORY MODAL */}
      <FormModal
        isOpen={isDetailOpen}
        onClose={() => {
          setIsDetailOpen(false);
          setSelectedDetailIds([]);
        }}
        title={t('admOpsBExt.ut_modalDetailTitle', { title: detailProduct?.title || '' })}
        subtitle={t('admOpsBExt.ut_modalDetailSub')}
        maxWidth="xl"
      >
        <div className="space-y-4">
          {detailProduct && (() => {
            const productCodes = inventory
              .filter((i) => i.sku === detailProduct.id || (detailProduct.sku && i.sku === detailProduct.sku) || (i.productName && detailProduct.title && i.productName.trim().toLowerCase() === detailProduct.title.trim().toLowerCase()))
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
                      <span>{t('admOpsBExt.ut_selectAllCodes', { count: productCodes.length })}</span>
                    </label>

                    <div className="hidden sm:flex items-center gap-2 text-[11px] font-mono">
                      <span className="px-2 py-0.5 rounded-md bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400 font-bold border border-emerald-200 dark:border-emerald-800/50">
                        {t('admOpsBExt.ut_availBadge', { count: availCount })}
                      </span>
                      <span className="px-2 py-0.5 rounded-md bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300 font-bold">
                        {t('admOpsBExt.ut_soldBadge', { count: soldCount })}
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
                      <span>{t('admOpsBExt.ut_btnBulkDelete', { count: selectedDetailIds.length })}</span>
                    </button>
                  )}
                </div>

                {/* List of Codes */}
                <div className="max-h-[55vh] overflow-y-auto space-y-2">
                  {productCodes.length === 0 ? (
                    <div className="p-8 text-center text-slate-400 text-xs">
                      {t('admOpsBExt.ut_emptyDetail')}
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
                          <div className="flex items-center gap-3 min-w-0 flex-1 mr-2">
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
                              className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 dark:border-slate-700 dark:bg-slate-800 shrink-0"
                            />
                            <span className="font-mono font-bold text-indigo-600 dark:text-indigo-400 bg-white dark:bg-slate-900 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 truncate max-w-sm">
                              {item.codeValue}
                            </span>
                            {item.serial && (
                              <span className="text-[11px] font-mono text-slate-400 shrink-0">
                                {t('admOpsBExt.ut_serialNote', { serial: item.serial })}
                              </span>
                            )}
                          </div>

                          <div className="flex items-center gap-2 shrink-0">
                            <span
                              className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                                item.status === 'AVAILABLE'
                                  ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400'
                                  : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {item.status === 'AVAILABLE' ? t('admOpsBExt.ut_statusAvail') : t('admOpsBExt.ut_statusSold')}
                            </span>

                            <button
                              type="button"
                              onClick={() => handleCopy(item.codeValue, item.id)}
                              className="p-1 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer"
                              title={t('admOpsBExt.ut_btnCopyTip')}
                            >
                              {copiedId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
                            </button>

                            <button
                              type="button"
                              onClick={() => setDeletingInventoryItem(item)}
                              className="p-1 rounded text-slate-400 hover:text-rose-500 cursor-pointer"
                              title={t('admOpsBExt.ut_btnDeleteCodeTip')}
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
              {t('admOpsBExt.ut_btnClose')}
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Product Modal */}
      <ConfirmModal
        isOpen={!!deletingProduct}
        onClose={() => setDeletingProduct(null)}
        onConfirm={handleDeleteProductConfirm}
        title={t('admOpsBExt.ut_confirmDelPkgTitle')}
        message={t('admOpsBExt.ut_confirmDelPkgMsg', { title: deletingProduct?.title || '' })}
        confirmText={t('admOpsBExt.ut_confirmDelPkgBtn')}
        variant="danger"
      />

      {/* Delete Single Code Modal */}
      <ConfirmModal
        isOpen={!!deletingInventoryItem}
        onClose={() => setDeletingInventoryItem(null)}
        onConfirm={handleDeleteInventoryConfirm}
        title={t('admOpsBExt.ut_confirmDelCodeTitle')}
        message={t('admOpsBExt.ut_confirmDelCodeMsg', { code: deletingInventoryItem?.codeValue || '' })}
        confirmText={t('admOpsBExt.ut_confirmDelCodeBtn')}
        variant="danger"
      />

      {/* Delete Bulk Inventory Codes Modal */}
      <ConfirmModal
        isOpen={isBulkDeleteDetailOpen}
        onClose={() => setIsBulkDeleteDetailOpen(false)}
        onConfirm={handleBulkDeleteDetailConfirm}
        title={t('admOpsBExt.ut_confirmBulkDelTitle')}
        message={t('admOpsBExt.ut_confirmBulkDelMsg', { count: selectedDetailIds.length, title: detailProduct?.title || '' })}
        confirmText={t('admOpsBExt.ut_confirmBulkDelBtn', { count: selectedDetailIds.length })}
        variant="danger"
      />

      {/* DUPLICATE CODES WARNING MODAL */}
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

      {/* UTILITY CATEGORIES MANAGEMENT MODAL */}
      <FormModal
        isOpen={isCategoryModalOpen}
        onClose={() => setIsCategoryModalOpen(false)}
        title={t('admOpsBExt.ut_modalCatTitle')}
        subtitle={t('admOpsBExt.ut_modalCatSub')}
        maxWidth="lg"
      >
        <div className="space-y-6">
          {/* Add new form */}
          <form onSubmit={handleCreateCategory} className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-700/60 space-y-3">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
              <FolderPlus className="h-4 w-4 text-indigo-500" />
              {t('admOpsBExt.ut_catFormTitle')}
            </h4>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-8">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  {t('admOpsBExt.ut_lblCatName')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCatName}
                  onChange={(e) => setNewCatName(e.target.value)}
                  placeholder={t('admOpsBExt.ut_phCatName')}
                  className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div className="sm:col-span-4">
                <label className="text-[11px] font-semibold text-slate-600 dark:text-slate-400 block mb-1">
                  {t('admOpsBExt.ut_lblCatIcon')}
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
                    {['✨', '🤖', '🎮', '💎', '⚡', '🌐', '🚀', '📦'].map((emoji) => (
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
                {t('admOpsBExt.ut_btnAddCatSubmit')}
              </button>
            </div>
          </form>

          {/* Existing categories list */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h4 className="text-xs font-bold text-slate-800 dark:text-slate-200">
                {t('admOpsBExt.ut_catListTitle', { count: categoriesList.length })}
              </h4>
              <span className="text-[11px] text-slate-400">
                {t('admOpsBExt.ut_catListProtectNote')}
              </span>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 border border-slate-200 dark:border-slate-700/60 rounded-2xl overflow-hidden bg-white dark:bg-slate-900">
              {categoriesList.map((cat) => {
                const count = utilities.filter((u) => u.category === cat.id).length;
                return (
                  <div
                    key={cat.id}
                    className="flex items-center justify-between p-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition"
                  >
                    <div className="flex items-center gap-3">
                      <span className="text-xl w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center">
                        {cat.icon || '✨'}
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-bold text-slate-800 dark:text-white">
                            {cat.label}
                          </span>
                          {cat.isSystem ? (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400">
                              {t('admOpsBExt.ut_badgeSystem')}
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-indigo-50 text-indigo-600 dark:bg-indigo-950/60 dark:text-indigo-400">
                              {t('admOpsBExt.ut_badgeCustom')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          {t('admOpsBExt.ut_catIdLabel')} <code className="font-mono text-slate-500">{cat.id}</code> • {t('admOpsBExt.ut_catProductCount', { count })}
                        </div>
                      </div>
                    </div>

                    <div>
                      {cat.isSystem ? (
                        <span className="text-xs text-slate-400 italic px-2">{t('admOpsBExt.ut_catFixed')}</span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setDeletingCat(cat)}
                          className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition cursor-pointer"
                          title={t('admOpsBExt.ut_deleteCatTip')}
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
              {t('admOpsBExt.ut_btnClose')}
            </button>
          </div>
        </div>
      </FormModal>

      {/* Delete Category Modal */}
      <ConfirmModal
        isOpen={!!deletingCat}
        onClose={() => setDeletingCat(null)}
        onConfirm={() => deletingCat && handleDeleteCategory(deletingCat)}
        title={t('admOpsBExt.ut_confirmDelCatTitle')}
        message={t('admOpsBExt.ut_confirmDelCatMsg', { name: deletingCat?.label || '' })}
        confirmText={t('admOpsBExt.ut_confirmDelCatBtn')}
        variant="danger"
      />

      {/* Quick FOMO Adjust Modal (DEV-ONLY in Production) */}
      {isDevMode && fomoAdjustProduct && (
        <QuickFomoAdjustModal
          isOpen={!!fomoAdjustProduct}
          onClose={() => setFomoAdjustProduct(null)}
          itemType="utility"
          itemId={fomoAdjustProduct.id}
          itemTitle={fomoAdjustProduct.title}
          gameName={t('admOpsBExt.ut_contextTitle')}
          realStock={inventory.filter(
            (i) => (i.sku === fomoAdjustProduct.id || (fomoAdjustProduct.sku && i.sku === fomoAdjustProduct.sku) || (i.productName && i.productName.trim().toLowerCase() === fomoAdjustProduct.title.trim().toLowerCase())) && i.status === 'AVAILABLE'
          ).length}
          realSoldOrClaimed={fomoAdjustProduct.sold_count || 0}
          onSuccess={() => {
            setUtilities(adminDataService.getUtilities());
            setInventory(adminDataService.getInventory());
          }}
          onShowToast={onShowToast}
        />
      )}
    </div>
  );
};
