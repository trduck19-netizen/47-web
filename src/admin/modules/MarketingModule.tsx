import React, { useState, useEffect } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  Megaphone,
  Settings,
  Users,
  ShoppingBag,
  Sparkles,
  Eye,
  CheckCircle2,
  Plus,
  Trash2,
  RotateCcw,
  Clock,
  ShieldCheck,
  Zap,
  TrendingUp,
  AlertTriangle,
  Gift,
  Flame,
  Wallet,
  Wrench,
  Search,
  RefreshCw,
  SlidersHorizontal,
  BellOff,
  Check,
  Gauge,
  BarChart3,
  PackageX,
  PackagePlus,
  ChevronLeft,
  ChevronRight,
  KeyRound,
  Layers,
} from 'lucide-react';
import { TemporaryAuditTokenManager } from '../components/TemporaryAuditTokenManager';
import { VirtualLayerAnalytics } from '../components/VirtualLayerAnalytics';
import type {
  MarketingConfig,
  NotificationTypeToggles,
  NotificationTypeWeights,
  ProductMarketingConfig,
  ProductPriority,
  ToastPosition,
} from '../../types/marketing';
import {
  marketingService,
  PRESET_VIRTUAL_ACCOUNTS,
  DEFAULT_PRODUCT_MARKETING_CONFIG,
  DEFAULT_TYPE_TOGGLES,
  DEFAULT_TYPE_WEIGHTS,
  DEFAULT_DEPOSIT_PRESETS,
} from '../../services/marketingService';
import { dataService } from '../../services/dataService';
import { adminDataService } from '../services/adminDataService';
import { useLanguage } from '../../context/LanguageContext';
import type { StoreProduct, UtilityProduct, GiveawayCampaign } from '../../types/game';

interface MarketingModuleProps {
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info' | 'warning') => void;
}

export const MarketingModule: React.FC<MarketingModuleProps> = ({ onShowToast }) => {
  const { t, formatCurrency, formatNumber } = useLanguage();
  const [config, setConfig] = useState<MarketingConfig>(() => marketingService.getConfig());
  const [activeSubTab, setActiveSubTab] = useState<'general' | 'types' | 'accounts' | 'products' | 'votes' | 'preview' | 'audit-token' | 'virtual-stats'>('general');
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>(() => dataService.getStoreProducts());
  const [utilityProducts, setUtilityProducts] = useState<UtilityProduct[]>(() => dataService.getUtilityProducts());
  const [giveaways, setGiveaways] = useState<GiveawayCampaign[]>(() => dataService.getGiveaways());
  const [productCategoryFilter, setProductCategoryFilter] = useState<'all' | 'store' | 'utility' | 'giveaway'>('all');
  const [productSearch, setProductSearch] = useState<string>('');
  const [realInventory, setRealInventory] = useState<any[]>([]);

  // New Account Input State
  const [newAccountInput, setNewAccountInput] = useState('');
  const [accountSearch, setAccountSearch] = useState('');
  const [customDepositInput, setCustomDepositInput] = useState<string>('');
  const [isSaving, setIsSaving] = useState(false);

  // Batch Product Setup State (Default: virtual 20, replenish 20 at <= 1, priority x2, real stock >= 1)
  const [batchPriority, setBatchPriority] = useState<ProductPriority>('normal');
  const [batchVirtualStock, setBatchVirtualStock] = useState<number>(20);
  const [batchThreshold, setBatchThreshold] = useState<number>(1);
  const [batchAmount, setBatchAmount] = useState<number>(20);
  const [batchMinRealStock, setBatchMinRealStock] = useState<number>(1);

  // Load real inventory to display realStock
  useEffect(() => {
    try {
      const invRaw = localStorage.getItem('pine_admin_inventory_v4');
      if (invRaw) setRealInventory(JSON.parse(invRaw));
    } catch {}

    const handleAdminData = () => {
      setStoreProducts(dataService.getStoreProducts());
      setUtilityProducts(dataService.getUtilityProducts());
      setGiveaways(dataService.getGiveaways());
      try {
        const invRaw = localStorage.getItem('pine_admin_inventory_v4');
        if (invRaw) setRealInventory(JSON.parse(invRaw));
      } catch {}
    };

    window.addEventListener('pine_admin_data_updated', handleAdminData);
    return () => window.removeEventListener('pine_admin_data_updated', handleAdminData);
  }, []);

  const getRealStockForItem = (id: string, title: string, sku?: string) => {
    const itemId = String(id || '').trim();
    const itemTitle = String(title || '').trim().toLowerCase();
    const itemSku = String(sku || '').trim().toLowerCase();

    return realInventory.filter(
      (item) =>
        item &&
        item.status === 'AVAILABLE' &&
        ((itemId && (item.sku === itemId || item.sku?.toLowerCase() === itemId.toLowerCase())) ||
          (itemTitle && (item.productName?.trim().toLowerCase() === itemTitle || item.sku?.trim().toLowerCase() === itemTitle)) ||
          (itemSku && item.sku?.toLowerCase() === itemSku))
    ).length;
  };

  const handleSaveConfig = async () => {
    setIsSaving(true);
    try {
      const mergedWeights: Record<string, ProductMarketingConfig> = { ...(config.productWeights || {}) };
      [...storeProducts, ...utilityProducts, ...giveaways].forEach((item) => {
        if (item && item.id && !mergedWeights[item.id]) {
          mergedWeights[item.id] = { ...DEFAULT_PRODUCT_MARKETING_CONFIG };
        }
      });
      const finalConfig = { ...config, productWeights: mergedWeights };
      await marketingService.saveConfig(finalConfig);
      setConfig(finalConfig);
      await adminDataService.pushFullStateToKV(true);
      onShowToast(t('admGrowthExt.mktToastSaveSuccessTitle'), t('admGrowthExt.mktToastSaveSuccessDesc'), 'success');
    } catch (err: any) {
      onShowToast(t('admGrowthExt.mktToastSaveErrTitle'), err?.message || t('admGrowthExt.mktToastSaveErrFallback'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetDefaults = async () => {
    if (await appConfirm(t('admGrowthExt.mktConfirmReset'), { tone: 'danger' })) {
      marketingService.resetToDefaults();
      setConfig(marketingService.getConfig());
      onShowToast(t('admGrowthExt.mktToastResetTitle'), t('admGrowthExt.mktToastResetDesc'), 'info');
    }
  };

  // Add account
  const handleAddAccount = () => {
    if (!newAccountInput.trim()) return;
    const names = newAccountInput
      .split('\n')
      .map((n) => n.trim())
      .filter(Boolean);

    const updated = Array.from(new Set([...config.virtualAccounts, ...names]));
    setConfig((prev) => ({ ...prev, virtualAccounts: updated }));
    setNewAccountInput('');
    onShowToast(t('admGrowthExt.mktToastAddedAccounts', { count: names.length }), '', 'success');
  };

  const handleRemoveAccount = (name: string) => {
    setConfig((prev) => ({
      ...prev,
      virtualAccounts: prev.virtualAccounts.filter((a) => a !== name),
    }));
  };

  const handleLoadPresets = () => {
    const combined = Array.from(new Set([...config.virtualAccounts, ...PRESET_VIRTUAL_ACCOUNTS]));
    setConfig((prev) => ({ ...prev, virtualAccounts: combined }));
    onShowToast(t('admGrowthExt.mktToastPresetsLoaded'), '', 'success');
  };

  // Product Priority & Stock config update
  const handleUpdateProductConfig = (
    productId: string,
    field: keyof ProductMarketingConfig,
    value: any
  ) => {
    setConfig((prev) => {
      const current = prev.productWeights[productId] || { ...DEFAULT_PRODUCT_MARKETING_CONFIG };
      return {
        ...prev,
        productWeights: {
          ...prev.productWeights,
          [productId]: {
            ...current,
            [field]: value,
          },
        },
      };
    });
  };

  const handleApplyBatchToAll = async () => {
    setIsSaving(true);
    try {
      const updatedWeights: Record<string, ProductMarketingConfig> = { ...config.productWeights };
      storeProducts.forEach((p) => {
        updatedWeights[p.id] = {
          priority: batchPriority,
          virtualStockBonus: batchVirtualStock,
          autoRestockThreshold: batchThreshold,
          autoRestockAmount: batchAmount,
          minRealStock: batchMinRealStock,
        };
      });
      utilityProducts.forEach((u) => {
        updatedWeights[u.id] = {
          priority: batchPriority,
          virtualStockBonus: batchVirtualStock,
          autoRestockThreshold: batchThreshold,
          autoRestockAmount: batchAmount,
          minRealStock: batchMinRealStock,
        };
      });
      giveaways.forEach((gw) => {
        updatedWeights[gw.id] = {
          priority: batchPriority,
          virtualStockBonus: batchVirtualStock,
          autoRestockThreshold: batchThreshold,
          autoRestockAmount: batchAmount,
          minRealStock: batchMinRealStock,
        };
      });
      const newConfig = { ...config, productWeights: updatedWeights };
      setConfig(newConfig);
      await marketingService.saveConfig(newConfig);
      await adminDataService.pushFullStateToKV(true);
      onShowToast(
        t('admGrowthExt.mktToastBatchSuccessTitle'),
        t('admGrowthExt.mktToastBatchSuccessDesc', {
          virtualStock: batchVirtualStock,
          restockAmount: batchAmount,
          threshold: batchThreshold,
          storeCount: storeProducts.length,
          utilityCount: utilityProducts.length,
          giveawayCount: giveaways.length,
        }),
        'success'
      );
    } catch (err: any) {
      onShowToast(
        t('admGrowthExt.mktToastBatchPartialTitle'),
        t('admGrowthExt.mktToastBatchPartialDesc', {
          error: err?.message || t('admGrowthExt.mktToastBatchPartialErrFallback'),
        }),
        'warning'
      );
    } finally {
      setIsSaving(false);
    }
  };

  // Toast Position Handler
  const handleSelectToastPosition = (pos: ToastPosition) => {
    setConfig((prev) => ({
      ...prev,
      toastPosition: pos,
    }));
    const posLabel =
      pos === 'bottom-right'
        ? t('admGrowthExt.mktPosBottomRightFull')
        : pos === 'top-left'
        ? t('admGrowthExt.mktPosTopLeftFull')
        : pos === 'top-right'
        ? t('admGrowthExt.mktPosTopRightFull')
        : t('admGrowthExt.mktPosBottomLeftFull');
    onShowToast(
      t('admGrowthExt.mktToastPosSelectedTitle'),
      t('admGrowthExt.mktToastPosSelectedDesc', { position: posLabel }),
      'info'
    );
  };

  // Deposit Presets Handlers
  const handleAddDepositPreset = (rawVal: number | string) => {
    const num = typeof rawVal === 'string' ? parseInt(rawVal.replace(/\D/g, ''), 10) : rawVal;
    if (isNaN(num) || num <= 0) {
      onShowToast(t('admGrowthExt.mktToastInvalidAmtTitle'), t('admGrowthExt.mktToastInvalidAmtDesc'), 'warning');
      return;
    }
    const current = config.depositNotificationPresets && config.depositNotificationPresets.length > 0
      ? [...config.depositNotificationPresets]
      : [...DEFAULT_DEPOSIT_PRESETS];
    if (current.includes(num)) {
      onShowToast(
        t('admGrowthExt.mktToastAmtExistsTitle'),
        t('admGrowthExt.mktToastAmtExistsDesc', { amount: formatCurrency(num) }),
        'info'
      );
      return;
    }
    const updated = [...current, num].sort((a, b) => a - b);
    setConfig((prev) => ({
      ...prev,
      depositNotificationPresets: updated,
    }));
    setCustomDepositInput('');
    onShowToast(
      t('admGrowthExt.mktToastAmtAddedTitle'),
      t('admGrowthExt.mktToastAmtAddedDesc', { amount: formatCurrency(num) }),
      'success'
    );
  };

  const handleRemoveDepositPreset = (targetAmount: number) => {
    const current = config.depositNotificationPresets && config.depositNotificationPresets.length > 0
      ? [...config.depositNotificationPresets]
      : [...DEFAULT_DEPOSIT_PRESETS];
    if (current.length <= 1) {
      onShowToast(t('admGrowthExt.mktToastKeepOneAmtTitle'), t('admGrowthExt.mktToastKeepOneAmtDesc'), 'warning');
      return;
    }
    const updated = current.filter((amt) => amt !== targetAmount);
    setConfig((prev) => ({
      ...prev,
      depositNotificationPresets: updated,
    }));
  };

  const handleResetDepositPresets = () => {
    setConfig((prev) => ({
      ...prev,
      depositNotificationPresets: [...DEFAULT_DEPOSIT_PRESETS],
    }));
    onShowToast(t('admGrowthExt.mktToastResetAmtTitle'), t('admGrowthExt.mktToastResetAmtDesc'), 'info');
  };

  // Test notification trigger
  const handleTestTrigger = (type: 'COPY_CODE' | 'BUY_PRODUCT' | 'BUY_UTILITY' | 'CLAIM_GIVEAWAY' | 'DEPOSIT_WALLET' | 'STATS_COPY' | 'RESTOCK_PRODUCT') => {
    try {
      localStorage.removeItem('pine_marketing_toast_snooze_until');
      window.dispatchEvent(new CustomEvent('pine_clear_marketing_snooze'));
    } catch {}
    const rawAccount = marketingService.getRandomVirtualAccount();
    const maskedAccount = marketingService.maskName(rawAccount);
    const justNow = t('admGrowthExt.mktTimeJustNow');

    if (type === 'COPY_CODE') {
      const testId = `test_copy_${Date.now()}`;
      marketingService.incrementLiveCounter(1);
      marketingService.pushRealEvent({
        id: testId,
        type: 'COPY_CODE',
        title: t('admGrowthExt.mktTestCopyTitle'),
        message: t('admGrowthExt.mktTestCopyMsg', { user: maskedAccount }),
        timeAgo: justNow,
        userName: maskedAccount,
        gameName: 'Free Fire',
        gameSlug: 'free-fire',
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
    } else if (type === 'BUY_PRODUCT') {
      const p = storeProducts.find((item) => (item.stock_quantity ?? 0) > 0) || storeProducts[0] || { id: 'prod_test', title: t('admGrowthExt.mktTestFallbackStore'), current_price: 150000 };
      const priceVal = typeof p.current_price === 'number' ? p.current_price : (Number((p as any).price) || 150000);
      const testId = `test_buy_${Date.now()}`;
      marketingService.recordVirtualSale(p.id, testId);
      marketingService.pushRealEvent({
        id: testId,
        type: 'BUY_PRODUCT',
        title: t('admGrowthExt.mktTestBuyTitle'),
        message: t('admGrowthExt.mktTestBuyMsg', { user: maskedAccount, title: p.title }),
        timeAgo: justNow,
        userName: maskedAccount,
        productId: p.id,
        productName: p.title,
        productPrice: priceVal,
        itemType: 'store',
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
    } else if (type === 'BUY_UTILITY') {
      const u = utilityProducts.find((item) => (item.stock_quantity ?? 0) > 0) || utilityProducts[0] || { id: 'util_test', title: t('admGrowthExt.mktTestFallbackUtil'), current_price: 65000 };
      const priceVal = typeof u.current_price === 'number' ? u.current_price : (Number((u as any).price) || 65000);
      const testId = `test_util_${Date.now()}`;
      marketingService.recordVirtualSale(u.id, testId);
      marketingService.pushRealEvent({
        id: testId,
        type: 'BUY_PRODUCT',
        title: t('admGrowthExt.mktTestUtilTitle'),
        message: t('admGrowthExt.mktTestBuyMsg', { user: maskedAccount, title: u.title }),
        timeAgo: justNow,
        userName: maskedAccount,
        productId: u.id,
        productName: u.title,
        productPrice: priceVal,
        itemType: 'utility',
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
    } else if (type === 'CLAIM_GIVEAWAY') {
      const gw = giveaways.find((item) => (item.remaining_codes ?? 0) > 0) || giveaways[0] || { id: 'gw_test', title: t('admGrowthExt.mktTestFallbackGw'), game_name: 'Arena of Valor', game_slug: 'lien-quan-mobile' };
      const testId = `test_gw_${Date.now()}`;
      marketingService.recordVirtualGiveawayClaim(gw.id, testId);
      marketingService.pushRealEvent({
        id: testId,
        type: 'CLAIM_GIVEAWAY',
        title: t('admGrowthExt.mktTestGwTitle'),
        message: t('admGrowthExt.mktTestGwMsg', { user: maskedAccount, title: gw.title }),
        timeAgo: justNow,
        userName: maskedAccount,
        giveawayId: gw.id,
        gameName: gw.game_name,
        gameSlug: gw.game_slug,
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
    } else if (type === 'DEPOSIT_WALLET') {
      const testId = `test_dep_${Date.now()}`;
      const presets = config.depositNotificationPresets && config.depositNotificationPresets.length > 0
        ? config.depositNotificationPresets
        : DEFAULT_DEPOSIT_PRESETS;
      const testAmount = presets[Math.floor(Math.random() * presets.length)];
      const formattedAmt = formatCurrency(testAmount);
      marketingService.pushRealEvent({
        id: testId,
        type: 'DEPOSIT_WALLET',
        title: t('admGrowthExt.mktTestDepositTitle'),
        message: t('admGrowthExt.mktTestDepositMsg', { user: maskedAccount, amount: formattedAmt }),
        timeAgo: justNow,
        userName: maskedAccount,
        depositAmount: testAmount,
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
      onShowToast(
        t('admGrowthExt.mktToastTestDepositTitle'),
        t('admGrowthExt.mktTestDepositMsg', { user: maskedAccount, amount: formattedAmt }),
        'info'
      );
    } else if (type === 'RESTOCK_PRODUCT') {
      const activeUtils = utilityProducts.filter((item) => (item.stock_quantity ?? 0) > 0 && item.is_active !== false);
      const activeStores = storeProducts.filter((item) => (item.stock_quantity ?? 0) > 0 && item.is_active !== false);
      const u = activeUtils[0] || activeStores[0];
      if (!u) {
        onShowToast(t('admGrowthExt.mktToastNoStockTitle'), t('admGrowthExt.mktToastNoStockDesc'), 'error');
        return;
      }
      const itemType = (u as any).category ? 'utility' : 'store';
      const testId = `test_restock_${Date.now()}`;
      marketingService.boostProductStock(u.id, 20, testId);
      marketingService.pushRealEvent({
        id: testId,
        type: 'RESTOCK_PRODUCT',
        title: t('admGrowthExt.mktTestRestockTitle'),
        message: t('admGrowthExt.mktTestRestockMsg', { title: u.title }),
        timeAgo: justNow,
        userName: t('admGrowthExt.mktSystemActor'),
        productId: u.id,
        productName: u.title,
        restockAmount: 20,
        itemType,
        isRealUser: true,
        timestamp: Date.now(),
        localOrigin: true,
      } as any, true, true);
    } else {
      marketingService.incrementLiveCounter(1);
      marketingService.pushRealEvent({
        id: `test_stats_${Date.now()}`,
        type: 'STATS_COPY',
        title: t('admGrowthExt.mktTestStatsTitle'),
        message: t('admGrowthExt.mktTestStatsMsg', { count: formatNumber(marketingService.getLiveCounter()) }),
        timeAgo: justNow,
        timestamp: Date.now(),
      });
    }
    onShowToast(
      t('admGrowthExt.mktToastTestFiredTitle', { user: maskedAccount }),
      t('admGrowthExt.mktToastTestFiredDesc'),
      'info'
    );
  };

  const handleToggleNotificationType = async (key: keyof NotificationTypeToggles, value: boolean) => {
    const currentToggles = config.typeToggles || { ...DEFAULT_TYPE_TOGGLES };
    const updatedToggles: NotificationTypeToggles = {
      ...currentToggles,
      [key]: value,
    };
    if (key === 'buyStore' || key === 'buyUtility') {
      const isStoreOn = key === 'buyStore' ? value : updatedToggles.buyStore !== false;
      const isUtilOn = key === 'buyUtility' ? value : updatedToggles.buyUtility !== false;
      updatedToggles.buyProduct = isStoreOn || isUtilOn;
    }
    const updatedConfig: MarketingConfig = {
      ...config,
      typeToggles: updatedToggles,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
      onShowToast(
        value ? t('admGrowthExt.mktToastTypeOnTitle') : t('admGrowthExt.mktToastTypeOffTitle'),
        t('admGrowthExt.mktToastAutoSyncDesc'),
        'success'
      );
    } catch {
      onShowToast(t('admGrowthExt.mktToastSavedLocalTitle'), t('admGrowthExt.mktToastSavedLocalPushHint'), 'info');
    }
  };

  const handleToggleAllNotificationTypes = async (enable: boolean) => {
    const updatedToggles: NotificationTypeToggles = {
      copyCode: enable,
      buyStore: enable,
      buyUtility: enable,
      buyProduct: enable,
      claimGiveaway: enable,
      depositWallet: enable,
      statsCopy: enable,
      restockProduct: enable,
    };
    const updatedConfig: MarketingConfig = {
      ...config,
      typeToggles: updatedToggles,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
      onShowToast(
        enable ? t('admGrowthExt.mktToastAllTypesOnTitle') : t('admGrowthExt.mktToastAllTypesOffTitle'),
        t('admGrowthExt.mktToastAutoSyncDesc'),
        'success'
      );
    } catch {
      onShowToast(t('admGrowthExt.mktToastSavedLocalTitle'), t('admGrowthExt.mktToastSavedLocalShort'), 'info');
    }
  };

  const handleToggleMasterEnabled = async (enabled: boolean) => {
    const updatedConfig: MarketingConfig = {
      ...config,
      isEnabled: enabled,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
      onShowToast(
        enabled ? t('admGrowthExt.mktToastMasterOnTitle') : t('admGrowthExt.mktToastMasterOffTitle'),
        t('admGrowthExt.mktToastAutoAppliedDesc'),
        'success'
      );
    } catch {
      onShowToast(t('admGrowthExt.mktToastSavedLocalTitle'), t('admGrowthExt.mktToastSavedLocalShort'), 'info');
    }
  };

  const handleToggleNameMasked = async (masked: boolean) => {
    const updatedConfig: MarketingConfig = {
      ...config,
      isNameMasked: masked,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
      onShowToast(
        masked ? t('admGrowthExt.mktToastMaskOnTitle') : t('admGrowthExt.mktToastMaskOffTitle'),
        t('admGrowthExt.mktToastAutoSavedDesc'),
        'success'
      );
    } catch {}
  };

  const handleWeightChange = async (key: keyof NotificationTypeWeights, value: number) => {
    const currentWeights = config.typeWeights || { ...DEFAULT_TYPE_WEIGHTS };
    const numVal = Math.max(0, Math.min(100, Math.round(Number(value) || 0)));
    const updatedWeights: NotificationTypeWeights = {
      ...currentWeights,
      [key]: numVal,
    };
    if (key === 'buyStore' || key === 'buyUtility') {
      updatedWeights.buyProduct = (updatedWeights.buyStore || 0) + (updatedWeights.buyUtility || 0);
    }
    const updatedConfig: MarketingConfig = {
      ...config,
      typeWeights: updatedWeights,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
    } catch {}
  };

  const handleApplyPreset = async (presetType: 'gw_50' | 'gw_70' | 'balanced' | 'store_60') => {
    let newWeights: NotificationTypeWeights;
    let label = '';
    if (presetType === 'gw_50') {
      newWeights = { claimGiveaway: 50, buyStore: 15, buyUtility: 10, copyCode: 15, depositWallet: 3, statsCopy: 2, buyProduct: 25, restockProduct: 5 };
      label = t('admGrowthExt.mktPresetGw50Label');
    } else if (presetType === 'gw_70') {
      newWeights = { claimGiveaway: 70, buyStore: 10, buyUtility: 5, copyCode: 10, depositWallet: 0, statsCopy: 0, buyProduct: 15, restockProduct: 5 };
      label = t('admGrowthExt.mktPresetGw70Label');
    } else if (presetType === 'store_60') {
      newWeights = { buyStore: 40, buyUtility: 20, claimGiveaway: 10, copyCode: 10, depositWallet: 5, statsCopy: 3, buyProduct: 60, restockProduct: 12 };
      label = t('admGrowthExt.mktPresetStore60Label');
    } else {
      newWeights = { copyCode: 25, buyStore: 20, buyUtility: 10, claimGiveaway: 20, depositWallet: 5, statsCopy: 5, buyProduct: 30, restockProduct: 15 };
      label = t('admGrowthExt.mktPresetBalancedLabel');
    }

    const updatedConfig: MarketingConfig = {
      ...config,
      typeWeights: newWeights,
    };
    setConfig(updatedConfig);
    try {
      await marketingService.saveConfig(updatedConfig);
      onShowToast(
        t('admGrowthExt.mktToastPresetAppliedTitle', { label }),
        t('admGrowthExt.mktToastPresetAppliedDesc'),
        'success'
      );
    } catch {
      onShowToast(t('admGrowthExt.mktToastSavedLocalTitle'), t('admGrowthExt.mktToastSavedLocalShort'), 'info');
    }
  };

  const activeTypesCount = [
    config.typeToggles?.copyCode ?? true,
    config.typeToggles?.buyStore ?? true,
    config.typeToggles?.buyUtility ?? true,
    config.typeToggles?.claimGiveaway ?? true,
    config.typeToggles?.depositWallet ?? true,
    config.typeToggles?.statsCopy ?? true,
    config.typeToggles?.restockProduct ?? true,
  ].filter(Boolean).length;

  const renderNotificationTypesSection = () => {
    const toggles = config.typeToggles || DEFAULT_TYPE_TOGGLES;
    const weights = config.typeWeights || DEFAULT_TYPE_WEIGHTS;
    const depositPresets = config.depositNotificationPresets && config.depositNotificationPresets.length > 0
      ? config.depositNotificationPresets
      : DEFAULT_DEPOSIT_PRESETS;

    const typeItems = [
      {
        key: 'copyCode' as keyof NotificationTypeToggles,
        weightKey: 'copyCode' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeCopyTitle'),
        tag: 'COPY_CODE',
        description: t('admGrowthExt.mktTypeCopyDesc'),
        example: t('admGrowthExt.mktTypeCopyExample'),
        icon: Gift,
        color: 'from-cyan-500/20 to-blue-500/10 border-cyan-500/30 text-cyan-400',
        badgeColor: 'bg-cyan-500/15 text-cyan-400 border-cyan-500/30',
        barColor: 'bg-cyan-500',
        dotColor: 'bg-cyan-400',
        testAction: () => handleTestTrigger('COPY_CODE'),
      },
      {
        key: 'buyStore' as keyof NotificationTypeToggles,
        weightKey: 'buyStore' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeStoreTitle'),
        tag: 'BUY_STORE',
        description: t('admGrowthExt.mktTypeStoreDesc'),
        example: t('admGrowthExt.mktTypeStoreExample'),
        icon: ShoppingBag,
        color: 'from-indigo-500/20 to-purple-500/10 border-indigo-500/30 text-indigo-400',
        badgeColor: 'bg-indigo-500/15 text-indigo-400 border-indigo-500/30',
        barColor: 'bg-indigo-500',
        dotColor: 'bg-indigo-400',
        testAction: () => handleTestTrigger('BUY_PRODUCT'),
      },
      {
        key: 'buyUtility' as keyof NotificationTypeToggles,
        weightKey: 'buyUtility' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeUtilTitle'),
        tag: 'BUY_UTILITY',
        description: t('admGrowthExt.mktTypeUtilDesc'),
        example: t('admGrowthExt.mktTypeUtilExample'),
        icon: Wrench,
        color: 'from-teal-500/20 to-emerald-500/10 border-teal-500/30 text-teal-400',
        badgeColor: 'bg-teal-500/15 text-teal-400 border-teal-500/30',
        barColor: 'bg-teal-500',
        dotColor: 'bg-teal-400',
        testAction: () => handleTestTrigger('BUY_UTILITY'),
      },
      {
        key: 'restockProduct' as keyof NotificationTypeToggles,
        weightKey: 'restockProduct' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeRestockTitle'),
        tag: 'RESTOCK_PRODUCT',
        description: t('admGrowthExt.mktTypeRestockDesc'),
        example: t('admGrowthExt.mktTypeRestockExample'),
        icon: PackagePlus,
        color: 'from-emerald-500/20 to-teal-500/10 border-emerald-500/30 text-emerald-400',
        badgeColor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        barColor: 'bg-emerald-500',
        dotColor: 'bg-emerald-400',
        testAction: () => handleTestTrigger('RESTOCK_PRODUCT'),
      },
      {
        key: 'claimGiveaway' as keyof NotificationTypeToggles,
        weightKey: 'claimGiveaway' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeGwTitle'),
        tag: 'CLAIM_GIVEAWAY',
        description: t('admGrowthExt.mktTypeGwDesc'),
        example: t('admGrowthExt.mktTypeGwExample'),
        icon: Flame,
        color: 'from-rose-500/20 to-pink-500/10 border-rose-500/30 text-rose-400',
        badgeColor: 'bg-rose-500/15 text-rose-400 border-rose-500/30',
        barColor: 'bg-rose-500',
        dotColor: 'bg-rose-400',
        testAction: () => handleTestTrigger('CLAIM_GIVEAWAY'),
      },
      {
        key: 'depositWallet' as keyof NotificationTypeToggles,
        weightKey: 'depositWallet' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeDepositTitle'),
        tag: 'DEPOSIT_WALLET',
        description: t('admGrowthExt.mktTypeDepositDesc', {
          samples: depositPresets.slice(0, 4).map((p) => (p >= 1000000 ? `${p / 1000000}M` : `${p / 1000}k`)).join(', '),
        }),
        example: t('admGrowthExt.mktTypeDepositExample', { amount: formatCurrency(depositPresets[0] || 200000) }),
        icon: Wallet,
        color: 'from-emerald-500/20 to-green-500/10 border-emerald-500/30 text-emerald-400',
        badgeColor: 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30',
        barColor: 'bg-emerald-500',
        dotColor: 'bg-emerald-400',
        testAction: () => handleTestTrigger('DEPOSIT_WALLET'),
      },
      {
        key: 'statsCopy' as keyof NotificationTypeToggles,
        weightKey: 'statsCopy' as keyof NotificationTypeWeights,
        title: t('admGrowthExt.mktTypeStatsTitle'),
        tag: 'STATS_COPY',
        description: t('admGrowthExt.mktTypeStatsDesc'),
        example: t('admGrowthExt.mktTypeStatsExample', { count: formatNumber(1540) }),
        icon: TrendingUp,
        color: 'from-blue-500/20 to-sky-500/10 border-blue-500/30 text-blue-400',
        badgeColor: 'bg-blue-500/15 text-blue-400 border-blue-500/30',
        barColor: 'bg-blue-500',
        dotColor: 'bg-blue-400',
        testAction: () => handleTestTrigger('STATS_COPY'),
      },
    ];

    // Compute weights across enabled notification types
    const activeWeightsMap: Record<string, number> = {
      copyCode: toggles.copyCode !== false ? Math.max(0, Number(weights.copyCode) || 0) : 0,
      buyStore: toggles.buyStore !== false ? Math.max(0, Number(weights.buyStore) || 0) : 0,
      buyUtility: toggles.buyUtility !== false ? Math.max(0, Number(weights.buyUtility) || 0) : 0,
      restockProduct: toggles.restockProduct !== false ? Math.max(0, Number(weights.restockProduct) || 0) : 0,
      claimGiveaway: toggles.claimGiveaway !== false ? Math.max(0, Number(weights.claimGiveaway) || 0) : 0,
      depositWallet: toggles.depositWallet !== false ? Math.max(0, Number(weights.depositWallet) || 0) : 0,
      statsCopy: toggles.statsCopy !== false ? Math.max(0, Number(weights.statsCopy) || 0) : 0,
    };

    const totalActiveWeight = Object.values(activeWeightsMap).reduce((a, b) => a + b, 0);

    const getCalculatedPercent = (key: string): number => {
      if (totalActiveWeight <= 0 || !activeWeightsMap[key]) return 0;
      return Math.round((activeWeightsMap[key] / totalActiveWeight) * 100);
    };

    return (
      <div className="col-span-1 lg:col-span-2 p-5 rounded-2xl bg-card border border-border/80 space-y-5 shadow-sm">
        {/* Header & Quick Action Buttons */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2.5">
              <h3 className="font-heading font-bold text-base sm:text-lg text-foreground flex items-center gap-2">
                <SlidersHorizontal className="w-5 h-5 text-primary" />
                <span>{t('admGrowthExt.mktTypesSectionTitle')}</span>
              </h3>
              <span
                className={`text-[11px] font-extrabold px-2.5 py-0.5 rounded-full border ${
                  activeTypesCount > 0
                    ? 'bg-emerald-500/15 text-emerald-400 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-400 border-rose-500/30'
                }`}
              >
                {t('admGrowthExt.mktTypesActiveCount', { count: activeTypesCount })}
              </span>
            </div>
            <p className="text-xs text-muted-foreground">
              {t('admGrowthExt.mktTypesSectionSubtitle')}
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => handleToggleAllNotificationTypes(true)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 transition-all cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" />
              <span>{t('admGrowthExt.mktEnableAllBtn')}</span>
            </button>
            <button
              type="button"
              onClick={() => handleToggleAllNotificationTypes(false)}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/10 hover:bg-rose-500/20 text-rose-400 border border-rose-500/30 transition-all cursor-pointer"
            >
              <BellOff className="w-3.5 h-3.5" />
              <span>{t('admGrowthExt.mktDisableAllBtn')}</span>
            </button>
          </div>
        </div>

        {/* Warning if master switch or all notification types are turned off */}
        {!config.isEnabled && (
          <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-amber-700 dark:text-amber-300 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 text-amber-400" />
            <span>
              <b>{t('admGrowthExt.mktMasterOffNotePrefix')}</b>{t('admGrowthExt.mktMasterOffNoteBody1')}<b>{t('admGrowthExt.mktMasterOffNoteState')}</b>{t('admGrowthExt.mktMasterOffNoteBody2')}
            </span>
          </div>
        )}

        {activeTypesCount === 0 && config.isEnabled && (
          <div className="flex items-center gap-2.5 p-3.5 rounded-xl bg-rose-500/10 border border-rose-500/25 text-rose-700 dark:text-rose-300 text-xs">
            <AlertTriangle className="w-4 h-4 shrink-0 text-rose-400" />
            <span>
              <b>{t('admGrowthExt.mktAllOffWarnPrefix')}</b>{t('admGrowthExt.mktAllOffWarnBody')}
            </span>
          </div>
        )}

        {/* VISUAL ALLOCATION RATIO CONTROL PANEL & PRESETS */}
        <div className="p-4 rounded-2xl bg-muted/30 border border-border/80 space-y-4">
          <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
            <div className="space-y-0.5">
              <h4 className="font-heading font-bold text-sm text-foreground flex items-center gap-2">
                <BarChart3 className="w-4 h-4 text-primary" />
                <span>{t('admGrowthExt.mktDistTitle')}</span>
              </h4>
              <p className="text-xs text-muted-foreground">
                {t('admGrowthExt.mktDistSubtitle')}
              </p>
            </div>

            {/* Presets */}
            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-[11px] font-semibold text-muted-foreground mr-1">{t('admGrowthExt.mktPresetBarLabel')}</span>
              <button
                type="button"
                onClick={() => handleApplyPreset('gw_50')}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-rose-500/15 hover:bg-rose-500/25 text-rose-400 border border-rose-500/30 transition-all cursor-pointer flex items-center gap-1 shadow-sm active:scale-95"
                title={t('admGrowthExt.mktPresetGw50Title')}
              >
                <Flame className="w-3.5 h-3.5" />
                <span>{t('admGrowthExt.mktPresetGw50Btn')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleApplyPreset('gw_70')}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-amber-500/15 hover:bg-amber-500/25 text-amber-400 border border-amber-500/30 transition-all cursor-pointer flex items-center gap-1 shadow-sm active:scale-95"
                title={t('admGrowthExt.mktPresetGw70Title')}
              >
                <Zap className="w-3.5 h-3.5" />
                <span>{t('admGrowthExt.mktPresetGw70Btn')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleApplyPreset('store_60')}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-indigo-500/15 hover:bg-indigo-500/25 text-indigo-400 border border-indigo-500/30 transition-all cursor-pointer flex items-center gap-1 shadow-sm active:scale-95"
                title={t('admGrowthExt.mktPresetStore60Title')}
              >
                <ShoppingBag className="w-3.5 h-3.5" />
                <span>{t('admGrowthExt.mktPresetStore60Btn')}</span>
              </button>
              <button
                type="button"
                onClick={() => handleApplyPreset('balanced')}
                className="px-2.5 py-1.5 rounded-xl text-[11px] font-bold bg-slate-500/15 hover:bg-slate-500/25 text-muted-foreground border border-border transition-all cursor-pointer shadow-sm active:scale-95"
                title={t('admGrowthExt.mktPresetBalancedTitle')}
              >
                <span>{t('admGrowthExt.mktPresetBalancedBtn')}</span>
              </button>
            </div>
          </div>

          {/* Multi-segment Progress Bar displaying actual percentage distribution */}
          <div className="space-y-2">
            <div className="w-full h-3.5 rounded-full bg-slate-900 border border-border/60 overflow-hidden flex shadow-inner">
              {typeItems.map((item) => {
                const pct = getCalculatedPercent(item.key);
                if (pct <= 0) return null;
                return (
                  <div
                    key={item.key}
                    style={{ width: `${pct}%` }}
                    className={`h-full transition-all duration-300 ${item.barColor}`}
                    title={t('admGrowthExt.mktBarSegmentTitle', { title: item.title, pct, weight: weights[item.weightKey] || 0 })}
                  />
                );
              })}
            </div>

            {/* Percentage distribution legend */}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px]">
              {typeItems.map((item) => {
                const isEnabled = toggles[item.key] !== false;
                const pct = getCalculatedPercent(item.key);
                const w = weights[item.weightKey] ?? 0;
                return (
                  <div
                    key={item.key}
                    className={`flex items-center gap-1.5 ${
                      isEnabled ? 'text-foreground' : 'text-muted-foreground/40 line-through'
                    }`}
                  >
                    <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${item.dotColor} ${!isEnabled ? 'opacity-30' : ''}`} />
                    <span className="font-medium">{item.title}:</span>
                    <span className="font-mono font-extrabold text-primary">
                      {isEnabled ? `${pct}%` : t('admGrowthExt.mktStatusOffShort')}
                    </span>
                    <span className="text-[10px] text-muted-foreground font-mono">{t('admGrowthExt.mktWeightPoints', { weight: w })}</span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* 6 notification types grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {typeItems.map((item) => {
            const isItemEnabled = toggles[item.key] !== false;
            const currentWeight = weights[item.weightKey] ?? 0;
            const calcPercent = getCalculatedPercent(item.key);
            const IconComponent = item.icon;

            return (
              <div
                key={item.key}
                className={`p-4 rounded-2xl border transition-all space-y-3 relative overflow-hidden flex flex-col justify-between ${
                  isItemEnabled
                    ? 'bg-card border-border hover:border-primary/40 shadow-sm'
                    : 'bg-muted/20 border-border/60 opacity-75'
                }`}
              >
                <div className="space-y-3">
                  {/* Horizontal header row: Icon, Title, Switch */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <div className={`w-9 h-9 rounded-xl flex items-center justify-center border bg-gradient-to-br ${item.color}`}>
                        <IconComponent className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-1.5">
                          <h4 className="font-heading font-bold text-sm text-foreground">
                            {item.title}
                          </h4>
                        </div>
                        <span className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded border ${item.badgeColor}`}>
                          {item.tag}
                        </span>
                      </div>
                    </div>

                    {/* Switch Toggle */}
                    <label className="relative inline-flex items-center cursor-pointer shrink-0 mt-0.5">
                      <input
                        type="checkbox"
                        checked={isItemEnabled}
                        onChange={(e) => handleToggleNotificationType(item.key, e.target.checked)}
                        className="sr-only peer"
                      />
                      <div className="w-10 h-5 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-primary"></div>
                    </label>
                  </div>

                  {/* Feature description */}
                  <p className="text-xs text-muted-foreground leading-relaxed line-clamp-2">
                    {item.description}
                  </p>

                  {/* Sample message preview frame */}
                  <div className="p-2.5 rounded-xl bg-muted/40 border border-border/50 text-[11px] space-y-1">
                    <div className="text-[10px] text-muted-foreground uppercase font-bold tracking-wider">
                      {t('admGrowthExt.mktSampleMsgLabel')}
                    </div>
                    <p className="text-foreground font-medium italic">
                      &quot;{item.example}&quot;
                    </p>
                  </div>

                  {/* WEIGHT ADJUSTMENT SLIDER FOR THIS TYPE */}
                  <div className={`p-3 rounded-xl border transition-all space-y-2 ${
                    isItemEnabled
                      ? 'bg-muted/20 border-border/70'
                      : 'bg-muted/10 border-border/40 opacity-60 pointer-events-none'
                  }`}>
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-foreground flex items-center gap-1.5">
                        <Gauge className="w-3.5 h-3.5 text-primary" />
                        <span>{t('admGrowthExt.mktWeightLabel')}</span>
                      </span>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-primary/10 border border-primary/25 text-primary font-bold">
                          {isItemEnabled ? t('admGrowthExt.mktActualPctBadge', { pct: calcPercent }) : t('admGrowthExt.mktStatusOffShort')}
                        </span>
                        <input
                          type="number"
                          min="0"
                          max="100"
                          disabled={!isItemEnabled}
                          value={currentWeight}
                          onChange={(e) => handleWeightChange(item.weightKey, Number(e.target.value))}
                          className="w-14 px-2 py-0.5 text-right rounded-md bg-card border border-border text-foreground font-mono text-xs font-bold"
                        />
                      </div>
                    </div>

                    <input
                      type="range"
                      min="0"
                      max="100"
                      step="5"
                      disabled={!isItemEnabled}
                      value={currentWeight}
                      onChange={(e) => handleWeightChange(item.weightKey, Number(e.target.value))}
                      className="w-full accent-primary cursor-pointer disabled:cursor-not-allowed"
                    />
                    <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                      <span>{t('admGrowthExt.mktScale0')}</span>
                      <span>25</span>
                      <span>{t('admGrowthExt.mktScale50')}</span>
                      <span>75</span>
                      <span>{t('admGrowthExt.mktScale100')}</span>
                    </div>
                  </div>

                  {/* CUSTOM WALLET DEPOSIT AMOUNT PRESETS CONFIGURATION */}
                  {item.tag === 'DEPOSIT_WALLET' && (
                    <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/25 space-y-3">
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-1.5 text-xs font-bold text-amber-400">
                          <Wallet className="w-3.5 h-3.5" />
                          <span>{t('admGrowthExt.mktDepositPresetsHeading', { count: depositPresets.length })}</span>
                        </div>
                        <button
                          type="button"
                          onClick={handleResetDepositPresets}
                          className="flex items-center gap-1 text-[10px] text-muted-foreground hover:text-foreground hover:underline transition-colors cursor-pointer"
                          title={t('admGrowthExt.mktDepositResetTitle')}
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          <span>{t('admGrowthExt.mktDefaultShort')}</span>
                        </button>
                      </div>

                      {/* Existing deposit amount preset chips */}
                      <div className="flex flex-wrap gap-1.5">
                        {depositPresets.map((amt) => (
                          <span
                            key={amt}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs font-mono font-bold bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 shadow-xs"
                          >
                            <span>{formatCurrency(amt)}</span>
                            <button
                              type="button"
                              onClick={() => handleRemoveDepositPreset(amt)}
                              className="text-amber-400/70 hover:text-rose-400 hover:bg-rose-500/20 rounded p-0.5 transition-colors cursor-pointer"
                              title={t('admGrowthExt.mktRemoveAmtTitle', { amount: formatCurrency(amt) })}
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </span>
                        ))}
                      </div>

                      {/* Quick-add buttons row for popular denominations */}
                      <div className="space-y-1.5 pt-1">
                        <div className="text-[10px] text-muted-foreground font-semibold">
                          {t('admGrowthExt.mktQuickAddAmtLabel')}
                        </div>
                        <div className="flex flex-wrap gap-1">
                          {[
                            { label: '+20k', val: 20000 },
                            { label: '+50k', val: 50000 },
                            { label: '+100k', val: 100000 },
                            { label: '+200k', val: 200000 },
                            { label: '+300k', val: 300000 },
                            { label: '+500k', val: 500000 },
                            { label: '+1M', val: 1000000 },
                            { label: '+2M', val: 2000000 },
                            { label: '+5M', val: 5000000 },
                          ].map((p) => {
                            const isIncluded = depositPresets.includes(p.val);
                            return (
                              <button
                                key={p.val}
                                type="button"
                                disabled={isIncluded}
                                onClick={() => handleAddDepositPreset(p.val)}
                                className={`px-2 py-0.5 rounded-md text-[10px] font-bold font-mono transition-all cursor-pointer ${
                                  isIncluded
                                    ? 'bg-muted/40 text-muted-foreground/50 border border-border/40 cursor-not-allowed'
                                    : 'bg-muted hover:bg-amber-500/20 text-foreground hover:text-amber-300 border border-border/70 hover:border-amber-500/40 active:scale-95'
                                }`}
                              >
                                {p.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Custom deposit amount input */}
                      <div className="flex items-center gap-1.5 pt-1">
                        <div className="relative flex-1">
                          <input
                            type="text"
                            inputMode="numeric"
                            value={customDepositInput}
                            onChange={(e) => {
                              const raw = e.target.value.replace(/\D/g, '');
                              setCustomDepositInput(raw ? formatNumber(Number(raw)) : '');
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                                e.preventDefault();
                                handleAddDepositPreset(customDepositInput);
                              }
                            }}
                            placeholder={t('admGrowthExt.mktCustomDepositPlaceholder')}
                            className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-xs focus:outline-none focus:border-primary"
                          />
                          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] text-muted-foreground font-bold pointer-events-none">
                            {t('admGrowthExt.mktCurrencyUnit')}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleAddDepositPreset(customDepositInput)}
                          className="flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 transition-all cursor-pointer shadow-sm active:scale-95 shrink-0"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{t('admGrowthExt.mktAddBtn')}</span>
                        </button>
                      </div>

                      <p className="text-[10px] text-muted-foreground leading-relaxed italic">
                        {t('admGrowthExt.mktDepositHintPre')}<b>{t('admGrowthExt.mktDepositHintBtnName')}</b>{t('admGrowthExt.mktDepositHintPost')}
                      </p>
                    </div>
                  )}
                </div>

                {/* Action buttons footer row */}
                <div className="flex items-center justify-between pt-3 border-t border-border/40 text-xs mt-3">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`w-2 h-2 rounded-full ${
                        isItemEnabled ? 'bg-emerald-400 animate-pulse' : 'bg-slate-500'
                      }`}
                    />
                    <span className="text-[11px] font-semibold text-muted-foreground">
                      {isItemEnabled ? t('admGrowthExt.mktItemRunning') : t('admGrowthExt.mktItemPaused')}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={item.testAction}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-muted hover:bg-muted/80 text-foreground border border-border transition-colors cursor-pointer active:scale-95"
                    title={t('admGrowthExt.mktFireTestTitle')}
                  >
                    <Eye className="w-3 h-3 text-primary" />
                    <span>{t('admGrowthExt.mktFireTestBtn')}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const filteredAccounts = (config?.virtualAccounts || []).filter((a) =>
    a.toLowerCase().includes(accountSearch.toLowerCase())
  );

  const MARKETING_SUB_TABS: Array<{
    id: 'general' | 'types' | 'accounts' | 'products' | 'votes' | 'preview' | 'audit-token' | 'virtual-stats';
    index: number;
    total: number;
    shortTitle: string;
    fullTitle: string;
    subtext: string;
    icon: React.ComponentType<{ className?: string }>;
    badge?: string;
    badgeTone?: 'emerald' | 'amber' | 'primary' | 'muted';
    isLast?: boolean;
  }> = [
    {
      id: 'general',
      index: 1,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab1Short'),
      fullTitle: t('admGrowthExt.mktTab1Full'),
      subtext: t('admGrowthExt.mktTab1Sub'),
      icon: Settings,
      badge: config.isEnabled ? t('admGrowthExt.mktBadgeOn') : t('admGrowthExt.mktBadgeOff'),
      badgeTone: config.isEnabled ? 'emerald' : 'muted',
    },
    {
      id: 'types',
      index: 2,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab2Short'),
      fullTitle: t('admGrowthExt.mktTab2Full'),
      subtext: t('admGrowthExt.mktTab2Sub'),
      icon: SlidersHorizontal,
      badge: t('admGrowthExt.mktTab2Badge', { count: activeTypesCount }),
      badgeTone: activeTypesCount > 0 ? 'emerald' : 'amber',
    },
    {
      id: 'accounts',
      index: 3,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab3Short'),
      fullTitle: t('admGrowthExt.mktTab3Full'),
      subtext: t('admGrowthExt.mktTab3Sub'),
      icon: Users,
      badge: t('admGrowthExt.mktTab3Badge', { count: (config?.virtualAccounts || []).length }),
      badgeTone: 'primary',
    },
    {
      id: 'products',
      index: 4,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab4Short'),
      fullTitle: t('admGrowthExt.mktTab4Full'),
      subtext: t('admGrowthExt.mktTab4Sub'),
      icon: ShoppingBag,
      badge: t('admGrowthExt.mktTab4Badge'),
      badgeTone: 'muted',
    },
    {
      id: 'votes',
      index: 5,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab5Short'),
      fullTitle: t('admGrowthExt.mktTab5Full'),
      subtext: t('admGrowthExt.mktTab5Sub'),
      icon: TrendingUp,
      badge: t('admGrowthExt.mktTab5Badge', { rate: config?.voteConfig?.activeRate ?? 96 }),
      badgeTone: 'emerald',
    },
    {
      id: 'preview',
      index: 6,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab6Short'),
      fullTitle: t('admGrowthExt.mktTab6Full'),
      subtext: t('admGrowthExt.mktTab6Sub'),
      icon: Eye,
      badge: t('admGrowthExt.mktTab6Badge'),
      badgeTone: 'amber',
    },
    {
      id: 'audit-token',
      index: 7,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab7Short'),
      fullTitle: t('admGrowthExt.mktTab7Full'),
      subtext: t('admGrowthExt.mktTab7Sub'),
      icon: KeyRound,
      badge: t('admGrowthExt.mktTab7Badge'),
      badgeTone: 'primary',
    },
    {
      id: 'virtual-stats',
      index: 8,
      total: 8,
      shortTitle: t('admGrowthExt.mktTab8Short'),
      fullTitle: t('admGrowthExt.mktTab8Full'),
      subtext: t('admGrowthExt.mktTab8Sub'),
      icon: Layers,
      badge: t('admGrowthExt.mktTab8Badge'),
      badgeTone: 'primary',
      isLast: true,
    },
  ];

  const currentTabIndex = MARKETING_SUB_TABS.findIndex((tab) => tab.id === activeSubTab);
  const currentTab = MARKETING_SUB_TABS[currentTabIndex !== -1 ? currentTabIndex : 0];
  const prevTab = currentTabIndex > 0 ? MARKETING_SUB_TABS[currentTabIndex - 1] : null;
  const nextTab = currentTabIndex < MARKETING_SUB_TABS.length - 1 ? MARKETING_SUB_TABS[currentTabIndex + 1] : null;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 p-5 rounded-2xl bg-card border border-border/80 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-primary to-accent flex items-center justify-center text-white shadow-lg shadow-primary/20 shrink-0">
            <Megaphone className="w-6 h-6" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl sm:text-2xl font-heading font-extrabold text-foreground">
                {t('admGrowthExt.mktHeaderTitle')}
              </h2>
              <span
                className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${
                  config.isEnabled
                    ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                    : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                }`}
              >
                {config.isEnabled ? t('admGrowthExt.mktHeaderStatusOn') : t('admGrowthExt.mktHeaderStatusOff')}
              </span>
            </div>
            <p className="text-xs sm:text-sm text-muted-foreground mt-0.5">
              {t('admGrowthExt.mktHeaderSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
          <button
            type="button"
            onClick={handleResetDefaults}
            className="flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-muted hover:bg-muted/80 text-muted-foreground hover:text-foreground border border-border transition-colors cursor-pointer"
            title={t('admGrowthExt.mktResetBtnTitle')}
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{t('admGrowthExt.mktResetBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleSaveConfig}
            disabled={isSaving}
            className="flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-white shadow-md shadow-primary/25 transition-all cursor-pointer active:scale-95 disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>{isSaving ? t('admGrowthExt.mktSavingBtn') : t('admGrowthExt.mktSaveConfigBtn')}</span>
          </button>
        </div>
      </div>

      {/* ==================================================================== */}
      {/* NAVIGATION BAR FOR {MARKETING_SUB_TABS.length} SETTINGS SECTIONS: 100% VISIBLE IN SINGLE SCREEN */}
      {/* ==================================================================== */}
      <div className="sticky top-2 z-30 space-y-2 p-2 sm:p-2.5 rounded-2xl bg-card/95 backdrop-blur-md border border-border/90 shadow-md">
        {/* Overview status bar: clearly indicates {MARKETING_SUB_TABS.length}/{MARKETING_SUB_TABS.length} settings sections with none hidden */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-heading font-extrabold text-foreground flex items-center gap-1.5">
              <SlidersHorizontal className="w-4 h-4 text-primary" />
              <span>{t('admGrowthExt.mktMapHeading', { total: MARKETING_SUB_TABS.length })}</span>
            </span>
            <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-primary/15 text-indigo-700 dark:text-indigo-300 border border-primary/30 font-mono font-bold">
              {t('admGrowthExt.mktMapViewing', { current: currentTabIndex + 1, total: MARKETING_SUB_TABS.length, title: currentTab.fullTitle })}
            </span>
          </div>

          <div className="flex items-center gap-2 text-[11px] text-muted-foreground font-mono">
            <span className="hidden sm:inline">{t('admGrowthExt.mktMapTotalNote', { total: MARKETING_SUB_TABS.length })}</span>
            <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30 font-bold">
              {t('admGrowthExt.mktMapLastBadge', { total: MARKETING_SUB_TABS.length })}
            </span>
          </div>
        </div>

        {/* Balanced 8-Tab Grid (8 Columns on Desktop) */}
        <div className="grid grid-cols-2 sm:grid-cols-4 xl:grid-cols-8 gap-1.5 sm:gap-2">
          {MARKETING_SUB_TABS.map((tab) => {
            const isActive = activeSubTab === tab.id;
            const Icon = tab.icon;

            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveSubTab(tab.id)}
                title={`${tab.index}/${MARKETING_SUB_TABS.length}: ${tab.fullTitle} • ${tab.subtext}`}
                className={`group relative flex flex-col justify-between p-2 sm:p-2.5 rounded-xl text-left transition-all cursor-pointer border select-none ${
                  isActive
                    ? 'bg-gradient-to-br from-primary via-primary to-primary-hover text-white border-primary shadow-md shadow-primary/25 ring-2 ring-primary/40'
                    : 'bg-muted/30 hover:bg-muted/70 text-muted-foreground hover:text-foreground border-border/70 hover:border-border'
                }`}
              >
                {/* Row 1: Step badge 1/8 -> 8/8 and status label */}
                <div className="flex items-center justify-between w-full gap-1 mb-1">
                  <span
                    className={`inline-flex items-center gap-1 text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded-md ${
                      isActive
                        ? 'bg-white/20 text-white'
                        : 'bg-card text-foreground border border-border/60'
                    }`}
                  >
                    <Icon className={`w-3 h-3 shrink-0 ${isActive ? 'text-white' : 'text-primary'}`} />
                    <span>{tab.index}/{MARKETING_SUB_TABS.length}</span>
                  </span>

                  {tab.badge && (
                    <span
                      className={`text-[9px] font-mono font-extrabold px-1.5 py-0.5 rounded-md border shrink-0 ${
                        isActive
                          ? 'bg-white/25 text-white border-white/40'
                          : tab.badgeTone === 'emerald'
                          ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                          : tab.badgeTone === 'amber'
                          ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40 font-bold'
                          : tab.badgeTone === 'primary'
                          ? 'bg-primary/15 text-indigo-700 dark:text-indigo-300 border-primary/30'
                          : 'bg-muted text-muted-foreground border-border/60'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </div>

                {/* Row 2: Crisp section title without wrapping */}
                <div className="w-full">
                  <div
                    className={`font-heading font-extrabold text-[11px] sm:text-xs leading-tight truncate ${
                      isActive ? 'text-white' : 'text-foreground group-hover:text-primary-light'
                    }`}
                  >
                    {tab.shortTitle}
                  </div>
                  <div
                    className={`text-[9px] sm:text-[10px] leading-tight truncate mt-0.5 ${
                      isActive ? 'text-white/80' : 'text-muted-foreground'
                    }`}
                  >
                    {tab.subtext}
                  </div>
                </div>

                {/* Active indicator underline */}
                {isActive && (
                  <span className="absolute -bottom-1 left-1/2 -translate-x-1/2 w-5 h-1 rounded-full bg-white shadow-sm" />
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ==================================================================== */}
      {/* SUB-TAB 1: GENERAL CONFIGURATION & FREQUENCY                          */}
      {/* ==================================================================== */}
      {activeSubTab === 'general' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Card: Toggle Individual Notification Types */}
          {renderNotificationTypesSection()}

          {/* Box 1: Toggle & Timing */}
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <Zap className="w-4 h-4 text-primary" />
              <span>{t('admGrowthExt.mktBox1Title')}</span>
            </h3>

            {/* Master switch */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
              <div>
                <p className="font-bold text-sm text-foreground">{t('admGrowthExt.mktMasterToggleTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('admGrowthExt.mktMasterToggleDesc')}</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.isEnabled}
                  onChange={(e) => handleToggleMasterEnabled(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>

            {/* Partial username masking */}
            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
              <div>
                <p className="font-bold text-sm text-foreground">{t('admGrowthExt.mktMaskToggleTitle')}</p>
                <p className="text-xs text-muted-foreground">
                  {t('admGrowthExt.mktMaskToggleDescPre')}<code className="text-primary-light">098****321</code>, <code className="text-primary-light">Minh***</code>{t('admGrowthExt.mktMaskToggleDescPost')}
                </p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.isNameMasked}
                  onChange={(e) => handleToggleNameMasked(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
              </label>
            </div>

            {/* On-screen Popup Toast position */}
            <div className="p-3.5 rounded-xl bg-muted/40 border border-border space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold text-sm text-foreground flex items-center gap-2">
                    <SlidersHorizontal className="w-4 h-4 text-primary" />
                    <span>{t('admGrowthExt.mktToastPosHeading')}</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {t('admGrowthExt.mktToastPosDesc')}
                  </p>
                </div>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded-md bg-primary/10 border border-primary/25 text-primary font-bold shrink-0">
                  {config.toastPosition === 'bottom-right'
                    ? t('admGrowthExt.mktPosBottomRightShort')
                    : config.toastPosition === 'top-left'
                    ? t('admGrowthExt.mktPosTopLeftShort')
                    : config.toastPosition === 'top-right'
                    ? t('admGrowthExt.mktPosTopRightShort')
                    : t('admGrowthExt.mktPosBottomLeftDefaultShort')}
                </span>
              </div>

              {/* 4 Corner Options */}
              <div className="grid grid-cols-2 gap-2.5">
                {[
                  {
                    id: 'bottom-left' as ToastPosition,
                    label: t('admGrowthExt.mktPosBottomLeftShort'),
                    sub: t('admGrowthExt.mktPosBottomLeftSub'),
                    cornerDot: 'bottom-1.5 left-1.5',
                  },
                  {
                    id: 'bottom-right' as ToastPosition,
                    label: t('admGrowthExt.mktPosBottomRightShort'),
                    sub: t('admGrowthExt.mktPosBottomRightSub'),
                    cornerDot: 'bottom-1.5 right-1.5',
                  },
                  {
                    id: 'top-left' as ToastPosition,
                    label: t('admGrowthExt.mktPosTopLeftShort'),
                    sub: t('admGrowthExt.mktPosTopLeftSub'),
                    cornerDot: 'top-1.5 left-1.5',
                  },
                  {
                    id: 'top-right' as ToastPosition,
                    label: t('admGrowthExt.mktPosTopRightShort'),
                    sub: t('admGrowthExt.mktPosTopRightSub'),
                    cornerDot: 'top-1.5 right-1.5',
                  },
                ].map((pos) => {
                  const isSelected = (config.toastPosition || 'bottom-left') === pos.id;
                  return (
                    <button
                      key={pos.id}
                      type="button"
                      onClick={() => handleSelectToastPosition(pos.id)}
                      className={`relative flex items-center gap-3 p-2.5 rounded-xl border text-left transition-all cursor-pointer ${
                        isSelected
                          ? 'bg-primary/15 border-primary shadow-sm text-foreground ring-1 ring-primary'
                          : 'bg-card hover:bg-muted/70 border-border/80 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {/* Mini monitor preview with active dot */}
                      <div className="relative w-8 h-6 rounded border border-border bg-slate-900 shrink-0 flex items-center justify-center overflow-hidden">
                        <div
                          className={`absolute w-1.5 h-1.5 rounded-full transition-all ${pos.cornerDot} ${
                            isSelected
                              ? 'bg-primary shadow-[0_0_6px_rgba(234,88,12,0.9)] scale-125'
                              : 'bg-slate-600'
                          }`}
                        />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1">
                          <span className={`text-xs font-bold truncate ${isSelected ? 'text-primary' : 'text-foreground'}`}>
                            {pos.label}
                          </span>
                          {isSelected && <CheckCircle2 className="w-3 h-3 text-primary shrink-0" />}
                        </div>
                        <p className="text-[10px] text-muted-foreground truncate">{pos.sub}</p>
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Slider 1: Display duration */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-foreground">{t('admGrowthExt.mktDisplayDurLabel')}</span>
                <span className="text-primary font-mono font-bold">{t('admGrowthExt.mktSecondsValue', { seconds: config.displayDuration })}</span>
              </div>
              <input
                type="range"
                min="3"
                max="10"
                step="1"
                value={config.displayDuration}
                onChange={(e) => setConfig((prev) => ({ ...prev, displayDuration: Number(e.target.value) }))}
                className="w-full accent-primary cursor-pointer"
              />
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktDisplayDurHint')}</p>
            </div>

            {/* Slider 2: Interval between notifications */}
            <div className="grid grid-cols-2 gap-3 pt-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktIntervalMinLabel')}</label>
                <input
                  type="number"
                  min="5"
                  max="60"
                  value={config.intervalMin}
                  onChange={(e) => setConfig((prev) => ({ ...prev, intervalMin: Number(e.target.value) }))}
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktIntervalMaxLabel')}</label>
                <input
                  type="number"
                  min="10"
                  max="120"
                  value={config.intervalMax}
                  onChange={(e) => setConfig((prev) => ({ ...prev, intervalMax: Number(e.target.value) }))}
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>

              <div className="col-span-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-700 dark:text-amber-300 leading-relaxed">
                <b>{t('admGrowthExt.mktSpeedTipTitle')}</b>{t('admGrowthExt.mktSpeedTipBody')}
              </div>
            </div>

            {/* Initial delay on page entry */}
            <div className="space-y-1 pt-1">
              <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktInitDelayLabel')}</label>
              <div className="flex items-center gap-3">
                <input
                  type="number"
                  min="1"
                  max="30"
                  value={config.initialDelay}
                  onChange={(e) => setConfig((prev) => ({ ...prev, initialDelay: Number(e.target.value) }))}
                  className="w-24 px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
                <span className="text-xs text-muted-foreground">{t('admGrowthExt.mktInitDelayHint')}</span>
              </div>
            </div>

            {/* Cooldown (CD) for real user notifications */}
            <div className="p-3.5 rounded-xl bg-blue-500/10 border border-blue-500/25 space-y-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-foreground flex items-center gap-1.5 font-bold">
                  <ShieldCheck className="w-4 h-4 text-blue-400" />
                  <span>{t('admGrowthExt.mktRealCdLabel')}</span>
                </span>
                <span className="text-blue-400 font-mono font-bold text-sm">
                  {t('admGrowthExt.mktSecondsValue', { seconds: config.realUserCooldownSec ?? 20 })}
                </span>
              </div>
              <input
                type="range"
                min="5"
                max="60"
                step="5"
                value={config.realUserCooldownSec ?? 20}
                onChange={(e) => setConfig((prev) => ({ ...prev, realUserCooldownSec: Number(e.target.value) }))}
                className="w-full accent-blue-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                <span>{t('admGrowthExt.mktRealCdFast')}</span>
                <span>{t('admGrowthExt.mktRealCdDefault')}</span>
                <span>35s</span>
                <span>{t('admGrowthExt.mktRealCdStrict')}</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-relaxed">
                {t('admGrowthExt.mktRealCdDesc')}
              </p>
            </div>

            {/* Random relative timestamp offset settings (Just now to 30s - 600s) */}
            <div className="p-4 rounded-xl bg-muted/30 border border-border/80 space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-bold text-sm text-foreground flex items-center gap-1.5">
                    <Clock className="w-4 h-4 text-emerald-400" />
                    <span>{t('admGrowthExt.mktTimeAgoHeading')}</span>
                  </p>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    {t('admGrowthExt.mktTimeAgoDesc')}
                  </p>
                </div>
                <label className="relative inline-flex items-center cursor-pointer shrink-0">
                  <input
                    type="checkbox"
                    checked={config.timeAgoConfig?.enabled !== false}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        timeAgoConfig: {
                          enabled: e.target.checked,
                          maxDelaySeconds: prev.timeAgoConfig?.maxDelaySeconds ?? 30,
                        },
                      }))
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
                </label>
              </div>

              {config.timeAgoConfig?.enabled !== false && (
                <div className="space-y-2 pt-1 border-t border-border/50">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-foreground">{t('admGrowthExt.mktTimeAgoMaxLabel')}</span>
                    <span className="text-emerald-400 font-mono font-bold text-sm">
                      {t('admGrowthExt.mktSecondsValue', { seconds: config.timeAgoConfig?.maxDelaySeconds ?? 30 })} (
                      {(config.timeAgoConfig?.maxDelaySeconds ?? 30) >= 60
                        ? ((config.timeAgoConfig?.maxDelaySeconds ?? 30) % 60 > 0
                            ? t('admGrowthExt.mktTimeAgoMinSec', {
                                min: Math.floor((config.timeAgoConfig?.maxDelaySeconds ?? 30) / 60),
                                sec: (config.timeAgoConfig?.maxDelaySeconds ?? 30) % 60,
                              })
                            : t('admGrowthExt.mktTimeAgoMinOnly', {
                                min: Math.floor((config.timeAgoConfig?.maxDelaySeconds ?? 30) / 60),
                              }))
                        : `${config.timeAgoConfig?.maxDelaySeconds ?? 30}s`}
                      )
                    </span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="600"
                    step="5"
                    value={config.timeAgoConfig?.maxDelaySeconds ?? 30}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        timeAgoConfig: {
                          enabled: prev.timeAgoConfig?.enabled !== false,
                          maxDelaySeconds: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>5s</span>
                    <span>{t('admGrowthExt.mktTimeScale30')}</span>
                    <span>{t('admGrowthExt.mktTimeScale120')}</span>
                    <span>{t('admGrowthExt.mktTimeScale300')}</span>
                    <span>{t('admGrowthExt.mktTimeScale600')}</span>
                  </div>
                  <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/20 text-[11px] text-emerald-700 dark:text-emerald-300/90 space-y-1">
                    <p className="font-semibold text-emerald-800 dark:text-emerald-200">
                      {t('admGrowthExt.mktTimeRuleHeading')}
                    </p>
                    <p>{t('admGrowthExt.mktTimeRule1')}</p>
                    <p>{t('admGrowthExt.mktTimeRule2')}</p>
                    <p>{t('admGrowthExt.mktTimeRule3')}</p>
                    <p className="text-amber-700 dark:text-amber-300 font-medium pt-0.5">
                      {t('admGrowthExt.mktTimeRuleException')}
                    </p>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Box 2: Peak hours window */}
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <Clock className="w-4 h-4 text-amber-400" />
              <span>{t('admGrowthExt.mktPeakTitle')}</span>
            </h3>

            <div className="flex items-center justify-between p-3 rounded-xl bg-muted/40 border border-border">
              <div>
                <p className="font-bold text-sm text-foreground">{t('admGrowthExt.mktPeakToggleTitle')}</p>
                <p className="text-xs text-muted-foreground">{t('admGrowthExt.mktPeakToggleDesc')}</p>
              </div>
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.peakHours.enabled}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      peakHours: { ...prev.peakHours, enabled: e.target.checked },
                    }))
                  }
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktPeakStartLabel')}</label>
                <input
                  type="time"
                  value={config.peakHours.startTime}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      peakHours: { ...prev.peakHours, startTime: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktPeakEndLabel')}</label>
                <input
                  type="time"
                  value={config.peakHours.endTime}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      peakHours: { ...prev.peakHours, endTime: e.target.value },
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>
            </div>

            <div className="space-y-1.5 pt-1">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-foreground">{t('admGrowthExt.mktPeakMultLabel')}</span>
                <span className="text-amber-400 font-mono font-bold">{t('admGrowthExt.mktPeakMultValue', { multiplier: config.peakHours.multiplier })}</span>
              </div>
              <input
                type="range"
                min="1.5"
                max="4.0"
                step="0.5"
                value={config.peakHours.multiplier}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    peakHours: { ...prev.peakHours, multiplier: Number(e.target.value) },
                  }))
                }
                className="w-full accent-amber-400 cursor-pointer"
              />
              <p className="text-[11px] text-muted-foreground">
                {t('admGrowthExt.mktPeakMultHint')}
              </p>
            </div>

            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-amber-400 shrink-0" />
                <span>{t('admGrowthExt.mktPeakStatusHeading')}</span>
              </p>
              <p className="text-[11px] text-muted-foreground font-sans">
                {marketingService.isCurrentPeakHour()
                  ? t('admGrowthExt.mktPeakStatusHot')
                  : t('admGrowthExt.mktPeakStatusNormal')}
              </p>
            </div>
          </div>

          {/* Box 3: Offline Growth Catch-Up Engine */}
          <div className="col-span-1 lg:col-span-2 p-5 rounded-2xl bg-card border border-border/80 space-y-5 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
                  <RotateCcw className="w-4 h-4 text-primary" />
                  <span>{t('admGrowthExt.mktOfflineTitle')}</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t('admGrowthExt.mktOfflineDesc')}
                </p>
              </div>

              {/* Enable / Disable mode */}
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs font-semibold text-foreground">
                  {config.offlineCatchUp?.enabled ?? true ? t('admGrowthExt.mktBadgeOn') : t('admGrowthExt.mktBadgeOff')}
                </span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.offlineCatchUp?.enabled ?? true}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        offlineCatchUp: {
                          ...prev.offlineCatchUp,
                          enabled: e.target.checked,
                          scope: prev.offlineCatchUp?.scope ?? 'all',
                          mode: prev.offlineCatchUp?.mode ?? 'auto',
                          intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                          incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                          maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                          outOfStockEnabled: prev.offlineCatchUp?.outOfStockEnabled ?? false,
                          outOfStockMaxUnits: prev.offlineCatchUp?.outOfStockMaxUnits ?? 10,
                          outOfStockIncrementStep: prev.offlineCatchUp?.outOfStockIncrementStep ?? 1,
                        },
                      }))
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>
            </div>

            {config.offlineCatchUp?.enabled !== false && (
              <div className="space-y-4 pt-2 border-t border-border/60">
                {/* 1. Applicable scope */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <span>{t('admGrowthExt.mktOfflineScopeLabel')}</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          offlineCatchUp: {
                            ...prev.offlineCatchUp,
                            enabled: prev.offlineCatchUp?.enabled ?? true,
                            scope: 'all',
                            mode: prev.offlineCatchUp?.mode ?? 'auto',
                            intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                            incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                            maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        (config.offlineCatchUp?.scope ?? 'all') === 'all'
                          ? 'bg-primary/10 border-primary text-foreground shadow-sm ring-1 ring-primary/40'
                          : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      <div className="font-bold text-xs text-foreground flex items-center gap-1.5">
                        <span>{t('admGrowthExt.mktOfflineScopeAllTitle')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                        {t('admGrowthExt.mktOfflineScopeAllDesc')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          offlineCatchUp: {
                            ...prev.offlineCatchUp,
                            enabled: prev.offlineCatchUp?.enabled ?? true,
                            scope: 'server_only',
                            mode: prev.offlineCatchUp?.mode ?? 'auto',
                            intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                            incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                            maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        config.offlineCatchUp?.scope === 'server_only'
                          ? 'bg-primary/10 border-primary text-foreground shadow-sm ring-1 ring-primary/40'
                          : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      <div className="font-bold text-xs text-foreground flex items-center gap-1.5">
                        <span>{t('admGrowthExt.mktOfflineScopeSrvTitle')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                        {t('admGrowthExt.mktOfflineScopeSrvDesc')}
                      </p>
                    </button>
                  </div>
                </div>

                {/* 2. Growth calculation mode */}
                <div className="space-y-2">
                  <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
                    <span>{t('admGrowthExt.mktOfflineModeLabel')}</span>
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          offlineCatchUp: {
                            ...prev.offlineCatchUp,
                            enabled: prev.offlineCatchUp?.enabled ?? true,
                            scope: prev.offlineCatchUp?.scope ?? 'all',
                            mode: 'auto',
                            intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                            incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                            maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        (config.offlineCatchUp?.mode ?? 'auto') === 'auto'
                          ? 'bg-emerald-500/10 border-emerald-500 text-foreground shadow-sm ring-1 ring-emerald-500/40'
                          : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      <div className="font-bold text-xs text-foreground flex items-center gap-1.5">
                        <Sparkles className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t('admGrowthExt.mktOfflineModeAutoTitle')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                        {t('admGrowthExt.mktOfflineModeAutoDesc')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({
                          ...prev,
                          offlineCatchUp: {
                            ...prev.offlineCatchUp,
                            enabled: prev.offlineCatchUp?.enabled ?? true,
                            scope: prev.offlineCatchUp?.scope ?? 'all',
                            mode: 'custom',
                            intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                            incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                            maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                          },
                        }))
                      }
                      className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                        config.offlineCatchUp?.mode === 'custom'
                          ? 'bg-amber-500/10 border-amber-500 text-foreground shadow-sm ring-1 ring-amber-500/40'
                          : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/50'
                      }`}
                    >
                      <div className="font-bold text-xs text-foreground flex items-center gap-1.5">
                        <Wrench className="w-3.5 h-3.5 text-amber-400" />
                        <span>{t('admGrowthExt.mktOfflineModeCustomTitle')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground mt-1 leading-relaxed">
                        {t('admGrowthExt.mktOfflineModeCustomDesc')}
                      </p>
                    </button>
                  </div>
                </div>

                {/* 3. Custom mode detailed settings */}
                {config.offlineCatchUp?.mode === 'custom' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20">
                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktOfflineIntervalLabel')}</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max="120"
                          value={config.offlineCatchUp?.intervalMinutes ?? 15}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              offlineCatchUp: {
                                ...prev.offlineCatchUp,
                                enabled: prev.offlineCatchUp?.enabled ?? true,
                                scope: prev.offlineCatchUp?.scope ?? 'all',
                                mode: 'custom',
                                intervalMinutes: Math.max(1, Number(e.target.value)),
                                incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                                maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                              },
                            }))
                          }
                          className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                        />
                        <span className="text-xs text-muted-foreground shrink-0">{t('admGrowthExt.mktUnitMinutes')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktOfflineIntervalHint')}</p>
                    </div>

                    <div className="space-y-1">
                      <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktOfflineStepLabel')}</label>
                      <div className="flex items-center gap-2">
                        <input
                          type="number"
                          min="1"
                          max="20"
                          value={config.offlineCatchUp?.incrementStep ?? 1}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              offlineCatchUp: {
                                ...prev.offlineCatchUp,
                                enabled: prev.offlineCatchUp?.enabled ?? true,
                                scope: prev.offlineCatchUp?.scope ?? 'all',
                                mode: 'custom',
                                intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                                incrementStep: Math.max(1, Number(e.target.value)),
                                maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                              },
                            }))
                          }
                          className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                        />
                        <span className="text-xs text-muted-foreground shrink-0">{t('admGrowthExt.mktUnitOrders')}</span>
                      </div>
                      <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktOfflineStepHint')}</p>
                    </div>
                  </div>
                )}

                {/* 4. Maximum increment cap */}
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-foreground">{t('admGrowthExt.mktOfflineCapLabel')}</span>
                    <span className="text-primary font-mono font-bold text-sm">
                      {t('admGrowthExt.mktOfflineCapValue', { count: config.offlineCatchUp?.maxCatchUpUnits ?? 30 })}
                    </span>
                  </div>
                  <input
                    type="range"
                    min="5"
                    max="100"
                    step="5"
                    value={config.offlineCatchUp?.maxCatchUpUnits ?? 30}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        offlineCatchUp: {
                          ...prev.offlineCatchUp,
                          enabled: prev.offlineCatchUp?.enabled ?? true,
                          scope: prev.offlineCatchUp?.scope ?? 'all',
                          mode: prev.offlineCatchUp?.mode ?? 'auto',
                          intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                          incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                          maxCatchUpUnits: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-primary cursor-pointer"
                  />
                  <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                    <span>{t('admGrowthExt.mktOrdersCount', { count: 5 })}</span>
                    <span>{t('admGrowthExt.mktOrdersDefault', { count: 30 })}</span>
                    <span>{t('admGrowthExt.mktOrdersCount', { count: 60 })}</span>
                    <span>{t('admGrowthExt.mktOrdersCount', { count: 100 })}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {t('admGrowthExt.mktOfflineCapHint')}
                  </p>
                </div>

                {/* 5. Dedicated Out-of-Stock Catch-Up */}
                <div className="p-4 rounded-xl bg-amber-500/5 border border-amber-500/30 space-y-3.5">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="flex items-center gap-2">
                        <span className="font-heading font-bold text-xs text-foreground flex items-center gap-1.5">
                          <PackageX className="w-3.5 h-3.5 text-amber-500" />
                          <span>{t('admGrowthExt.mktOosTitle')}</span>
                        </span>
                        <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${
                          config.offlineCatchUp?.outOfStockEnabled
                            ? 'bg-amber-500/10 text-amber-500 border border-amber-500/30'
                            : 'bg-muted text-muted-foreground border border-border'
                        }`}>
                          {config.offlineCatchUp?.outOfStockEnabled ? t('admGrowthExt.mktBadgeOn') : t('admGrowthExt.mktOosDefaultOffBadge')}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        {t('admGrowthExt.mktOosDesc')}
                      </p>
                    </div>

                    <div className="flex items-center gap-2.5 shrink-0">
                      <label className="relative inline-flex items-center cursor-pointer">
                        <input
                          type="checkbox"
                          checked={config.offlineCatchUp?.outOfStockEnabled ?? false}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              offlineCatchUp: {
                                ...prev.offlineCatchUp,
                                enabled: prev.offlineCatchUp?.enabled ?? true,
                                scope: prev.offlineCatchUp?.scope ?? 'all',
                                mode: prev.offlineCatchUp?.mode ?? 'auto',
                                intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                                incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                                maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                                outOfStockEnabled: e.target.checked,
                                outOfStockMaxUnits: prev.offlineCatchUp?.outOfStockMaxUnits ?? 10,
                                outOfStockIncrementStep: prev.offlineCatchUp?.outOfStockIncrementStep ?? 1,
                              },
                            }))
                          }
                          className="sr-only peer"
                        />
                        <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-amber-500"></div>
                      </label>
                    </div>
                  </div>

                  {/* Count tuning when Out-of-Stock Catch-Up is enabled */}
                  {config.offlineCatchUp?.outOfStockEnabled && (
                    <div className="pt-3 border-t border-amber-500/20 space-y-3">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span className="text-foreground">{t('admGrowthExt.mktOosCapLabel')}</span>
                        <span className="text-amber-500 font-mono font-bold text-sm">
                          {t('admGrowthExt.mktOfflineCapValue', { count: config.offlineCatchUp?.outOfStockMaxUnits ?? 10 })}
                        </span>
                      </div>
                      <div className="flex items-center gap-3">
                        <input
                          type="range"
                          min="1"
                          max="50"
                          step="1"
                          value={config.offlineCatchUp?.outOfStockMaxUnits ?? 10}
                          onChange={(e) =>
                            setConfig((prev) => ({
                              ...prev,
                              offlineCatchUp: {
                                ...prev.offlineCatchUp,
                                enabled: prev.offlineCatchUp?.enabled ?? true,
                                scope: prev.offlineCatchUp?.scope ?? 'all',
                                mode: prev.offlineCatchUp?.mode ?? 'auto',
                                intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                                incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                                maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                                outOfStockEnabled: true,
                                outOfStockMaxUnits: Math.max(1, Number(e.target.value)),
                                outOfStockIncrementStep: prev.offlineCatchUp?.outOfStockIncrementStep ?? 1,
                              },
                            }))
                          }
                          className="flex-1 accent-amber-500 cursor-pointer"
                        />
                        <div className="flex items-center gap-1.5 shrink-0">
                          <input
                            type="number"
                            min="1"
                            max="50"
                            value={config.offlineCatchUp?.outOfStockMaxUnits ?? 10}
                            onChange={(e) =>
                              setConfig((prev) => ({
                                ...prev,
                                offlineCatchUp: {
                                  ...prev.offlineCatchUp,
                                  enabled: prev.offlineCatchUp?.enabled ?? true,
                                  scope: prev.offlineCatchUp?.scope ?? 'all',
                                  mode: prev.offlineCatchUp?.mode ?? 'auto',
                                  intervalMinutes: prev.offlineCatchUp?.intervalMinutes ?? 15,
                                  incrementStep: prev.offlineCatchUp?.incrementStep ?? 1,
                                  maxCatchUpUnits: prev.offlineCatchUp?.maxCatchUpUnits ?? 30,
                                  outOfStockEnabled: true,
                                  outOfStockMaxUnits: Math.max(1, Number(e.target.value) || 1),
                                  outOfStockIncrementStep: prev.offlineCatchUp?.outOfStockIncrementStep ?? 1,
                                },
                              }))
                            }
                            className="w-16 px-2.5 py-1 text-center font-mono text-xs rounded-lg bg-card border border-border text-foreground font-bold"
                          />
                          <span className="text-xs text-muted-foreground">{t('admGrowthExt.mktUnitOrders')}</span>
                        </div>
                      </div>
                      <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                        <span>{t('admGrowthExt.mktOrdersCount', { count: 1 })}</span>
                        <span>{t('admGrowthExt.mktOrdersDefault', { count: 10 })}</span>
                        <span>{t('admGrowthExt.mktOrdersCount', { count: 25 })}</span>
                        <span>{t('admGrowthExt.mktOrdersCount', { count: 50 })}</span>
                      </div>
                    </div>
                  )}
                </div>

                {/* 6. Mechanism explanation block */}
                <div className="p-3.5 rounded-xl bg-primary/10 border border-primary/20 text-xs text-primary-light space-y-1">
                  <p className="font-bold flex items-center gap-1.5 text-primary">
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{t('admGrowthExt.mktOfflineExplainTitle')}</span>
                  </p>
                  <p className="text-[11px] text-muted-foreground font-sans leading-relaxed">
                    {t('admGrowthExt.mktOfflineExplainLine1')}<br />
                    {t('admGrowthExt.mktOfflineExplainLine2')}<br />
                    {t('admGrowthExt.mktOfflineExplainLine3')}
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Card 4: Universal Server Snap-to-Grid & Counter Roll-up */}
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div className="space-y-1">
                <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
                  <RefreshCw className="w-4 h-4 text-primary" />
                  <span>{t('admGrowthExt.mktSnapTitle')}</span>
                </h3>
                <p className="text-xs text-muted-foreground">
                  {t('admGrowthExt.mktSnapDesc')}
                </p>
              </div>

              {/* Enable / Disable mode */}
              <div className="flex items-center gap-2.5 shrink-0">
                <span className="text-xs font-semibold text-foreground">
                  {config.enableGlobalSnapToGrid ?? true ? t('admGrowthExt.mktBadgeOn') : t('admGrowthExt.mktBadgeOff')}
                </span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.enableGlobalSnapToGrid ?? true}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        enableGlobalSnapToGrid: e.target.checked,
                      }))
                    }
                    className="sr-only peer"
                  />
                  <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-primary"></div>
                </label>
              </div>
            </div>

            {config.enableGlobalSnapToGrid !== false && (
              <div className="space-y-4 pt-2 border-t border-border/60">
                {/* 1. Server snap-to-grid interval */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span className="text-foreground">{t('admGrowthExt.mktSnapIntervalLabel')}</span>
                    <span className="text-primary font-mono font-bold">
                      {t('admGrowthExt.mktSnapIntervalVal', { seconds: config.syncIntervalSeconds ?? 60 })}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {[
                      { sec: 30, label: t('admGrowthExt.mktSecondsValue', { seconds: 30 }), desc: t('admGrowthExt.mktSnapOpt30Desc') },
                      { sec: 60, label: t('admGrowthExt.mktSecondsValue', { seconds: 60 }), desc: t('admGrowthExt.mktSnapOpt60Desc') },
                      { sec: 120, label: t('admGrowthExt.mktSecondsValue', { seconds: 120 }), desc: t('admGrowthExt.mktSnapOpt120Desc') },
                      { sec: 300, label: t('admGrowthExt.mktSecondsValue', { seconds: 300 }), desc: t('admGrowthExt.mktSnapOpt300Desc') },
                    ].map((item) => (
                      <button
                        key={item.sec}
                        type="button"
                        onClick={() =>
                          setConfig((prev) => ({
                            ...prev,
                            syncIntervalSeconds: item.sec,
                          }))
                        }
                        className={`p-3 rounded-xl border text-center transition-all cursor-pointer ${
                          (config.syncIntervalSeconds ?? 60) === item.sec
                            ? 'bg-primary/10 border-primary text-foreground shadow-sm ring-1 ring-primary/40'
                            : 'bg-muted/30 border-border text-muted-foreground hover:bg-muted/50'
                        }`}
                      >
                        <div className="font-bold text-xs text-foreground">{item.label}</div>
                        <div className="text-[10px] text-muted-foreground mt-0.5">{item.desc}</div>
                      </button>
                    ))}
                  </div>
                </div>

                {/* 2. Details of 4 request-saving optimizations & smooth counter roll-up */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-3.5 rounded-xl bg-muted/20 border border-border/60 text-xs text-muted-foreground">
                  <div className="space-y-1">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-amber-400" />
                      <span>{t('admGrowthExt.mktPeakRollupTitle')}</span>
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      {t('admGrowthExt.mktPeakRollupDesc')}
                    </p>
                  </div>

                  <div className="space-y-1">
                    <p className="font-semibold text-foreground flex items-center gap-1.5">
                      <Eye className="w-3.5 h-3.5 text-emerald-400" />
                      <span>{t('admGrowthExt.mktVisCacheTitle')}</span>
                    </p>
                    <p className="text-[11px] leading-relaxed">
                      {t('admGrowthExt.mktVisCacheDesc')}
                    </p>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB: TOGGLE INDIVIDUAL NOTIFICATION TYPES                         */}
      {/* ==================================================================== */}
      {activeSubTab === 'types' && (
        <div className="space-y-5">
          {renderNotificationTypesSection()}
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 2: SYSTEM PERSONA ACCOUNTS MANAGEMENT                         */}
      {/* ==================================================================== */}
      {activeSubTab === 'accounts' && (
        <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
                <Users className="w-4 h-4 text-primary" />
                <span>{t('admGrowthExt.mktAccountsTitle')}</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('admGrowthExt.mktAccountsDesc')}
              </p>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleLoadPresets}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-primary/20 hover:bg-primary/30 text-primary-light border border-primary/40 transition-colors cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{t('admGrowthExt.mktLoadPresetsBtn')}</span>
              </button>
            </div>
          </div>

          {/* Quick Add Area */}
          <div className="p-4 rounded-xl bg-muted/40 border border-border space-y-2">
            <label className="text-xs font-bold text-foreground">{t('admGrowthExt.mktAddAccountLabel')}</label>
            <div className="flex gap-2">
              <textarea
                rows={2}
                placeholder={t('admGrowthExt.mktAddAccountPlaceholder')}
                value={newAccountInput}
                onChange={(e) => setNewAccountInput(e.target.value)}
                className="flex-1 px-3 py-2 rounded-xl bg-card border border-border text-foreground text-xs font-mono"
              />
              <button
                type="button"
                onClick={handleAddAccount}
                className="px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-xs shrink-0 cursor-pointer transition-all active:scale-95"
              >
                <Plus className="w-4 h-4 mx-auto" />
                <span>{t('admGrowthExt.mktAddBtn')}</span>
              </button>
            </div>
          </div>

          {/* Search & Counter */}
          <div className="flex items-center justify-between gap-3 pt-2">
            <input
              type="text"
              placeholder={t('admGrowthExt.mktSearchAccountPlaceholder')}
              value={accountSearch}
              onChange={(e) => setAccountSearch(e.target.value)}
              className="max-w-xs px-3 py-1.5 rounded-xl bg-muted/60 border border-border text-xs text-foreground"
            />
            <span className="text-xs text-muted-foreground font-mono">
              {t('admGrowthExt.mktShowingAccounts', { shown: filteredAccounts.length, total: (config?.virtualAccounts || []).length })}
            </span>
          </div>

          {/* Account Badges Grid */}
          <div className="max-h-80 overflow-y-auto p-3 rounded-xl bg-muted/20 border border-border/60 flex flex-wrap gap-2">
            {filteredAccounts.map((acc, idx) => (
              <span
                key={`acc-${acc}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-card border border-border/80 text-xs text-foreground group"
              >
                <span className="font-mono text-[11px] text-muted-foreground">#{idx + 1}</span>
                <span>{acc}</span>
                <span className="text-[10px] text-primary-light">({marketingService.maskName(acc)})</span>
                <button
                  type="button"
                  onClick={() => handleRemoveAccount(acc)}
                  className="text-muted-foreground hover:text-rose-400 p-0.5 rounded cursor-pointer transition-colors"
                  title={t('admGrowthExt.mktRemoveAccountTitle')}
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 3: STORE, UTILITIES, GIVEAWAY WEIGHTS & VIRTUAL INVENTORY     */}
      {/* ==================================================================== */}
      {activeSubTab === 'products' && (() => {
        const combinedItems = [
          ...storeProducts.map((p) => ({
            id: p.id,
            title: p.title,
            price: Number(p.current_price ?? (p as any).price ?? 0),
            sku: (p as any).sku || p.id,
            type: 'store' as const,
            categoryLabel: p.game_name || t('admGrowthExt.mktCatStoreFallback'),
            realStock: getRealStockForItem(p.id, p.title, (p as any).sku) || Math.max(0, Number(p.stock_quantity) || 0),
          })),
          ...utilityProducts.map((u) => ({
            id: u.id,
            title: u.title,
            price: Number(u.current_price ?? (u as any).price ?? 0),
            sku: u.id,
            type: 'utility' as const,
            categoryLabel: u.category_label || u.category || t('admGrowthExt.mktCatUtilFallback'),
            realStock: getRealStockForItem(u.id, u.title) || Math.max(0, Number(u.stock_quantity) || 0),
          })),
          ...giveaways.map((gw) => {
            const poolCount = Array.isArray(gw.codes_pool) ? gw.codes_pool.length : 0;
            const remainingCount = typeof gw.remaining_codes === 'number' ? gw.remaining_codes : 0;
            const claimedCount = gw.claimed_codes || 0;
            const realStock = remainingCount > 0 ? remainingCount : (poolCount > 0 ? poolCount : Math.max(0, (gw.total_codes || 0) - claimedCount));
            return {
              id: gw.id,
              title: gw.title,
              price: 0,
              sku: gw.id,
              type: 'giveaway' as const,
              categoryLabel: t('admGrowthExt.mktEventCategory', { game: gw.game_name || t('admGrowthExt.mktGameFallback') }),
              realStock,
            };
          }),
        ];

        const filteredItems = combinedItems.filter((item) => {
          if (productCategoryFilter === 'store' && item.type !== 'store') return false;
          if (productCategoryFilter === 'utility' && item.type !== 'utility') return false;
          if (productCategoryFilter === 'giveaway' && item.type !== 'giveaway') return false;
          if (productSearch.trim()) {
            const q = productSearch.toLowerCase();
            return (
              item.title.toLowerCase().includes(q) ||
              item.sku.toLowerCase().includes(q) ||
              item.categoryLabel.toLowerCase().includes(q)
            );
          }
          return true;
        });

        return (
          <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
            <div>
              <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
                <ShoppingBag className="w-4 h-4 text-primary" />
                <span>{t('admGrowthExt.mktProductsTitle')}</span>
              </h3>
              <p className="text-xs text-muted-foreground mt-0.5">
                {t('admGrowthExt.mktProductsDescPre')}{' '}
                <strong className="text-emerald-400 ml-1">
                  {t('admGrowthExt.mktProductsDescStrong')}
                </strong>
              </p>
            </div>

            {/* Filter Tabs & Search Bar */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3 pt-1">
              <div className="flex flex-wrap items-center gap-1.5 p-1 bg-muted/60 rounded-xl border border-border">
                <button
                  type="button"
                  onClick={() => setProductCategoryFilter('all')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    productCategoryFilter === 'all'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t('admGrowthExt.mktFilterAll', { count: combinedItems.length })}
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategoryFilter('store')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    productCategoryFilter === 'store'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t('admGrowthExt.mktFilterStore', { count: storeProducts.length })}
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategoryFilter('utility')}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    productCategoryFilter === 'utility'
                      ? 'bg-teal-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Wrench className="w-3 h-3" />
                  <span>{t('admGrowthExt.mktFilterUtil', { count: utilityProducts.length })}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setProductCategoryFilter('giveaway')}
                  className={`flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                    productCategoryFilter === 'giveaway'
                      ? 'bg-rose-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Flame className="w-3 h-3" />
                  <span>{t('admGrowthExt.mktFilterGw', { count: giveaways.length })}</span>
                </button>
              </div>

              <div className="relative min-w-[220px]">
                <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="text"
                  placeholder={t('admGrowthExt.mktSearchProductsPlaceholder')}
                  value={productSearch}
                  onChange={(e) => setProductSearch(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl bg-card border border-border text-xs text-foreground placeholder:text-muted-foreground"
                />
              </div>
            </div>

            {/* Batch Configuration Card */}
            <div className="p-4 rounded-xl bg-muted/40 border border-primary/30 space-y-3">
              <div className="flex items-center justify-between">
                <span className="font-heading font-bold text-xs text-foreground flex items-center gap-1.5">
                  <Zap className="w-3.5 h-3.5 text-primary-light" />
                  <span>{t('admGrowthExt.mktBatchTitle', { count: combinedItems.length })}</span>
                </span>
                <span className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktBatchSubtitle')}</span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-5 gap-3 items-end">
                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">{t('admGrowthExt.mktBatchPriorityLabel')}</label>
                  <select
                    value={batchPriority}
                    onChange={(e) => setBatchPriority(e.target.value as ProductPriority)}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-card border border-border text-foreground font-semibold text-xs cursor-pointer"
                  >
                    <option value="high">{t('admGrowthExt.mktPrioHigh')}</option>
                    <option value="normal">{t('admGrowthExt.mktPrioNormal')}</option>
                    <option value="low">{t('admGrowthExt.mktPrioLow')}</option>
                    <option value="off">{t('admGrowthExt.mktPrioOff')}</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">{t('admGrowthExt.mktVirtualStockLabel')}</label>
                  <input
                    type="number"
                    min="0"
                    max="500"
                    value={batchVirtualStock}
                    onChange={(e) => setBatchVirtualStock(Number(e.target.value))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-card border border-border text-center font-mono text-xs text-foreground"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">{t('admGrowthExt.mktAutoRestockBatchLabel')}</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      min="1"
                      max="20"
                      value={batchThreshold}
                      onChange={(e) => setBatchThreshold(Number(e.target.value))}
                      className="w-14 px-1.5 py-1.5 rounded-lg bg-card border border-border text-center font-mono text-xs text-foreground"
                      title={t('admGrowthExt.mktThresholdTitle')}
                    />
                    <span className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktRestockPlusInline')}</span>
                    <input
                      type="number"
                      min="10"
                      max="200"
                      value={batchAmount}
                      onChange={(e) => setBatchAmount(Number(e.target.value))}
                      className="flex-1 px-1.5 py-1.5 rounded-lg bg-card border border-border text-center font-mono text-xs text-foreground"
                      title={t('admGrowthExt.mktRestockAmtTitle')}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-semibold text-muted-foreground">{t('admGrowthExt.mktMinRealStockBatchLabel')}</label>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={batchMinRealStock}
                    onChange={(e) => setBatchMinRealStock(Math.max(1, Number(e.target.value)))}
                    className="w-full px-2.5 py-1.5 rounded-lg bg-card border border-border text-center font-mono text-xs text-foreground"
                    title={t('admGrowthExt.mktMinRealStockTitle')}
                  />
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleApplyBatchToAll}
                    disabled={isSaving}
                    className="py-1.5 px-3 rounded-lg bg-primary hover:bg-primary/90 text-white font-bold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>{isSaving ? t('admGrowthExt.mktSavingBtn') : t('admGrowthExt.mktApplyAllSaveBtn')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveConfig}
                    disabled={isSaving}
                    className="py-1.5 px-3 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white font-bold text-xs shadow-sm transition-all cursor-pointer flex items-center justify-center gap-1.5 active:scale-95 disabled:opacity-50"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>{isSaving ? t('admGrowthExt.mktSavingBtn') : t('admGrowthExt.mktSaveNowBtn')}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Table */}
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="table-fixed w-full text-left text-xs">
                <thead className="bg-muted/80 text-muted-foreground font-semibold border-b border-border">
                  <tr>
                    <th className="w-[32%] p-3 truncate">{t('admGrowthExt.mktThProduct')}</th>
                    <th className="w-[12%] p-3 text-center truncate">{t('admGrowthExt.mktThRealStock')}</th>
                    <th className="w-[16%] p-3 truncate">{t('admGrowthExt.mktThPriority')}</th>
                    <th className="w-[14%] p-3 text-center truncate">{t('admGrowthExt.mktThVirtualBonus')}</th>
                    <th className="w-[14%] p-3 truncate">{t('admGrowthExt.mktThAutoRestock')}</th>
                    <th className="w-[12%] p-3 text-center truncate">{t('admGrowthExt.mktThMinReal')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {filteredItems.map((prod) => {
                    const realStock = prod.realStock;
                    const isOutOfRealStock = realStock <= 0;
                    const pw = config.productWeights[prod.id] || { ...DEFAULT_PRODUCT_MARKETING_CONFIG };

                    return (
                      <tr
                        key={prod.id}
                        className={`hover:bg-muted/30 transition-colors ${
                          isOutOfRealStock ? 'bg-rose-500/5' : ''
                        }`}
                      >
                        <td className="p-3">
                          <div className="flex items-center gap-2">
                            <span
                              className={`px-1.5 py-0.5 rounded text-[10px] font-bold shrink-0 ${
                                prod.type === 'giveaway'
                                  ? 'bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-500/30'
                                  : prod.type === 'utility'
                                  ? 'bg-teal-500/20 text-teal-700 dark:text-teal-300 border border-teal-500/30'
                                  : 'bg-primary/20 text-indigo-700 dark:text-indigo-300 border border-primary/30'
                              }`}
                            >
                              {prod.type === 'giveaway'
                                ? t('admGrowthExt.mktBadgeGw')
                                : prod.type === 'utility'
                                ? t('admGrowthExt.mktBadgeUtil')
                                : t('admGrowthExt.mktBadgeStore')}
                            </span>
                            <div className="font-bold text-foreground">{prod.title}</div>
                          </div>
                          <div className="text-[11px] text-muted-foreground font-mono mt-0.5">
                            {prod.type === 'giveaway' ? t('admGrowthExt.mktFreeLabel') : formatCurrency(prod.price)} • {prod.categoryLabel} • ID: {prod.sku}
                          </div>
                        </td>

                        <td className="p-3 text-center">
                          <span
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-mono font-bold border ${
                              realStock > 0
                                ? 'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30'
                            }`}
                          >
                            {realStock > 0 ? (
                              <>
                                <CheckCircle2 className="w-3 h-3" />
                                <span>
                                  {prod.type === 'giveaway'
                                    ? t('admGrowthExt.mktStockEventCodes', { count: realStock })
                                    : t('admGrowthExt.mktStockRealCodes', { count: realStock })}
                                </span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-3 h-3" />
                                <span>{t('admGrowthExt.mktStockOutOff')}</span>
                              </>
                            )}
                          </span>
                        </td>

                        <td className="p-3">
                          <select
                            value={pw.priority}
                            onChange={(e) =>
                              handleUpdateProductConfig(prod.id, 'priority', e.target.value as ProductPriority)
                            }
                            className="px-2.5 py-1.5 rounded-xl bg-card border border-border text-foreground font-semibold text-xs cursor-pointer"
                          >
                            <option value="high">{t('admGrowthExt.mktPrioHigh')}</option>
                            <option value="normal">{t('admGrowthExt.mktPrioNormal')}</option>
                            <option value="low">{t('admGrowthExt.mktPrioLow')}</option>
                            <option value="off">{t('admGrowthExt.mktPrioOff')}</option>
                          </select>
                        </td>

                        <td className="p-3 text-center">
                          <input
                            type="number"
                            min="0"
                            max="500"
                            value={pw.virtualStockBonus}
                            onChange={(e) =>
                              handleUpdateProductConfig(prod.id, 'virtualStockBonus', Number(e.target.value))
                            }
                            className="w-20 px-2 py-1 rounded-lg bg-card border border-border text-center font-mono text-xs text-foreground"
                          />
                        </td>

                        <td className="p-3">
                          <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                            <span>{t('admGrowthExt.mktRowWhenLe')}</span>
                            <input
                              type="number"
                              min="1"
                              max="20"
                              value={pw.autoRestockThreshold}
                              onChange={(e) =>
                                handleUpdateProductConfig(prod.id, 'autoRestockThreshold', Number(e.target.value))
                              }
                              className="w-12 px-1.5 py-0.5 rounded bg-card border border-border text-center font-mono text-xs text-foreground"
                            />
                            <span>{t('admGrowthExt.mktRowThenAdd')}</span>
                            <input
                              type="number"
                              min="10"
                              max="200"
                              value={pw.autoRestockAmount}
                              onChange={(e) =>
                                handleUpdateProductConfig(prod.id, 'autoRestockAmount', Number(e.target.value))
                              }
                              className="w-14 px-1.5 py-0.5 rounded bg-card border border-border text-center font-mono text-xs text-foreground"
                            />
                            <span>{t('admGrowthExt.mktRowUnitItems')}</span>
                          </div>
                        </td>

                        <td className="p-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <span className="text-[11px] text-muted-foreground">≥</span>
                            <input
                              type="number"
                              min="1"
                              max="100"
                              value={pw.minRealStock ?? 1}
                              onChange={(e) =>
                                handleUpdateProductConfig(prod.id, 'minRealStock', Math.max(1, Number(e.target.value)))
                              }
                              className="w-12 px-1.5 py-0.5 rounded bg-card border border-border text-center font-mono text-xs text-foreground"
                              title={t('admGrowthExt.mktRowMinRealTitle')}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        );
      })()}

      {/* ==================================================================== */}
      {/* SUB-TAB 4: CODE VOTE RATIOS                                           */}
      {/* ==================================================================== */}
      {activeSubTab === 'votes' && (
        <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm max-w-2xl">
          <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-400" />
            <span>{t('admGrowthExt.mktVotesTitle')}</span>
          </h3>
          <p className="text-xs text-muted-foreground">
            {t('admGrowthExt.mktVotesDesc')}
          </p>

          {/* Master Toggle for Vote Simulation */}
          <div className="flex items-center justify-between p-3.5 rounded-xl bg-muted/40 border border-border">
            <div>
              <p className="font-bold text-sm text-foreground">{t('admGrowthExt.mktVotesToggleTitle')}</p>
              <p className="text-xs text-muted-foreground">
                {t('admGrowthExt.mktVotesToggleDesc')}
              </p>
            </div>
            <label className="relative inline-flex items-center cursor-pointer">
              <input
                type="checkbox"
                checked={config.voteConfig.enabled !== false}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    voteConfig: { ...prev.voteConfig, enabled: e.target.checked },
                  }))
                }
                className="sr-only peer"
              />
              <div className="w-11 h-6 bg-slate-700 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500"></div>
            </label>
          </div>

          {/* Live Preview Demo Card */}
          <div className="p-4 rounded-xl bg-card border border-emerald-500/30 space-y-2">
            <span className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider block">
              {t('admGrowthExt.mktVotesPreviewHeading')}
            </span>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3 rounded-xl bg-muted/30 border border-border">
              <div>
                <span className="font-mono font-bold text-xs text-foreground bg-muted px-2 py-0.5 rounded">GIFTCODE_VIP2026</span>
                <span className="text-[11px] text-muted-foreground ml-2">{t('admGrowthExt.mktVotesSampleCodeNote')}</span>
              </div>
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-400 border border-emerald-500/30 text-xs font-bold font-mono">
                  {t('admGrowthExt.mktVotesActiveBadge', {
                    count: Math.round(((config.voteConfig.baseVotesMin + config.voteConfig.baseVotesMax) / 2) * (config.voteConfig.activeRate / 100)),
                    rate: config.voteConfig.activeRate,
                  })}
                </span>
                <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 text-xs font-bold font-mono">
                  {t('admGrowthExt.mktVotesExpiredBadge', {
                    count: Math.max(1, Math.round(((config.voteConfig.baseVotesMin + config.voteConfig.baseVotesMax) / 2) * ((100 - config.voteConfig.activeRate) / 100))),
                    rate: 100 - config.voteConfig.activeRate,
                  })}
                </span>
              </div>
            </div>
            {!config.voteConfig.enabled && (
              <p className="text-[11px] text-amber-400 font-medium">
                {t('admGrowthExt.mktVotesOffWarn')}
              </p>
            )}
          </div>

          <div className="space-y-4 pt-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-foreground">{t('admGrowthExt.mktVotesTargetRateLabel')}</span>
                <span className="text-emerald-400 font-mono font-bold">{config.voteConfig.activeRate}%</span>
              </div>
              <input
                type="range"
                min="70"
                max="99"
                step="1"
                value={config.voteConfig.activeRate}
                onChange={(e) => {
                  const val = Number(e.target.value);
                  setConfig((prev) => ({
                    ...prev,
                    voteConfig: { ...prev.voteConfig, activeRate: val, expiredRate: 100 - val },
                  }));
                }}
                className="w-full accent-emerald-500 cursor-pointer"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground font-mono">
                <span>{t('admGrowthExt.mktVotesScale70')}</span>
                <span>{t('admGrowthExt.mktVotesScale85')}</span>
                <span>{t('admGrowthExt.mktVotesScale96')}</span>
                <span>{t('admGrowthExt.mktVotesScale99')}</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span className="text-foreground">{t('admGrowthExt.mktVotesVarianceLabel')}</span>
                <span className="text-primary font-mono font-bold">±{config.voteConfig.variance}%</span>
              </div>
              <input
                type="range"
                min="1"
                max="5"
                step="1"
                value={config.voteConfig.variance}
                onChange={(e) =>
                  setConfig((prev) => ({
                    ...prev,
                    voteConfig: { ...prev.voteConfig, variance: Number(e.target.value) },
                  }))
                }
                className="w-full accent-primary cursor-pointer"
              />
              <p className="text-[11px] text-muted-foreground">
                {t('admGrowthExt.mktVotesVarianceHint')}
              </p>
            </div>

            <div className="grid grid-cols-2 gap-4 pt-2">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktVotesMinBaseLabel')}</label>
                <input
                  type="number"
                  min="10"
                  max="100"
                  value={config.voteConfig.baseVotesMin}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      voteConfig: { ...prev.voteConfig, baseVotesMin: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">{t('admGrowthExt.mktVotesMaxBaseLabel')}</label>
                <input
                  type="number"
                  min="50"
                  max="500"
                  value={config.voteConfig.baseVotesMax}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      voteConfig: { ...prev.voteConfig, baseVotesMax: Number(e.target.value) },
                    }))
                  }
                  className="w-full px-3 py-1.5 rounded-xl bg-card border border-border text-foreground font-mono text-sm"
                />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SUB-TAB 5: SIMULATOR & LIVE PREVIEW                                   */}
      {/* ==================================================================== */}
      {activeSubTab === 'preview' && (
        <div className="p-5 rounded-2xl bg-card border border-border/80 space-y-4 shadow-sm">
          <div>
            <h3 className="font-heading font-bold text-base text-foreground flex items-center gap-2">
              <Eye className="w-4 h-4 text-primary" />
              <span>{t('admGrowthExt.mktPreviewTitle')}</span>
            </h3>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t('admGrowthExt.mktPreviewDesc')}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  try {
                    localStorage.removeItem('pine_marketing_toast_snooze_until');
                    window.dispatchEvent(new CustomEvent('pine_clear_marketing_snooze'));
                    onShowToast(t('admGrowthExt.mktToastSnoozeResetTitle'), t('admGrowthExt.mktToastSnoozeResetDesc'), 'success');
                  } catch {}
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-bold transition-all cursor-pointer active:scale-95"
                title={t('admGrowthExt.mktResetSnoozeTitle')}
              >
                <Zap className="w-3.5 h-3.5 text-amber-400" />
                <span>{t('admGrowthExt.mktResetSnoozeBtn')}</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7 gap-3 pt-2">
            <button
              type="button"
              onClick={() => handleTestTrigger('COPY_CODE')}
              className="p-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Gift className="w-4 h-4 text-emerald-400" />
                  <span>{t('admGrowthExt.mktPreviewCopyCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.copyCode ?? true) ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.copyCode ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewCopyDesc')}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('BUY_PRODUCT')}
              className="p-4 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <ShoppingBag className="w-4 h-4 text-indigo-400" />
                  <span>{t('admGrowthExt.mktPreviewStoreCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.buyStore ?? true) ? 'bg-indigo-500/20 text-indigo-400 border-indigo-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.buyStore ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewStoreDesc')}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('BUY_UTILITY')}
              className="p-4 rounded-xl bg-teal-500/10 hover:bg-teal-500/20 border border-teal-500/30 text-teal-700 dark:text-teal-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Wrench className="w-4 h-4 text-teal-400" />
                  <span>{t('admGrowthExt.mktPreviewUtilCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.buyUtility ?? true) ? 'bg-teal-500/20 text-teal-400 border-teal-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.buyUtility ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewUtilDesc')}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('RESTOCK_PRODUCT')}
              className="p-4 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <PackagePlus className="w-4 h-4 text-emerald-400" />
                  <span>{t('admGrowthExt.mktPreviewRestockCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.restockProduct ?? true) ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.restockProduct ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewRestockDesc')}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('CLAIM_GIVEAWAY')}
              className="p-4 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Flame className="w-4 h-4 text-rose-400" />
                  <span>{t('admGrowthExt.mktPreviewGwCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.claimGiveaway ?? true) ? 'bg-rose-500/20 text-rose-400 border-rose-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.claimGiveaway ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewGwDesc')}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('DEPOSIT_WALLET')}
              className="p-4 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Wallet className="w-4 h-4 text-amber-400" />
                  <span>{t('admGrowthExt.mktPreviewDepositCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.depositWallet ?? true) ? 'bg-amber-500/20 text-amber-400 border-amber-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.depositWallet ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewDepositDesc', { amount: formatCurrency(200000) })}</p>
            </button>

            <button
              type="button"
              onClick={() => handleTestTrigger('STATS_COPY')}
              className="p-4 rounded-xl bg-cyan-500/10 hover:bg-cyan-500/20 border border-cyan-500/30 text-cyan-700 dark:text-cyan-300 text-left transition-all cursor-pointer active:scale-95 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-1">
                <div className="flex items-center gap-1.5 font-bold text-xs sm:text-sm">
                  <Zap className="w-4 h-4 text-cyan-400" />
                  <span>{t('admGrowthExt.mktPreviewStatsCard')}</span>
                </div>
                <span className={`text-[10px] font-bold px-1.5 py-0.5 rounded border ${(config.typeToggles?.statsCopy ?? true) ? 'bg-cyan-500/20 text-cyan-400 border-cyan-500/30' : 'bg-rose-500/20 text-rose-400 border-rose-500/30'}`}>
                  {(config.typeToggles?.statsCopy ?? true) ? t('admGrowthExt.mktShortOn') : t('admGrowthExt.mktShortOff')}
                </span>
              </div>
              <p className="text-[11px] text-muted-foreground">{t('admGrowthExt.mktPreviewStatsDesc')}</p>
            </button>
          </div>
        </div>
      )}

      {/* ==================================================================== */}
      {/* SECTION 7: AUDIT API PORTAL & TEMPORARY KEYS (2FA PROTECTED)          */}
      {/* ==================================================================== */}
      {activeSubTab === 'audit-token' && (
        <TemporaryAuditTokenManager onShowToast={onShowToast} />
      )}

      {/* ==================================================================== */}
      {/* SECTION 8: VIRTUAL ANALYTICS & 3-COLUMN RECONCILIATION (TWO-LAYER SSOT) */}
      {/* ==================================================================== */}
      {activeSubTab === 'virtual-stats' && (
        <VirtualLayerAnalytics />
      )}

      {/* ==================================================================== */}
      {/* BOTTOM STEPPER NAVIGATION BAR (BACK / NEXT)                           */}
      {/* ==================================================================== */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3 p-4 rounded-2xl bg-card border border-border/80 shadow-sm mt-6">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          {prevTab ? (
            <button
              type="button"
              onClick={() => {
                setActiveSubTab(prevTab.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center justify-center gap-2 px-3.5 py-2.5 rounded-xl text-xs font-bold bg-muted hover:bg-muted/80 text-foreground border border-border transition-all cursor-pointer w-full sm:w-auto active:scale-95 shadow-sm"
            >
              <ChevronLeft className="w-4 h-4 text-primary" />
              <span>{t('admGrowthExt.mktStepperPrevBtn', { index: prevTab.index, total: MARKETING_SUB_TABS.length, title: prevTab.shortTitle })}</span>
            </button>
          ) : (
            <span className="text-xs text-muted-foreground font-mono px-3 py-2 bg-muted/40 rounded-xl border border-border/50">
              {t('admGrowthExt.mktStepperFirst', { total: MARKETING_SUB_TABS.length })}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 text-xs text-muted-foreground font-mono">
          <span className="px-2.5 py-1 rounded-lg bg-muted border border-border/60 text-foreground font-bold">
            {t('admGrowthExt.mktStepperCounter', { current: currentTabIndex + 1, total: MARKETING_SUB_TABS.length })}
          </span>
          {currentTabIndex === MARKETING_SUB_TABS.length - 1 ? (
            <span className="text-emerald-400 font-extrabold flex items-center gap-1.5 px-2 py-0.5 rounded-md bg-emerald-500/15 border border-emerald-500/30">
              <CheckCircle2 className="w-3.5 h-3.5" />
              {t('admGrowthExt.mktStepperLastDone', { total: MARKETING_SUB_TABS.length })}
            </span>
          ) : (
            <span>{t('admGrowthExt.mktStepperRemaining', { remaining: MARKETING_SUB_TABS.length - 1 - currentTabIndex })}</span>
          )}
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto justify-end">
          {nextTab ? (
            <button
              type="button"
              onClick={() => {
                setActiveSubTab(nextTab.id);
                window.scrollTo({ top: 0, behavior: 'smooth' });
              }}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl text-xs font-bold bg-primary hover:bg-primary-hover text-white shadow-md shadow-primary/25 transition-all cursor-pointer w-full sm:w-auto active:scale-95"
            >
              <span>{t('admGrowthExt.mktStepperNextBtn', { index: nextTab.index, total: MARKETING_SUB_TABS.length, title: nextTab.shortTitle })}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          ) : (
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={() => {
                  setActiveSubTab('general');
                  window.scrollTo({ top: 0, behavior: 'smooth' });
                }}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold bg-muted hover:bg-muted/80 text-foreground border border-border cursor-pointer transition-colors"
                title={t('admGrowthExt.mktStepperBackFirstTitle')}
              >
                <RotateCcw className="w-3.5 h-3.5 text-primary" />
                <span>{t('admGrowthExt.mktStepperBackFirstBtn')}</span>
              </button>
              <button
                type="button"
                onClick={handleSaveConfig}
                disabled={isSaving}
                className="flex items-center justify-center gap-1.5 px-4 py-2 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30 cursor-pointer transition-all active:scale-95"
              >
                <CheckCircle2 className="w-4 h-4" />
                <span>{isSaving ? t('admGrowthExt.mktSavingBtn') : t('admGrowthExt.mktSaveAllBtn')}</span>
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
