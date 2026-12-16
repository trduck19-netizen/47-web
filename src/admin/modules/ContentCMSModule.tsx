import React, { useState, useEffect } from 'react';
import { useModalEscape } from '../../hooks/useModalEscape';
import {
  Globe,
  Save,
  Bell,
  Megaphone,
  Sparkles,
  LayoutTemplate,
  ShoppingBag,
  PhoneCall,
  Send,
  MessageSquare,
  CheckCircle2,
  RefreshCw,
  Image as ImageIcon,
  Layers,
  Sliders,
  Gamepad2,
  ShieldCheck,
  Gift,
  Wrench,
  FileText,
  Lock,
  Mail,
  X,
  Flame,
  Server,
  Zap,
  BellRing,
  CreditCard,
  Coins,
  Palette,
  Phone,
  ArrowRight,
  Plus,
  Edit2,
  Trash2,
  Tag,
} from 'lucide-react';
import { adminDataService } from '../services/adminDataService';
import { ImageUploadInput } from '../components/ui/ImageUploadInput';
import { FloatingNotificationModule } from './FloatingNotificationModule';
import { useLanguage } from '../../context/LanguageContext';
import { setActiveBrandIdentity } from '../../utils/brandRuntime';
import type { ProductCategoriesConfig, ProductCategoryItem, IndustryPreset } from '../../types/game';
import { getDefaultCategoriesConfig, INDUSTRY_PRESETS, INDUSTRY_PRESETS_LIST } from '../../data/industryPresets';

interface ContentCMSModuleProps {
  onShowToast: (title: string, desc?: string, type?: 'success' | 'error' | 'info') => void;
  onNavigate?: (tab: string) => void;
}

type SectionTab =
  | 'all'
  | 'pagination'
  | 'hero'
  | 'giveaways'
  | 'store'
  | 'utilities'
  | 'announcement'
  | 'footer'
  | 'legal'
  | 'branding'
  | 'categories'
  | 'floating';

const isLegacyOrEmpty = (t?: string | null) => {
  if (!t) return true;
  const s = t.trim().toUpperCase();
  return !s || s === 'WEB CODE GAME' || s === 'WEB CODE' || s === 'WEB CODE GAME 2026';
};

export const ContentCMSModule: React.FC<ContentCMSModuleProps> = ({ onShowToast, onNavigate }) => {
  const { t } = useLanguage();
  const [isLoading, setIsLoading] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [activeTab, setActiveTab] = useState<SectionTab>('all');

  // ==========================================
  // 0.1 PAGINATION & CATALOG DISPLAY STATE
  // ==========================================
  const [paginationMode, setPaginationMode] = useState<'classic' | 'infinite'>('classic');
  const [gamesPerPage, setGamesPerPage] = useState<number>(24);

  // ==========================================
  // 0. WEBSITE BRANDING & ASSETS STATE
  // ==========================================
  const [siteTitle, setSiteTitle] = useState('Pine Universal Mall');
  const [portalSubtitle, setPortalSubtitle] = useState(() => t('admOpsBExt.cms_defPortalSubtitle'));
  const [supportHotline, setSupportHotline] = useState('0987.654.321');
  const [currencyMode, setCurrencyMode] = useState<'VND' | 'CORE'>('VND');
  const [themeAccent, setThemeAccent] = useState<'orange' | 'blue' | 'red' | 'green' | 'purple'>('orange');
  const [sepaySummary, setSepaySummary] = useState<{ bankName: string; accountNumber: string; bankAccount: string } | null>(null);
  const [logoUrl, setLogoUrl] = useState('');
  const [avatarUrl, setAvatarUrl] = useState('');
  const [backgroundUrl, setBackgroundUrl] = useState('');
  const [backgroundStyle, setBackgroundStyle] = useState<'ambient' | 'cover' | 'pattern' | 'header_only'>('ambient');
  const [backgroundOpacity, setBackgroundOpacity] = useState<number>(0.35);

  // ==========================================
  // 1. ANNOUNCEMENT BAR STATE
  // ==========================================
  const [announcementActive, setAnnouncementActive] = useState(true);
  const [announcementText, setAnnouncementText] = useState(() => t('admOpsBExt.cms_defAnnText'));
  const [announcementSubtext, setAnnouncementSubtext] = useState(() => t('admOpsBExt.cms_defAnnSubtext'));

  // ==========================================
  // 2. HERO BANNER (TRANG CHỦ & KHO CODE)
  // ==========================================
  const [heroTitle, setHeroTitle] = useState(() => t('admOpsBExt.cms_defHeroTitle'));
  const [heroTitleHighlight, setHeroTitleHighlight] = useState(() => t('admOpsBExt.cms_defHeroHighlight'));
  const [heroBadge, setHeroBadge] = useState(() => t('admOpsBExt.cms_defHeroBadge'));
  const [heroSubtitle, setHeroSubtitle] = useState(() => t('admOpsBExt.cms_defHeroSubtitle'));

  // ==========================================
  // 3. GIVEAWAYS / SỰ KIỆN GIẬT CODE
  // ==========================================
  const [giveawayTitle, setGiveawayTitle] = useState(() => t('admOpsBExt.cms_defGiveawayTitle'));
  const [giveawayBadge, setGiveawayBadge] = useState(() => t('admOpsBExt.cms_defGiveawayBadge'));
  const [giveawaySubtitle, setGiveawaySubtitle] = useState(() => t('admOpsBExt.cms_defGiveawaySubtitle'));

  // ==========================================
  // 4. STORE SECTION (CỬA HÀNG VIP)
  // ==========================================
  const [storeTitle, setStoreTitle] = useState(() => t('admOpsBExt.cms_defStoreTitle'));
  const [storeBadge, setStoreBadge] = useState(() => t('admOpsBExt.cms_defStoreBadge'));
  const [storeSubtitle, setStoreSubtitle] = useState(() => t('admOpsBExt.cms_defStoreSubtitle'));
  const [storeWarrantyTitle, setStoreWarrantyTitle] = useState(() => t('admOpsBExt.cms_defStoreWarrantyTitle'));
  const [storeWarrantyDesc, setStoreWarrantyDesc] = useState(() => t('admOpsBExt.cms_defStoreWarrantyDesc'));

  // ==========================================
  // 5. UTILITIES SECTION (TIỆN ÍCH & DỊCH VỤ SỐ)
  // ==========================================
  const [utilitiesTitle, setUtilitiesTitle] = useState(() => t('admOpsBExt.cms_defUtilTitle'));
  const [utilitiesBadge, setUtilitiesBadge] = useState(() => t('admOpsBExt.cms_defUtilBadge'));
  const [utilitiesSubtitle, setUtilitiesSubtitle] = useState(() => t('admOpsBExt.cms_defUtilSubtitle'));
  const [utilitiesWarrantyTitle, setUtilitiesWarrantyTitle] = useState(() => t('admOpsBExt.cms_defUtilWarrantyTitle'));
  const [utilitiesWarrantyDesc, setUtilitiesWarrantyDesc] = useState(() => t('admOpsBExt.cms_defUtilWarrantyDesc'));

  // ==========================================
  // 6. FOOTER & BRANDING STATE
  // ==========================================
  const [footerBrandTitle, setFooterBrandTitle] = useState('Pine Universal Mall');
  const [footerLogoUrl, setFooterLogoUrl] = useState('');
  const [footerText, setFooterText] = useState(() => t('admOpsBExt.cms_defFooterText'));
  const [footerBadge1Text, setFooterBadge1Text] = useState('Cloudflare Pages & D1');
  const [footerBadge1Visible, setFooterBadge1Visible] = useState(true);
  const [footerBadge2Text, setFooterBadge2Text] = useState('24/7 Realtime Sync');
  const [footerBadge2Visible, setFooterBadge2Visible] = useState(true);
  const [telegramUrl, setTelegramUrl] = useState('');
  const [zaloUrl, setZaloUrl] = useState('https://zalo.me/0386767888');
  const [hotline, setHotline] = useState('0386.767.888');
  const [supportEmail, setSupportEmail] = useState('');

  // ==========================================
  // 7. LEGAL & POLICIES (ĐIỀU KHOẢN & BẢO MẬT)
  // ==========================================
  const [termsTitle, setTermsTitle] = useState(() => t('admOpsBExt.cms_defTermsTitle'));
  const [termsContent, setTermsContent] = useState(() => t('admOpsBExt.cms_defTermsContent'));
  const [termsVersion, setTermsVersion] = useState('v2.0');
  const [termsEffectiveDate, setTermsEffectiveDate] = useState('2026-12-05');
  const [termsLastUpdatedVi, setTermsLastUpdatedVi] = useState('Tháng 12, 2026');
  const [termsLastUpdatedEn, setTermsLastUpdatedEn] = useState('December 2026');
  const [termsEntityNameVi, setTermsEntityNameVi] = useState('');
  const [termsEntityNameEn, setTermsEntityNameEn] = useState('');
  const [termsEntityAddress, setTermsEntityAddress] = useState('');
  const [termsLegalEmail, setTermsLegalEmail] = useState('');
  const [termsCustomNoticeVi, setTermsCustomNoticeVi] = useState('');
  const [termsCustomNoticeEn, setTermsCustomNoticeEn] = useState('');
  const [termsCustomAddendumVi, setTermsCustomAddendumVi] = useState('');
  const [termsCustomAddendumEn, setTermsCustomAddendumEn] = useState('');
  const [privacyTitle, setPrivacyTitle] = useState(() => t('admOpsBExt.cms_defPrivacyTitle'));
  const [privacyContent, setPrivacyContent] = useState(() => t('admOpsBExt.cms_defPrivacyContent'));
  const [privacyVersion, setPrivacyVersion] = useState('v2.0');
  const [privacyEffectiveDate, setPrivacyEffectiveDate] = useState('2026-12-05');
  const [privacyCustomNoticeVi, setPrivacyCustomNoticeVi] = useState('');
  const [privacyCustomNoticeEn, setPrivacyCustomNoticeEn] = useState('');
  const [privacyCustomAddendumVi, setPrivacyCustomAddendumVi] = useState('');
  const [privacyCustomAddendumEn, setPrivacyCustomAddendumEn] = useState('');

  const [sellerRulesTitle, setSellerRulesTitle] = useState(() => t('admOpsBExt.cms_defSellerRulesTitle'));
  const [sellerRulesVersion, setSellerRulesVersion] = useState('v2.0');
  const [sellerRulesEffectiveDate, setSellerRulesEffectiveDate] = useState('2026-12-05');
  const [sellerRulesNoticeVi, setSellerRulesNoticeVi] = useState('');
  const [sellerRulesNoticeEn, setSellerRulesNoticeEn] = useState('');
  const [sellerRulesAddendumVi, setSellerRulesAddendumVi] = useState('');
  const [sellerRulesAddendumEn, setSellerRulesAddendumEn] = useState('');

  const [supportVideoUrl, setSupportVideoUrl] = useState('');
  const [supportNoticeVi, setSupportNoticeVi] = useState('');
  const [supportNoticeEn, setSupportNoticeEn] = useState('');

  // ==========================================
  // 10. PRODUCT CATEGORIES & INDUSTRY PRESETS STATE
  // ==========================================
  const [categoriesConfig, setCategoriesConfig] = useState<ProductCategoriesConfig>(() =>
    getDefaultCategoriesConfig('gaming')
  );
  const [selectedPresetId, setSelectedPresetId] = useState<string>('gaming');
  const [headerCatTitle, setHeaderCatTitle] = useState(() => t('admOpsBExt.cms_defHeaderCatTitle'));
  const [footerCatTitle, setFooterCatTitle] = useState(() => t('admOpsBExt.cms_defFooterCatTitle'));
  const [searchKeywordsText, setSearchKeywordsText] = useState(() => t('admOpsBExt.cms_defSearchKeywords'));
  const [editingCategory, setEditingCategory] = useState<ProductCategoryItem | null>(null);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  useModalEscape(isCategoryModalOpen, () => setIsCategoryModalOpen(false));
  const [catFormLabel, setCatFormLabel] = useState('');
  const [catFormIcon, setCatFormIcon] = useState('📦');
  const [catFormId, setCatFormId] = useState('');
  const [catFormDesc, setCatFormDesc] = useState('');
  const [catFormKeywords, setCatFormKeywords] = useState('');

  useEffect(() => {
    loadCMSData();

    // Fetch fresh content directly from Cloudflare D1 to guarantee latest state without resets
    adminDataService.fetchFreshContentFromCloudflare().then((fresh) => {
      if (fresh && fresh.length > 0) {
        loadCMSData();
      }
    });

    const handleUpdate = () => {
      loadCMSData();
    };

    window.addEventListener('pine_admin_data_updated', handleUpdate);
    window.addEventListener('storage', handleUpdate);
    return () => {
      window.removeEventListener('pine_admin_data_updated', handleUpdate);
      window.removeEventListener('storage', handleUpdate);
    };
  }, []);

  const loadCMSData = () => {
    setIsLoading(true);
    const items = adminDataService.getContentItems();

    // 0. Branding & Assets
    const branding = items.find((i) => i.key === 'website_branding');
    const footerItem = items.find((i) => i.key === 'footer_support');
    const footerTitle = footerItem?.extraData?.brandTitle?.trim();
    const footerLogo = footerItem?.extraData?.brandLogo?.trim();

    if (branding) {
      const resolvedTitle = !isLegacyOrEmpty(branding.title)
        ? branding.title.trim()
        : !isLegacyOrEmpty(footerTitle)
        ? footerTitle!
        : 'Pine Universal Mall';
      setSiteTitle(resolvedTitle);

      if (branding.extraData) {
        const effectiveLogo = branding.extraData.logoUrl || (footerLogo && footerLogo !== '/logo.png' ? footerLogo : '');
        setLogoUrl(effectiveLogo);
        setAvatarUrl(branding.extraData.avatarUrl || '');
        setBackgroundUrl(branding.extraData.backgroundUrl || '');
        setBackgroundStyle(branding.extraData.backgroundStyle || 'ambient');
        setBackgroundOpacity(branding.extraData.backgroundOpacity ?? 0.35);
        if (branding.extraData.portalSubtitle !== undefined) {
          setPortalSubtitle(branding.extraData.portalSubtitle);
        }
        if (branding.extraData.hotline !== undefined) {
          setSupportHotline(branding.extraData.hotline);
        } else if (footerItem?.extraData?.supportHotline) {
          setSupportHotline(footerItem.extraData.supportHotline);
        }
        if (branding.extraData.currencyMode !== undefined) {
          setCurrencyMode(branding.extraData.currencyMode);
        }
        if (branding.extraData.themeAccent !== undefined) {
          setThemeAccent(branding.extraData.themeAccent);
        }
      }
    } else if (footerTitle) {
      setSiteTitle(footerTitle);
      if (footerLogo && footerLogo !== '/logo.png') {
        setLogoUrl(footerLogo);
      }
      if (footerItem?.extraData?.supportHotline) {
        setSupportHotline(footerItem.extraData.supportHotline);
      }
    }

    // Load SePay Config Summary
    try {
      const sepayCfg = adminDataService.getSePayConfig();
      if (sepayCfg) {
        setSepaySummary({
          bankName: sepayCfg.bankName || 'MBBank',
          accountNumber: sepayCfg.accountNumber || '',
          bankAccount: sepayCfg.bankAccount || '',
        });
      }
    } catch {}

    // 0.1 Pagination & Display
    const pag = items.find((i) => i.key === 'catalog_pagination' || i.key === 'pagination_config');
    if (pag && pag.extraData) {
      setPaginationMode(pag.extraData.mode === 'infinite' ? 'infinite' : 'classic');
      setGamesPerPage(Number(pag.extraData.pageSize) || 24);
    } else {
      setPaginationMode('classic');
      setGamesPerPage(24);
    }

    // 1. Announcement
    const ann = items.find((i) => i.key === 'announcement_banner');
    if (ann) {
      setAnnouncementActive(ann.isActive !== false);
      if (ann.title !== undefined) setAnnouncementText(ann.title);
      if (ann.content !== undefined) setAnnouncementSubtext(ann.content);
    }

    // 2. Hero Banner
    const hero = items.find((i) => i.key === 'hero_banner');
    if (hero) {
      if (hero.title !== undefined) setHeroTitle(hero.title);
      if (hero.content !== undefined) setHeroSubtitle(hero.content);
      if (hero.extraData) {
        if (hero.extraData.titleHighlight !== undefined) setHeroTitleHighlight(hero.extraData.titleHighlight);
        if (hero.extraData.badge !== undefined) setHeroBadge(hero.extraData.badge);
      }
    }

    // 3. Giveaways
    const gw = items.find((i) => i.key === 'giveaway_section');
    if (gw) {
      if (gw.title !== undefined) setGiveawayTitle(gw.title);
      if (gw.content !== undefined) setGiveawaySubtitle(gw.content);
      if (gw.extraData && gw.extraData.badge !== undefined) setGiveawayBadge(gw.extraData.badge);
    }

    // 4. Store
    const store = items.find((i) => i.key === 'store_section');
    if (store) {
      if (store.title !== undefined) setStoreTitle(store.title);
      if (store.content !== undefined) setStoreSubtitle(store.content);
      if (store.extraData) {
        if (store.extraData.badge !== undefined) setStoreBadge(store.extraData.badge);
        if (store.extraData.warrantyTitle !== undefined) setStoreWarrantyTitle(store.extraData.warrantyTitle);
        if (store.extraData.warrantyDesc !== undefined) setStoreWarrantyDesc(store.extraData.warrantyDesc);
      }
    }

    // 5. Utilities
    const util = items.find((i) => i.key === 'utilities_section');
    if (util) {
      if (util.title !== undefined) setUtilitiesTitle(util.title);
      if (util.content !== undefined) setUtilitiesSubtitle(util.content);
      if (util.extraData) {
        if (util.extraData.badge !== undefined) setUtilitiesBadge(util.extraData.badge);
        if (util.extraData.warrantyTitle !== undefined) setUtilitiesWarrantyTitle(util.extraData.warrantyTitle);
        if (util.extraData.warrantyDesc !== undefined) setUtilitiesWarrantyDesc(util.extraData.warrantyDesc);
      }
    }

    // 6. Footer & Branding
    const footer = items.find((i) => i.key === 'footer_support');
    if (footer) {
      if (footer.content !== undefined && footer.content.trim()) {
        setFooterText(footer.content);
      } else {
        setFooterText(t('admOpsBExt.cms_defFooterText'));
      }
      if (footer.extraData) {
        if (footer.extraData.brandTitle !== undefined) {
          setFooterBrandTitle(!isLegacyOrEmpty(footer.extraData.brandTitle) ? footer.extraData.brandTitle : 'Pine Universal Mall');
        }
        if (footer.extraData.brandLogo !== undefined) setFooterLogoUrl(footer.extraData.brandLogo);
        if (footer.extraData.badge1Text !== undefined) setFooterBadge1Text(footer.extraData.badge1Text);
        if (footer.extraData.badge1Visible !== undefined) setFooterBadge1Visible(Boolean(footer.extraData.badge1Visible));
        if (footer.extraData.badge2Text !== undefined) setFooterBadge2Text(footer.extraData.badge2Text);
        if (footer.extraData.badge2Visible !== undefined) setFooterBadge2Visible(Boolean(footer.extraData.badge2Visible));
        const rawTg = String(footer.extraData.telegram || '').trim();
        setTelegramUrl(/webcodegame_vn/i.test(rawTg) ? '' : rawTg);
        setZaloUrl(footer.extraData.zalo || 'https://zalo.me/0386767888');
        setHotline(footer.extraData.hotline || '0386.767.888');
        const rawMail = String(footer.extraData.email || '').trim();
        setSupportEmail(/webcodegame|codegame\.(shop|store)/i.test(rawMail) ? '' : rawMail);
      }
    } else {
      setFooterText(t('admOpsBExt.cms_defFooterText'));
    }

    // 7. Terms & Privacy
    const terms = items.find((i) => i.key === 'terms_of_service');
    if (terms) {
      if (terms.title !== undefined) setTermsTitle(terms.title);
      if (terms.content !== undefined) setTermsContent(terms.content);
      if (terms.extraData) {
        if (terms.extraData.version !== undefined) setTermsVersion(String(terms.extraData.version || 'v2.0'));
        if (terms.extraData.effectiveDate !== undefined) setTermsEffectiveDate(String(terms.extraData.effectiveDate || '2026-12-05'));
        if (terms.extraData.lastUpdatedLabelVi !== undefined) setTermsLastUpdatedVi(String(terms.extraData.lastUpdatedLabelVi || 'Tháng 12, 2026'));
        if (terms.extraData.lastUpdatedLabelEn !== undefined) setTermsLastUpdatedEn(String(terms.extraData.lastUpdatedLabelEn || 'December 2026'));
        if (terms.extraData.legalEntityNameVi !== undefined) setTermsEntityNameVi(String(terms.extraData.legalEntityNameVi || ''));
        if (terms.extraData.legalEntityNameEn !== undefined) setTermsEntityNameEn(String(terms.extraData.legalEntityNameEn || ''));
        if (terms.extraData.legalEntityAddress !== undefined) setTermsEntityAddress(String(terms.extraData.legalEntityAddress || ''));
        if (terms.extraData.legalEmail !== undefined) setTermsLegalEmail(String(terms.extraData.legalEmail || ''));
        if (terms.extraData.customNoticeVi !== undefined) setTermsCustomNoticeVi(String(terms.extraData.customNoticeVi || ''));
        if (terms.extraData.customNoticeEn !== undefined) setTermsCustomNoticeEn(String(terms.extraData.customNoticeEn || ''));
        if (terms.extraData.customAddendumVi !== undefined) setTermsCustomAddendumVi(String(terms.extraData.customAddendumVi || ''));
        if (terms.extraData.customAddendumEn !== undefined) setTermsCustomAddendumEn(String(terms.extraData.customAddendumEn || ''));
      }
    }

    const privacy = items.find((i) => i.key === 'privacy_policy');
    if (privacy) {
      if (privacy.title !== undefined) setPrivacyTitle(privacy.title);
      if (privacy.content !== undefined) setPrivacyContent(privacy.content);
      if (privacy.extraData) {
        if (privacy.extraData.version !== undefined) setPrivacyVersion(String(privacy.extraData.version || 'v2.0'));
        if (privacy.extraData.effectiveDate !== undefined) setPrivacyEffectiveDate(String(privacy.extraData.effectiveDate || '2026-12-05'));
        if (privacy.extraData.customNoticeVi !== undefined) setPrivacyCustomNoticeVi(String(privacy.extraData.customNoticeVi || ''));
        if (privacy.extraData.customNoticeEn !== undefined) setPrivacyCustomNoticeEn(String(privacy.extraData.customNoticeEn || ''));
        if (privacy.extraData.customAddendumVi !== undefined) setPrivacyCustomAddendumVi(String(privacy.extraData.customAddendumVi || ''));
        if (privacy.extraData.customAddendumEn !== undefined) setPrivacyCustomAddendumEn(String(privacy.extraData.customAddendumEn || ''));
      }
    }

    const sellerRules = items.find((i) => i.key === 'seller_rules');
    if (sellerRules) {
      if (sellerRules.title !== undefined) setSellerRulesTitle(sellerRules.title);
      if (sellerRules.extraData) {
        if (sellerRules.extraData.version !== undefined) setSellerRulesVersion(String(sellerRules.extraData.version || 'v2.0'));
        if (sellerRules.extraData.effectiveDate !== undefined) setSellerRulesEffectiveDate(String(sellerRules.extraData.effectiveDate || '2026-12-05'));
        if (sellerRules.extraData.customNoticeVi !== undefined) setSellerRulesNoticeVi(String(sellerRules.extraData.customNoticeVi || ''));
        if (sellerRules.extraData.customNoticeEn !== undefined) setSellerRulesNoticeEn(String(sellerRules.extraData.customNoticeEn || ''));
        if (sellerRules.extraData.customAddendumVi !== undefined) setSellerRulesAddendumVi(String(sellerRules.extraData.customAddendumVi || ''));
        if (sellerRules.extraData.customAddendumEn !== undefined) setSellerRulesAddendumEn(String(sellerRules.extraData.customAddendumEn || ''));
      }
    }

    const supportCenter = items.find((i) => i.key === 'support_center');
    if (supportCenter?.extraData) {
      if (supportCenter.extraData.videoGuideUrl !== undefined) setSupportVideoUrl(String(supportCenter.extraData.videoGuideUrl || ''));
      if (supportCenter.extraData.customNoticeVi !== undefined) setSupportNoticeVi(String(supportCenter.extraData.customNoticeVi || ''));
      if (supportCenter.extraData.customNoticeEn !== undefined) setSupportNoticeEn(String(supportCenter.extraData.customNoticeEn || ''));
    }

    // 10. Product Categories & Industry Presets
    const catCfg = adminDataService.getProductCategoriesConfig();
    setCategoriesConfig(catCfg);
    setSelectedPresetId(catCfg.activePresetId || 'gaming');
    setHeaderCatTitle(catCfg.headerCategoryTitle || t('admOpsBExt.cms_defHeaderCatTitle'));
    setFooterCatTitle(catCfg.footerCategoryTitle || t('admOpsBExt.cms_defFooterCatTitle'));
    setSearchKeywordsText((catCfg.searchSuggestions || []).join(', '));

    setIsLoading(false);
  };

  const handleSelectPreset = (preset: IndustryPreset) => {
    setSelectedPresetId(preset.id);
    const newConfig: ProductCategoriesConfig = {
      activePresetId: preset.id,
      categories: [...preset.categories],
      searchSuggestions: [...preset.searchSuggestions],
      footerCategoryTitle: preset.footerCategoryTitle,
      headerCategoryTitle: preset.headerCategoryTitle,
    };
    setCategoriesConfig(newConfig);
    setHeaderCatTitle(preset.headerCategoryTitle);
    setFooterCatTitle(preset.footerCategoryTitle);
    setSearchKeywordsText(preset.searchSuggestions.join(', '));

    // Tùy chọn đồng bộ gợi ý sang Branding để chuyển đổi nhanh trọn gói
    if (preset.defaultSlogan) setPortalSubtitle(preset.defaultSlogan);
    if (preset.defaultHotline) setSupportHotline(preset.defaultHotline);
    if (preset.defaultCurrency) setCurrencyMode(preset.defaultCurrency);
    if (preset.defaultAccent) setThemeAccent(preset.defaultAccent);

    onShowToast(
      t('admOpsBExt.cms_toastPresetTitle', { name: preset.name }),
      t('admOpsBExt.cms_toastPresetDesc', { count: preset.categories.length }),
      'info'
    );
  };

  const handleOpenAddCategory = () => {
    setEditingCategory(null);
    setCatFormLabel('');
    setCatFormIcon('📦');
    setCatFormId(`cat_${Date.now()}`);
    setCatFormDesc('');
    setCatFormKeywords('');
    setIsCategoryModalOpen(true);
  };

  const handleOpenEditCategory = (cat: ProductCategoryItem) => {
    setEditingCategory(cat);
    setCatFormLabel(cat.label);
    setCatFormIcon(cat.icon);
    setCatFormId(cat.id);
    setCatFormDesc(cat.description || '');
    setCatFormKeywords((cat.matchKeywords || []).join(', '));
    setIsCategoryModalOpen(true);
  };

  const handleSaveCategoryModal = (e: React.FormEvent) => {
    e.preventDefault();
    if (!catFormLabel.trim()) {
      onShowToast(t('admOpsBExt.cms_toastInputErrTitle'), t('admOpsBExt.cms_toastCatNameReq'), 'error');
      return;
    }
    const cleanId = catFormId.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '-') || `cat_${Date.now()}`;
    const keywords = catFormKeywords
      .split(',')
      .map((k) => k.trim())
      .filter(Boolean);

    const newItem: ProductCategoryItem = {
      id: cleanId,
      label: catFormLabel.trim(),
      icon: catFormIcon.trim() || '📦',
      description: catFormDesc.trim(),
      matchKeywords: keywords.length > 0 ? keywords : [catFormLabel.trim().toLowerCase()],
      isSystem: editingCategory ? editingCategory.isSystem : false,
    };

    let updatedList = [...categoriesConfig.categories];
    if (editingCategory) {
      updatedList = updatedList.map((c) => (c.id === editingCategory.id ? newItem : c));
    } else {
      updatedList.push(newItem);
    }

    const updatedConfig = { ...categoriesConfig, categories: updatedList };
    setCategoriesConfig(updatedConfig);
    setIsCategoryModalOpen(false);
    onShowToast(t('admOpsBExt.cms_toastUpdatedTitle'), t('admOpsBExt.cms_toastCatStagedDesc', { label: newItem.label }), 'success');
  };

  const handleDeleteCategory = (catId: string) => {
    if (catId === 'all') {
      onShowToast(t('admOpsBExt.cms_toastWarnTitle'), t('admOpsBExt.cms_toastCannotDeleteAllCat'), 'error');
      return;
    }
    const updatedList = categoriesConfig.categories.filter((c) => c.id !== catId);
    setCategoriesConfig({ ...categoriesConfig, categories: updatedList });
    onShowToast(t('admOpsBExt.cms_toastDeletedTitle'), t('admOpsBExt.cms_toastCatDeletedDesc'), 'info');
  };

  const handleSaveSingleSection = async (sectionKey: string) => {
    setIsSaving(true);
    try {
      switch (sectionKey) {
        case 'pagination':
          adminDataService.savePaginationConfig({
            mode: paginationMode,
            pageSize: gamesPerPage,
          });
          onShowToast(
            t('admOpsBExt.cms_toastPagSavedTitle'),
            t('admOpsBExt.cms_toastPagSavedDesc', {
              mode: paginationMode === 'infinite' ? t('admOpsBExt.cms_pagModeInfiniteLabel') : t('admOpsBExt.cms_pagModeClassicLabel'),
              size: gamesPerPage,
            }),
            'success'
          );
          break;

        case 'branding':
          const currentSiteTitle =
            siteTitle.trim() && siteTitle.trim().toUpperCase() !== 'WEB CODE GAME' && siteTitle.trim().toUpperCase() !== 'WEB CODE'
              ? siteTitle.trim()
              : 'Pine Universal Mall';
          const currentLogoUrl = logoUrl.trim();
          adminDataService.saveContentItem({
            key: 'website_branding',
            title: currentSiteTitle,
            content: t('admOpsBExt.cms_defBrandingMetaDesc'),
            isActive: true,
            type: 'BRANDING',
            extraData: {
              logoUrl: currentLogoUrl,
              avatarUrl: avatarUrl.trim(),
              backgroundUrl: backgroundUrl.trim(),
              backgroundStyle,
              backgroundOpacity,
              portalSubtitle: portalSubtitle.trim(),
              hotline: supportHotline.trim(),
              currencyMode,
              themeAccent,
            },
          });
          setActiveBrandIdentity({
            brandName: currentSiteTitle,
            logoUrl: currentLogoUrl || undefined,
            faviconUrl: avatarUrl.trim() || undefined,
            taglineVi: portalSubtitle.trim() || undefined,
            supportHotline: supportHotline.trim() || undefined,
            currencyMode,
            themeAccent,
          });
          // Tự động đồng bộ chân trang nếu chân trang chưa có hoặc đang khớp với tên cũ
          if (!footerBrandTitle || footerBrandTitle === 'WEB CODE GAME' || footerBrandTitle === siteTitle) {
            setFooterBrandTitle(currentSiteTitle);
            if (currentLogoUrl && (!footerLogoUrl || footerLogoUrl === '/logo.png')) {
              setFooterLogoUrl(currentLogoUrl);
            }
            adminDataService.saveContentItem({
              key: 'footer_support',
              title: t('admOpsBExt.cms_defFooterTitle'),
              content: footerText.trim(),
              isActive: true,
              type: 'FOOTER',
              extraData: {
                brandTitle: currentSiteTitle,
                brandLogo: footerLogoUrl.trim() || currentLogoUrl || '/logo.png',
                badge1Text: footerBadge1Text.trim() || 'Cloudflare Pages & D1',
                badge1Visible: footerBadge1Visible,
                badge2Text: footerBadge2Text.trim() || '24/7 Realtime Sync',
                badge2Visible: footerBadge2Visible,
                telegram: telegramUrl.trim(),
                zalo: zaloUrl.trim(),
                hotline: hotline.trim(),
                email: supportEmail.trim(),
              },
            });
          }
          break;

        case 'hero':
          adminDataService.saveContentItem({
            key: 'hero_banner',
            title: heroTitle.trim(),
            content: heroSubtitle.trim(),
            isActive: true,
            type: 'HERO',
            extraData: {
              badge: heroBadge.trim(),
              titleHighlight: heroTitleHighlight.trim(),
            },
          });
          break;

        case 'giveaways':
          adminDataService.saveContentItem({
            key: 'giveaway_section',
            title: giveawayTitle.trim(),
            content: giveawaySubtitle.trim(),
            isActive: true,
            type: 'GIVEAWAY',
            extraData: {
              badge: giveawayBadge.trim(),
            },
          });
          break;

        case 'store':
          adminDataService.saveContentItem({
            key: 'store_section',
            title: storeTitle.trim(),
            content: storeSubtitle.trim(),
            isActive: true,
            type: 'STORE',
            extraData: {
              badge: storeBadge.trim(),
              warrantyTitle: storeWarrantyTitle.trim(),
              warrantyDesc: storeWarrantyDesc.trim(),
            },
          });
          break;

        case 'utilities':
          adminDataService.saveContentItem({
            key: 'utilities_section',
            title: utilitiesTitle.trim(),
            content: utilitiesSubtitle.trim(),
            isActive: true,
            type: 'UTILITIES',
            extraData: {
              badge: utilitiesBadge.trim(),
              warrantyTitle: utilitiesWarrantyTitle.trim(),
              warrantyDesc: utilitiesWarrantyDesc.trim(),
            },
          });
          break;

        case 'announcement':
          adminDataService.saveContentItem({
            key: 'announcement_banner',
            title: announcementText.trim(),
            content: announcementSubtext.trim(),
            isActive: announcementActive,
            type: 'ANNOUNCEMENT',
          });
          break;

        case 'footer':
          const currentFooterTitle = footerBrandTitle.trim() || 'Pine Universal Mall';
          const currentFooterLogo = footerLogoUrl.trim();
          adminDataService.saveContentItem({
            key: 'footer_support',
            title: t('admOpsBExt.cms_defFooterTitle'),
            content: footerText.trim(),
            isActive: true,
            type: 'FOOTER',
            extraData: {
              brandTitle: currentFooterTitle,
              brandLogo: currentFooterLogo,
              badge1Text: footerBadge1Text.trim() || 'Cloudflare Pages & D1',
              badge1Visible: footerBadge1Visible,
              badge2Text: footerBadge2Text.trim() || '24/7 Realtime Sync',
              badge2Visible: footerBadge2Visible,
              telegram: telegramUrl.trim(),
              zalo: zaloUrl.trim(),
              hotline: hotline.trim(),
              email: supportEmail.trim(),
            },
          });
          // Nếu người dùng đổi tên ở Footer mà Branding trên Header chưa đổi, tự động đồng bộ lên Header
          if (!isLegacyOrEmpty(currentFooterTitle) && isLegacyOrEmpty(siteTitle)) {
            setSiteTitle(currentFooterTitle);
            adminDataService.saveContentItem({
              key: 'website_branding',
              title: currentFooterTitle,
              content: t('admOpsBExt.cms_defBrandingBgMetaDesc'),
              isActive: true,
              type: 'BRANDING',
              extraData: {
                logoUrl: logoUrl.trim() || currentFooterLogo,
                avatarUrl: avatarUrl.trim(),
                backgroundUrl: backgroundUrl.trim(),
                backgroundStyle,
                backgroundOpacity,
                portalSubtitle: portalSubtitle.trim(),
              },
            });
          }
          onShowToast(t('admOpsBExt.cms_toastFooterSavedTitle'), t('admOpsBExt.cms_toastFooterSavedDesc'), 'success');
          break;

        case 'legal':
          adminDataService.saveContentItem({
            key: 'terms_of_service',
            title: termsTitle.trim() || t('admOpsBExt.cms_defTermsTitle'),
            content: termsContent.trim(),
            isActive: true,
            type: 'TERMS',
            extraData: {
              version: termsVersion.trim() || 'v2.0',
              effectiveDate: termsEffectiveDate.trim() || '2026-12-05',
              lastUpdatedLabelVi: termsLastUpdatedVi.trim() || 'Tháng 12, 2026',
              lastUpdatedLabelEn: termsLastUpdatedEn.trim() || 'December 2026',
              legalEntityNameVi: termsEntityNameVi.trim(),
              legalEntityNameEn: termsEntityNameEn.trim(),
              legalEntityAddress: termsEntityAddress.trim(),
              legalEmail: termsLegalEmail.trim(),
              customNoticeVi: termsCustomNoticeVi.trim(),
              customNoticeEn: termsCustomNoticeEn.trim(),
              customAddendumVi: termsCustomAddendumVi.trim(),
              customAddendumEn: termsCustomAddendumEn.trim(),
            },
          });
          adminDataService.saveContentItem({
            key: 'privacy_policy',
            title: privacyTitle.trim() || t('admOpsBExt.cms_defPrivacyTitle'),
            content: privacyContent.trim(),
            isActive: true,
            type: 'PRIVACY',
            extraData: {
              version: privacyVersion.trim() || 'v2.0',
              effectiveDate: privacyEffectiveDate.trim() || '2026-12-05',
              customNoticeVi: privacyCustomNoticeVi.trim(),
              customNoticeEn: privacyCustomNoticeEn.trim(),
              customAddendumVi: privacyCustomAddendumVi.trim(),
              customAddendumEn: privacyCustomAddendumEn.trim(),
            },
          });
          adminDataService.saveContentItem({
            key: 'seller_rules',
            title: sellerRulesTitle.trim() || t('admOpsBExt.cms_defSellerRulesTitle'),
            content: '8-section bilingual seller rules active on /quy-dinh-nguoi-ban',
            isActive: true,
            type: 'RULES',
            extraData: {
              version: sellerRulesVersion.trim() || 'v2.0',
              effectiveDate: sellerRulesEffectiveDate.trim() || '2026-12-05',
              customNoticeVi: sellerRulesNoticeVi.trim(),
              customNoticeEn: sellerRulesNoticeEn.trim(),
              customAddendumVi: sellerRulesAddendumVi.trim(),
              customAddendumEn: sellerRulesAddendumEn.trim(),
            },
          });
          adminDataService.saveContentItem({
            key: 'support_center',
            title: t('admOpsBExt.cms_defSupportCenterTitle'),
            content: 'Bilingual support center active on /ho-tro',
            isActive: true,
            type: 'SUPPORT',
            extraData: {
              videoGuideUrl: supportVideoUrl.trim(),
              customNoticeVi: supportNoticeVi.trim(),
              customNoticeEn: supportNoticeEn.trim(),
            },
          });
          break;

        case 'categories': {
          const suggestions = searchKeywordsText
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean);
          const finalCfg: ProductCategoriesConfig = {
            ...categoriesConfig,
            activePresetId: selectedPresetId,
            headerCategoryTitle: headerCatTitle.trim() || t('admOpsBExt.cms_defHeaderCatTitle'),
            footerCategoryTitle: footerCatTitle.trim() || t('admOpsBExt.cms_defFooterCatTitle'),
            searchSuggestions: suggestions.length > 0 ? suggestions : categoriesConfig.searchSuggestions,
          };
          adminDataService.saveProductCategoriesConfig(finalCfg);
          setCategoriesConfig(finalCfg);
          onShowToast(
            t('admOpsBExt.cms_toastCatSavedTitle'),
            t('admOpsBExt.cms_toastCatSavedDesc', { count: finalCfg.categories.length, preset: finalCfg.activePresetId }),
            'success'
          );
          break;
        }
      }

      await adminDataService.syncToCloudflareKV('pine_admin_content_v4', adminDataService.getContentItems());
      onShowToast(t('admOpsBExt.cms_toastSaveSuccessTitle'), t('admOpsBExt.cms_toastSaveSuccessDesc'), 'success');
    } catch (err: any) {
      console.error('Error saving CMS section:', err);
      onShowToast(t('admOpsBExt.cms_toastSyncWarnTitle'), t('admOpsBExt.cms_toastSyncWarnDesc', { error: err?.message || '' }), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleSaveAllCMS = async (e: React.FormEvent) => {
    e.preventDefault();
    setIsSaving(true);

    try {
      // 0. Pagination & Display Config
      adminDataService.savePaginationConfig({
        mode: paginationMode,
        pageSize: gamesPerPage,
      });

      // 0.1 Website Branding & Media Assets
      const allSiteTitle =
        siteTitle.trim() && siteTitle.trim().toUpperCase() !== 'WEB CODE GAME' && siteTitle.trim().toUpperCase() !== 'WEB CODE'
          ? siteTitle.trim()
          : 'Pine Universal Mall';
      const allLogoUrl = logoUrl.trim();
      adminDataService.saveContentItem({
        key: 'website_branding',
        title: allSiteTitle,
        content: t('admOpsBExt.cms_defBrandingMetaDesc'),
        isActive: true,
        type: 'BRANDING',
        extraData: {
          logoUrl: allLogoUrl,
          avatarUrl: avatarUrl.trim(),
          backgroundUrl: backgroundUrl.trim(),
          backgroundStyle,
          backgroundOpacity,
          portalSubtitle: portalSubtitle.trim(),
          hotline: supportHotline.trim(),
          currencyMode,
          themeAccent,
        },
      });

      // 1. Announcement
      adminDataService.saveContentItem({
        key: 'announcement_banner',
        title: announcementText.trim(),
        content: announcementSubtext.trim(),
        isActive: announcementActive,
        type: 'ANNOUNCEMENT',
      });

      // 2. Hero
      adminDataService.saveContentItem({
        key: 'hero_banner',
        title: heroTitle.trim(),
        content: heroSubtitle.trim(),
        isActive: true,
        type: 'HERO',
        extraData: {
          badge: heroBadge.trim(),
          titleHighlight: heroTitleHighlight.trim(),
        },
      });

      // 3. Giveaways
      adminDataService.saveContentItem({
        key: 'giveaway_section',
        title: giveawayTitle.trim(),
        content: giveawaySubtitle.trim(),
        isActive: true,
        type: 'GIVEAWAY',
        extraData: {
          badge: giveawayBadge.trim(),
        },
      });

      // 4. Store
      adminDataService.saveContentItem({
        key: 'store_section',
        title: storeTitle.trim(),
        content: storeSubtitle.trim(),
        isActive: true,
        type: 'STORE',
        extraData: {
          badge: storeBadge.trim(),
          warrantyTitle: storeWarrantyTitle.trim(),
          warrantyDesc: storeWarrantyDesc.trim(),
        },
      });

      // 5. Utilities
      adminDataService.saveContentItem({
        key: 'utilities_section',
        title: utilitiesTitle.trim(),
        content: utilitiesSubtitle.trim(),
        isActive: true,
        type: 'UTILITIES',
        extraData: {
          badge: utilitiesBadge.trim(),
          warrantyTitle: utilitiesWarrantyTitle.trim(),
          warrantyDesc: utilitiesWarrantyDesc.trim(),
        },
      });

      // 6. Footer & Branding
      adminDataService.saveContentItem({
        key: 'footer_support',
        title: t('admOpsBExt.cms_defFooterTitle'),
        content: footerText.trim(),
        isActive: true,
        type: 'FOOTER',
        extraData: {
          brandTitle:
            !isLegacyOrEmpty(footerBrandTitle)
              ? footerBrandTitle.trim()
              : allSiteTitle,
          brandLogo: footerLogoUrl.trim() || allLogoUrl || '/logo.png',
          badge1Text: footerBadge1Text.trim() || 'Cloudflare Pages & D1',
          badge1Visible: footerBadge1Visible,
          badge2Text: footerBadge2Text.trim() || '24/7 Realtime Sync',
          badge2Visible: footerBadge2Visible,
          telegram: telegramUrl.trim(),
          zalo: zaloUrl.trim(),
          hotline: hotline.trim(),
          email: supportEmail.trim(),
        },
      });

      // 7. Terms & Privacy
      adminDataService.saveContentItem({
        key: 'terms_of_service',
        title: termsTitle.trim() || t('admOpsBExt.cms_defTermsTitle'),
        content: termsContent.trim(),
        isActive: true,
        type: 'TERMS',
        extraData: {
          version: termsVersion.trim() || 'v2.0',
          effectiveDate: termsEffectiveDate.trim() || '2026-12-05',
          lastUpdatedLabelVi: termsLastUpdatedVi.trim() || 'Tháng 12, 2026',
          lastUpdatedLabelEn: termsLastUpdatedEn.trim() || 'December 2026',
          legalEntityNameVi: termsEntityNameVi.trim(),
          legalEntityNameEn: termsEntityNameEn.trim(),
          legalEntityAddress: termsEntityAddress.trim(),
          legalEmail: termsLegalEmail.trim(),
          customNoticeVi: termsCustomNoticeVi.trim(),
          customNoticeEn: termsCustomNoticeEn.trim(),
          customAddendumVi: termsCustomAddendumVi.trim(),
          customAddendumEn: termsCustomAddendumEn.trim(),
        },
      });

      adminDataService.saveContentItem({
        key: 'privacy_policy',
        title: privacyTitle.trim() || t('admOpsBExt.cms_defPrivacyTitle'),
        content: privacyContent.trim(),
        isActive: true,
        type: 'PRIVACY',
        extraData: {
          version: privacyVersion.trim() || 'v2.0',
          effectiveDate: privacyEffectiveDate.trim() || '2026-12-05',
          customNoticeVi: privacyCustomNoticeVi.trim(),
          customNoticeEn: privacyCustomNoticeEn.trim(),
          customAddendumVi: privacyCustomAddendumVi.trim(),
          customAddendumEn: privacyCustomAddendumEn.trim(),
        },
      });

      adminDataService.saveContentItem({
        key: 'seller_rules',
        title: sellerRulesTitle.trim() || t('admOpsBExt.cms_defSellerRulesTitle'),
        content: '8-section bilingual seller rules active on /quy-dinh-nguoi-ban',
        isActive: true,
        type: 'RULES',
        extraData: {
          version: sellerRulesVersion.trim() || 'v2.0',
          effectiveDate: sellerRulesEffectiveDate.trim() || '2026-12-05',
          customNoticeVi: sellerRulesNoticeVi.trim(),
          customNoticeEn: sellerRulesNoticeEn.trim(),
          customAddendumVi: sellerRulesAddendumVi.trim(),
          customAddendumEn: sellerRulesAddendumEn.trim(),
        },
      });

      adminDataService.saveContentItem({
        key: 'support_center',
        title: t('admOpsBExt.cms_defSupportCenterTitle'),
        content: 'Bilingual support center active on /ho-tro',
        isActive: true,
        type: 'SUPPORT',
        extraData: {
          videoGuideUrl: supportVideoUrl.trim(),
          customNoticeVi: supportNoticeVi.trim(),
          customNoticeEn: supportNoticeEn.trim(),
        },
      });

      // 10. Product Categories Config
      const allSuggestions = searchKeywordsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const allFinalCfg: ProductCategoriesConfig = {
        ...categoriesConfig,
        activePresetId: selectedPresetId,
        headerCategoryTitle: headerCatTitle.trim() || t('admOpsBExt.cms_defHeaderCatTitle'),
        footerCategoryTitle: footerCatTitle.trim() || t('admOpsBExt.cms_defFooterCatTitle'),
        searchSuggestions: allSuggestions.length > 0 ? allSuggestions : categoriesConfig.searchSuggestions,
      };
      adminDataService.saveProductCategoriesConfig(allFinalCfg);
      setCategoriesConfig(allFinalCfg);

      await adminDataService.syncToCloudflareKV('pine_admin_content_v4', adminDataService.getContentItems());

      onShowToast(
        t('admOpsBExt.cms_toastSaveAllTitle'),
        t('admOpsBExt.cms_toastSaveAllDesc'),
        'success'
      );
    } catch (err: any) {
      console.error('Error saving all CMS:', err);
      onShowToast(t('admOpsBExt.cms_toastSyncWarnTitle'), t('admOpsBExt.cms_toastSyncWarnDesc', { error: err?.message || '' }), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const navTabs: { id: SectionTab; label: string; icon: React.ComponentType<{ className?: string }> }[] = [
    { id: 'all', label: t('admOpsBExt.cms_tabAll'), icon: Globe },
    { id: 'pagination', label: t('admOpsBExt.cms_tabPagination'), icon: Sliders },
    { id: 'hero', label: t('admOpsBExt.cms_tabHero'), icon: LayoutTemplate },
    { id: 'giveaways', label: t('admOpsBExt.cms_tabGiveaways'), icon: Gift },
    { id: 'store', label: t('admOpsBExt.cms_tabStore'), icon: ShoppingBag },
    { id: 'utilities', label: t('admOpsBExt.cms_tabUtilities'), icon: Wrench },
    { id: 'announcement', label: t('admOpsBExt.cms_tabAnnouncement'), icon: Bell },
    { id: 'footer', label: t('admOpsBExt.cms_tabFooter'), icon: PhoneCall },
    { id: 'legal', label: t('admOpsBExt.cms_tabLegal'), icon: FileText },
    { id: 'branding', label: t('admOpsBExt.cms_tabBranding'), icon: Sparkles },
    { id: 'categories', label: t('admOpsBExt.cms_tabCategories'), icon: Layers },
    { id: 'floating', label: t('admOpsBExt.cms_tabFloating'), icon: BellRing },
  ];

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* Header Banner */}
      <div className="rounded-2xl border border-slate-200 bg-white p-5 sm:p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 shrink-0">
            <Globe className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-base font-bold text-slate-900 dark:text-white">
              {t('admOpsBExt.cms_headerTitle')}
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t('admOpsBExt.cms_headerDesc')}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={loadCMSData}
            type="button"
            className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 cursor-pointer transition-all"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>{t('admOpsBExt.cms_btnRefresh')}</span>
          </button>
        </div>
      </div>

      {/* Quick Navigation Filter Bar */}
      <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
        {navTabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                isActive
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/20 scale-[1.02]'
                  : 'bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {activeTab === 'floating' ? (
        <FloatingNotificationModule onShowToast={onShowToast} />
      ) : (
        <form onSubmit={handleSaveAllCMS} className="space-y-6">
        {/* ========================================================================= */}
        {/* 0. CẤU HÌNH PHÂN TRANG & SỐ LƯỢNG GAME HIỂN THỊ (PAGINATION SETTINGS)      */}
        {/* ========================================================================= */}
        {(activeTab === 'all' || activeTab === 'pagination' || activeTab === 'hero') && (
          <div className="rounded-2xl border border-indigo-200/80 bg-white p-6 dark:border-indigo-950/60 dark:bg-slate-900 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Sliders className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec1Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('pagination')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer transition-colors"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSavePagination')}
              </button>
            </div>

            {/* Description note */}
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {t('admOpsBExt.cms_sec1Desc')}
            </p>

            {/* Mode Selection Cards */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2">
                {t('admOpsBExt.cms_sec1ChooseMode')}
              </label>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {/* Option 1: Classic Pagination (Default) */}
                <div
                  onClick={() => setPaginationMode('classic')}
                  className={`p-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                    paginationMode === 'classic'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 shadow-sm'
                      : 'border-slate-200 hover:border-slate-300 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <Layers className={`w-4 h-4 ${paginationMode === 'classic' ? 'text-indigo-600 dark:text-indigo-400' : 'text-slate-400'}`} />
                        <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                          {t('admOpsBExt.cms_classicTitle')}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
                        {t('admOpsBExt.cms_classicBadge')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {t('admOpsBExt.cms_classicDesc')}
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{t('admOpsBExt.cms_classicFooter')}</span>
                    <span className={`font-semibold ${paginationMode === 'classic' ? 'text-indigo-600 dark:text-indigo-400' : ''}`}>
                      {paginationMode === 'classic' ? t('admOpsBExt.cms_statusActiveCheck') : t('admOpsBExt.cms_clickToSelect')}
                    </span>
                  </div>
                </div>

                {/* Option 2: Infinite Scroll */}
                <div
                  onClick={() => setPaginationMode('infinite')}
                  className={`p-4 rounded-xl border-2 transition-all cursor-pointer flex flex-col justify-between ${
                    paginationMode === 'infinite'
                      ? 'border-indigo-600 bg-indigo-50/50 dark:bg-indigo-950/30 shadow-sm'
                      : 'border-slate-200 hover:border-slate-300 bg-white dark:border-slate-800 dark:bg-slate-900'
                  }`}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <div className="flex items-center gap-2">
                        <Sparkles className={`w-4 h-4 ${paginationMode === 'infinite' ? 'text-amber-500' : 'text-slate-400'}`} />
                        <span className="font-bold text-xs sm:text-sm text-slate-900 dark:text-white">
                          {t('admOpsBExt.cms_infiniteTitle')}
                        </span>
                      </div>
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono font-bold bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                        {t('admOpsBExt.cms_infiniteBadge')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {t('admOpsBExt.cms_infiniteDesc')}
                    </p>
                  </div>
                  <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500">
                    <span>{t('admOpsBExt.cms_infiniteFooter')}</span>
                    <span className={`font-semibold ${paginationMode === 'infinite' ? 'text-indigo-600 dark:text-indigo-400' : ''}`}>
                      {paginationMode === 'infinite' ? t('admOpsBExt.cms_statusActiveCheck') : t('admOpsBExt.cms_clickToSelect')}
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {/* Page Size Selection */}
            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-2">
                {t('admOpsBExt.cms_pageSizeLabel')}
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {[12, 18, 24, 36, 48].map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setGamesPerPage(size)}
                    className={`px-3.5 py-2 rounded-xl text-xs font-mono font-bold transition-all cursor-pointer ${
                      gamesPerPage === size
                        ? 'bg-indigo-600 text-white shadow-sm'
                        : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    <span>{t('admOpsBExt.cms_itemsPerPage', { size })}</span>
                    {size === 24 && <span className="ml-1 text-[10px] opacity-80">{t('admOpsBExt.cms_defaultTag')}</span>}
                  </button>
                ))}
              </div>
            </div>

            {/* Summary indicator */}
            <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700/80 flex items-center justify-between text-xs">
              <span className="text-slate-600 dark:text-slate-300">
                {t('admOpsBExt.cms_pagSummary', {
                  mode: paginationMode === 'classic' ? t('admOpsBExt.cms_pagSummaryClassic') : t('admOpsBExt.cms_pagSummaryInfinite'),
                  size: gamesPerPage,
                })}
              </span>
              <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 font-bold">
                {t('admOpsBExt.cms_readyToApply')}
              </span>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 2. HERO BANNER & INTRO TRANG CHỦ                                          */}
        {/* ========================================================================= */}
        {(activeTab === 'all' || activeTab === 'hero') && (
          <div className="rounded-2xl border border-indigo-200/80 bg-white p-6 dark:border-indigo-950/60 dark:bg-slate-900 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <LayoutTemplate className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec2Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('hero')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblHeroTitle')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={heroTitle}
                  onChange={(e) => setHeroTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phHeroTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblHeroHighlight')}
                </label>
                <input
                  type="text"
                  value={heroTitleHighlight}
                  onChange={(e) => setHeroTitleHighlight(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phHeroHighlight')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-indigo-600 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-indigo-400"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblHeroBadge')}
              </label>
              <input
                type="text"
                value={heroBadge}
                onChange={(e) => setHeroBadge(e.target.value)}
                placeholder={t('admOpsBExt.cms_phHeroBadge')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblHeroSubtitle')}
              </label>
              <textarea
                rows={3}
                value={heroSubtitle}
                onChange={(e) => setHeroSubtitle(e.target.value)}
                placeholder={t('admOpsBExt.cms_phHeroSubtitle')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white leading-relaxed"
              />
            </div>

            {/* Live Preview Mockup Box */}
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-center space-y-2 relative overflow-hidden">
              <span className="absolute top-2.5 right-3 text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800">
                {t('admOpsBExt.cms_mockupStorefront')}
              </span>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-indigo-500/20 border border-indigo-500/40 text-indigo-300 text-[10px] font-bold">
                <Sparkles className="w-3 h-3 text-amber-400" />
                <span>{heroBadge || t('admOpsBExt.cms_defHeroBadge')}</span>
              </div>
              <h3 className="text-base sm:text-xl font-black text-white">
                {heroTitle}{' '}
                <span className="bg-gradient-to-r from-purple-400 via-indigo-300 to-cyan-400 bg-clip-text text-transparent">
                  {heroTitleHighlight}
                </span>
              </h3>
              <p className="text-xs text-slate-300 max-w-xl mx-auto line-clamp-2">
                {heroSubtitle}
              </p>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 2. SỰ KIỆN GIẬT CODE (GIVEAWAYS SECTION)                                  */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'giveaways') && (
          <div className="rounded-2xl border border-rose-200/80 bg-white p-6 dark:border-rose-950/60 dark:bg-slate-900 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Gift className="h-5 w-5 text-rose-500 dark:text-rose-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec3Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('giveaways')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 dark:text-rose-400 hover:bg-rose-100 text-xs font-bold border border-rose-200 dark:border-rose-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblGiveawayTitle')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={giveawayTitle}
                  onChange={(e) => setGiveawayTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phGiveawayTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblBadge')}
                </label>
                <input
                  type="text"
                  value={giveawayBadge}
                  onChange={(e) => setGiveawayBadge(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phGiveawayBadge')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-rose-500 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-rose-400"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblGiveawaySubtitle')}
              </label>
              <textarea
                rows={3}
                value={giveawaySubtitle}
                onChange={(e) => setGiveawaySubtitle(e.target.value)}
                placeholder={t('admOpsBExt.cms_phGiveawaySubtitle')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-rose-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white leading-relaxed"
              />
            </div>

            {/* Live Preview Mockup Box */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-800 relative space-y-1.5">
              <span className="absolute top-2.5 right-3 text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800">
                {t('admOpsBExt.cms_mockupGiveaway')}
              </span>
              <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-rose-500/20 text-rose-400 border border-rose-500/30 text-[10px] font-bold">
                <Flame className="w-3 h-3" />
                <span>{giveawayBadge || t('admOpsBExt.cms_defGiveawayBadge')}</span>
              </div>
              <h3 className="text-sm sm:text-base font-extrabold text-white">
                {giveawayTitle}
              </h3>
              <p className="text-xs text-slate-300 line-clamp-2 max-w-2xl">
                {giveawaySubtitle}
              </p>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 3. CỬA HÀNG GIFTCODE VIP (STORE SECTION)                                  */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'store') && (
          <div className="rounded-2xl border border-purple-200/80 bg-white p-6 dark:border-purple-950/60 dark:bg-slate-900 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ShoppingBag className="h-5 w-5 text-purple-600 dark:text-purple-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec4Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('store')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-purple-50 dark:bg-purple-950/40 text-purple-600 dark:text-purple-400 hover:bg-purple-100 text-xs font-bold border border-purple-200 dark:border-purple-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblStoreTitle')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={storeTitle}
                  onChange={(e) => setStoreTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phStoreTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblBadge')}
                </label>
                <input
                  type="text"
                  value={storeBadge}
                  onChange={(e) => setStoreBadge(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phStoreBadge')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-purple-500 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-purple-400"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblStoreSubtitle')}
              </label>
              <textarea
                rows={2}
                value={storeSubtitle}
                onChange={(e) => setStoreSubtitle(e.target.value)}
                placeholder={t('admOpsBExt.cms_phStoreSubtitle')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblWarrantyTitle')}
                </label>
                <input
                  type="text"
                  value={storeWarrantyTitle}
                  onChange={(e) => setStoreWarrantyTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phStoreWarrantyTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblWarrantyDesc')}
                </label>
                <input
                  type="text"
                  value={storeWarrantyDesc}
                  onChange={(e) => setStoreWarrantyDesc(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phStoreWarrantyDesc')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-purple-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* Live Preview Mockup Box */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 relative">
              <span className="absolute top-2.5 right-3 text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800">
                {t('admOpsBExt.cms_mockupStore')}
              </span>
              <div className="space-y-1 max-w-xl">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-purple-500/20 text-purple-400 border border-purple-500/30 text-[10px] font-bold">
                  <ShoppingBag className="w-3 h-3" />
                  <span>{storeBadge || t('admOpsBExt.cms_storeBadgeFallback')}</span>
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  {storeTitle}
                </h3>
                <p className="text-xs text-slate-300 line-clamp-1">{storeSubtitle}</p>
              </div>

              <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700 px-3 py-1.5 rounded-xl shrink-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <span className="text-[11px] font-bold text-white block">{storeWarrantyTitle}</span>
                  <span className="text-[10px] text-slate-400">{storeWarrantyDesc}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 4. TIỆN ÍCH & DỊCH VỤ SỐ (UTILITIES SECTION)                               */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'utilities') && (
          <div className="rounded-2xl border border-teal-200/80 bg-white p-6 dark:border-teal-950/60 dark:bg-slate-900 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Wrench className="h-5 w-5 text-teal-600 dark:text-teal-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec5Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('utilities')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-teal-50 dark:bg-teal-950/40 text-teal-600 dark:text-teal-400 hover:bg-teal-100 text-xs font-bold border border-teal-200 dark:border-teal-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblUtilTitle')} <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={utilitiesTitle}
                  onChange={(e) => setUtilitiesTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phUtilTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-bold text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblBadge')}
                </label>
                <input
                  type="text"
                  value={utilitiesBadge}
                  onChange={(e) => setUtilitiesBadge(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phUtilBadge')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-teal-500 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-teal-400"
                />
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblUtilSubtitle')}
              </label>
              <textarea
                rows={2}
                value={utilitiesSubtitle}
                onChange={(e) => setUtilitiesSubtitle(e.target.value)}
                placeholder={t('admOpsBExt.cms_phUtilSubtitle')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white leading-relaxed"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblUtilWarrantyTitle')}
                </label>
                <input
                  type="text"
                  value={utilitiesWarrantyTitle}
                  onChange={(e) => setUtilitiesWarrantyTitle(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phUtilWarrantyTitle')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblUtilWarrantyDesc')}
                </label>
                <input
                  type="text"
                  value={utilitiesWarrantyDesc}
                  onChange={(e) => setUtilitiesWarrantyDesc(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phUtilWarrantyDesc')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-teal-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* Live Preview Mockup Box */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-slate-950 via-slate-900 to-slate-950 border border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 relative">
              <span className="absolute top-2.5 right-3 text-[10px] font-mono text-emerald-400 bg-emerald-950/60 px-2 py-0.5 rounded border border-emerald-800">
                {t('admOpsBExt.cms_mockupUtil')}
              </span>
              <div className="space-y-1 max-w-xl">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-teal-500/20 text-teal-400 border border-teal-500/30 text-[10px] font-bold">
                  <Wrench className="w-3 h-3" />
                  <span>{utilitiesBadge || t('admOpsBExt.cms_utilBadgeFallback')}</span>
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-white">
                  {utilitiesTitle}
                </h3>
                <p className="text-xs text-slate-300 line-clamp-1">{utilitiesSubtitle}</p>
              </div>

              <div className="flex items-center gap-2 bg-slate-800/80 border border-slate-700 px-3 py-1.5 rounded-xl shrink-0">
                <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                <div>
                  <span className="text-[11px] font-bold text-white block">{utilitiesWarrantyTitle}</span>
                  <span className="text-[10px] text-slate-400">{utilitiesWarrantyDesc}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 5. ANNOUNCEMENT BAR (THANH THÔNG BÁO ĐẦU TRANG)                           */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'announcement') && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-amber-500" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec6Title')}
                </h4>
              </div>
              <div className="flex items-center gap-3">
                <label className="flex items-center gap-2 cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-300">
                  <input
                    type="checkbox"
                    checked={announcementActive}
                    onChange={(e) => setAnnouncementActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                  />
                  <span>{t('admOpsBExt.cms_annToggle')}</span>
                </label>
                <button
                  type="button"
                  onClick={() => handleSaveSingleSection('announcement')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-600 dark:text-amber-400 hover:bg-amber-100 text-xs font-bold border border-amber-200 dark:border-amber-800 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
                </button>
              </div>
            </div>

            {/* Quick Presets for Announcement Bar */}
            <div className="flex flex-wrap items-center gap-2 p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700">
              <span className="text-[11px] font-bold text-slate-500 uppercase tracking-wider flex items-center gap-1">
                ⚡ {t('admOpsBExt.cms_annQuickPresets')}
              </span>
              <button
                type="button"
                onClick={() => {
                  setAnnouncementActive(true);
                  setAnnouncementText(t('admOpsBExt.cms_annPresetMaintText'));
                  setAnnouncementSubtext(t('admOpsBExt.cms_annPresetMaintSub'));
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-rose-500/10 text-rose-600 hover:bg-rose-500/20 border border-rose-300 dark:border-rose-700 transition-colors cursor-pointer"
              >
                🛠️ {t('admOpsBExt.cms_annPresetMaintBtn')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setAnnouncementActive(true);
                  setAnnouncementText(t('admOpsBExt.cms_annPresetWelcomeText'));
                  setAnnouncementSubtext(t('admOpsBExt.cms_defAnnSubtext'));
                }}
                className="px-2.5 py-1 rounded-lg text-xs font-bold bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-500/20 border border-indigo-300 dark:border-indigo-700 transition-colors cursor-pointer"
              >
                🎁 {t('admOpsBExt.cms_annPresetWelcomeBtn')}
              </button>
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblAnnMain')}
              </label>
              <input
                type="text"
                required
                value={announcementText}
                onChange={(e) => setAnnouncementText(e.target.value)}
                placeholder={t('admOpsBExt.cms_phAnnMain')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs font-semibold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            <div>
              <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_lblAnnSub')}
              </label>
              <input
                type="text"
                value={announcementSubtext}
                onChange={(e) => setAnnouncementSubtext(e.target.value)}
                placeholder={t('admOpsBExt.cms_phAnnSub')}
                className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
              />
            </div>

            {/* Announcement Preview */}
            {announcementActive && (
              <div className="rounded-xl bg-gradient-to-r from-indigo-950 via-primary-dark to-purple-950 px-3 py-2 text-white text-xs font-bold flex items-center justify-between shadow-sm overflow-hidden border border-primary/30">
                <div className="flex items-center gap-1.5 shrink-0 bg-indigo-950/90 px-2 py-1 rounded-lg border border-white/10 mr-2 z-10">
                  <Megaphone className="w-3 h-3 text-amber-400 animate-pulse" />
                  <span className="text-[10px] uppercase font-black text-amber-300">{t('admOpsBExt.cms_previewLive')}</span>
                </div>
                <div className="flex-1 min-w-0 max-w-full overflow-hidden relative">
                  <div className="flex w-max animate-marquee">
                    <span className="inline-flex items-center gap-2 px-4 whitespace-nowrap">
                      <strong className="text-amber-200">{announcementText}</strong>
                      {announcementSubtext && <span className="text-slate-100 font-medium">• {announcementSubtext}</span>}
                      <Sparkles className="w-3 h-3 text-amber-400/70 mx-2 shrink-0" aria-hidden="true" />
                    </span>
                    <span className="inline-flex items-center gap-2 px-4 whitespace-nowrap" aria-hidden="true">
                      <strong className="text-amber-200">{announcementText}</strong>
                      {announcementSubtext && <span className="text-slate-100 font-medium">• {announcementSubtext}</span>}
                      <Sparkles className="w-3 h-3 text-amber-400/70 mx-2 shrink-0" aria-hidden="true" />
                    </span>
                    <span className="inline-flex items-center gap-2 px-4 whitespace-nowrap" aria-hidden="true">
                      <strong className="text-amber-200">{announcementText}</strong>
                      {announcementSubtext && <span className="text-slate-100 font-medium">• {announcementSubtext}</span>}
                      <Sparkles className="w-3 h-3 text-amber-400/70 mx-2 shrink-0" aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ========================================================================= */}
        {/* 6. CHÂN TRANG & HỖ TRỢ (FOOTER & SUPPORT)                                */}
        {/* ========================================== */}
        {/* ========================================================================= */}
        {/* 6. CHÂN TRANG & HỖ TRỢ (FOOTER & SUPPORT)                                */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'footer') && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-5">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <PhoneCall className="h-5 w-5 text-emerald-600 dark:text-emerald-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec7Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('footer')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-100 text-xs font-bold border border-emerald-200 dark:border-emerald-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            {/* A. KHỐI THƯƠNG HIỆU & GIỚI THIỆU CHÂN TRANG */}
            <div className="p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-4">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Gamepad2 className="w-4 h-4 text-indigo-500" />
                  <span>{t('admOpsBExt.cms_footerBrandBlockTitle')}</span>
                </span>
                <span className="text-[10px] text-slate-400">{t('admOpsBExt.cms_footerBrandBlockSub')}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.cms_lblFooterBrandTitle')}
                  </label>
                  <input
                    type="text"
                    value={footerBrandTitle}
                    onChange={(e) => setFooterBrandTitle(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phFooterBrandTitle')}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">{t('admOpsBExt.cms_hintFooterBrandTitle')}</p>
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.cms_lblFooterLogoUrl')}
                  </label>
                  <div className="mt-1 flex items-center gap-2">
                    <input
                      type="text"
                      value={footerLogoUrl}
                      onChange={(e) => setFooterLogoUrl(e.target.value)}
                      placeholder={logoUrl || '/logo.png'}
                      className="flex-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                    />
                    {logoUrl && footerLogoUrl !== logoUrl && (
                      <button
                        type="button"
                        onClick={() => setFooterLogoUrl(logoUrl)}
                        className="px-2.5 py-2 text-[11px] font-bold rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 border border-indigo-200 dark:border-indigo-800 cursor-pointer shrink-0"
                        title={t('admOpsBExt.cms_btnUseSiteLogoTip')}
                      >
                        {t('admOpsBExt.cms_btnUseSiteLogo')}
                      </button>
                    )}
                  </div>
                  <p className="mt-1 text-[11px] text-slate-500">{t('admOpsBExt.cms_hintFooterLogoUrl')}</p>
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblFooterSlogan')} <span className="text-rose-500">*</span>
                </label>
                <textarea
                  rows={2}
                  required
                  value={footerText}
                  onChange={(e) => setFooterText(e.target.value)}
                  placeholder={t('admOpsBExt.cms_defFooterText')}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white leading-relaxed"
                />
              </div>

              {/* B. HUY HIỆU CÔNG NGHỆ (TECHNOLOGY BADGES) */}
              <div className="pt-2 border-t border-slate-200/60 dark:border-slate-700/60 space-y-3">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Server className="w-4 h-4 text-emerald-500" />
                  <span>{t('admOpsBExt.cms_techBadgesTitle')}</span>
                </span>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Badge 1 */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Server className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{t('admOpsBExt.cms_badge1Title')}</span>
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={footerBadge1Visible}
                          onChange={(e) => setFooterBadge1Visible(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span>{t('admOpsBExt.cms_lblShowBadge')}</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={footerBadge1Text}
                      onChange={(e) => setFooterBadge1Text(e.target.value)}
                      placeholder="Cloudflare Pages & D1"
                      disabled={!footerBadge1Visible}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono disabled:opacity-50"
                    />
                  </div>

                  {/* Badge 2 */}
                  <div className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                        <Zap className="w-3.5 h-3.5 text-secondary" />
                        <span>{t('admOpsBExt.cms_badge2Title')}</span>
                      </span>
                      <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={footerBadge2Visible}
                          onChange={(e) => setFooterBadge2Visible(e.target.checked)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        />
                        <span>{t('admOpsBExt.cms_lblShowBadge')}</span>
                      </label>
                    </div>
                    <input
                      type="text"
                      value={footerBadge2Text}
                      onChange={(e) => setFooterBadge2Text(e.target.value)}
                      placeholder="24/7 Realtime Sync"
                      disabled={!footerBadge2Visible}
                      className="w-full rounded-lg border border-slate-200 bg-white p-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono disabled:opacity-50"
                    />
                  </div>
                </div>
              </div>

              {/* C. LIVE PREVIEW */}
              <div className="mt-3 p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2.5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                  <span className="text-[11px] uppercase tracking-wider font-bold text-indigo-400 flex items-center gap-1">
                    <Sparkles className="w-3.5 h-3.5 text-amber-400" /> {t('admOpsBExt.cms_footerPreviewTitle')}
                  </span>
                  <span className="text-[10px] text-slate-500 font-mono">{t('admOpsBExt.cms_footerPreviewAuto')}</span>
                </div>
                <div className="space-y-2.5 text-xs">
                  <div className="flex items-center gap-2.5">
                    <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center overflow-hidden shrink-0 shadow-sm">
                      <img
                        src={footerLogoUrl || logoUrl || '/logo.png'}
                        alt="Logo"
                        className="w-full h-full object-cover"
                        onError={(e) => {
                          const target = e.target as HTMLImageElement;
                          if (target.src !== '/logo.png') target.src = '/logo.png';
                        }}
                      />
                    </div>
                    <span className="font-bold text-sm text-white tracking-wider">
                      {footerBrandTitle || siteTitle || 'Pine Universal Mall'}
                    </span>
                  </div>
                  <p className="text-slate-300 text-xs leading-relaxed max-w-lg">
                    {footerText || t('admOpsBExt.cms_defFooterText')}
                  </p>
                  <div className="flex items-center gap-2 pt-0.5 flex-wrap">
                    {footerBadge1Visible && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-slate-200 text-[11px] font-mono border border-slate-800">
                        <Server className="w-3.5 h-3.5 text-emerald-400" />
                        <span>{footerBadge1Text || 'Cloudflare Pages & D1'}</span>
                      </span>
                    )}
                    {footerBadge2Visible && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-slate-900 text-slate-200 text-[11px] font-mono border border-slate-800">
                        <Zap className="w-3.5 h-3.5 text-teal-400" />
                        <span>{footerBadge2Text || '24/7 Realtime Sync'}</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>
            </div>

            {/* D. KÊNH HỖ TRỢ KHÁCH HÀNG */}
            <div className="space-y-3 pt-1">
              <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
                {t('admOpsBExt.cms_supportChannelsTitle')}
              </span>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Send className="h-3.5 w-3.5 text-sky-500" />
                    <span>{t('admOpsBExt.cms_lblTelegram')}</span>
                  </label>
                  <input
                    type="text"
                    value={telegramUrl}
                    onChange={(e) => setTelegramUrl(e.target.value)}
                    placeholder="https://t.me/pine_universal_mall"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <MessageSquare className="h-3.5 w-3.5 text-blue-500" />
                    <span>{t('admOpsBExt.cms_lblZalo')}</span>
                  </label>
                  <input
                    type="text"
                    value={zaloUrl}
                    onChange={(e) => setZaloUrl(e.target.value)}
                    placeholder="https://zalo.me/0386767888"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <PhoneCall className="h-3.5 w-3.5 text-emerald-500" />
                    <span>{t('admOpsBExt.cms_lblHotline')}</span>
                  </label>
                  <input
                    type="text"
                    value={hotline}
                    onChange={(e) => setHotline(e.target.value)}
                    placeholder="0386.767.888"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono font-bold"
                  />
                </div>

                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                    <Mail className="h-3.5 w-3.5 text-amber-500" />
                    <span>{t('admOpsBExt.cms_lblSupportEmail')}</span>
                  </label>
                  <input
                    type="text"
                    value={supportEmail}
                    onChange={(e) => setSupportEmail(e.target.value)}
                    placeholder="support@pine-mall.internal"
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                  />
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 7. ĐIỀU KHOẢN & CHÍNH SÁCH BẢO MẬT (TERMS & PRIVACY)                       */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'legal') && (
          <div className="rounded-2xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-900 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec8Title')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => handleSaveSingleSection('legal')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Terms */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <FileText className="w-4 h-4 text-indigo-500" />
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('admOpsBExt.cms_termsCardTitle')}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <a
                      href="https://universal-mall-shop.pages.dev/dieu-khoan"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-indigo-50 dark:bg-indigo-950/50 text-indigo-600 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 hover:bg-indigo-100"
                    >
                      {t('admOpsBExt.cms_btnViewVi')}
                    </a>
                    <a
                      href="https://universal-mall-shop.pages.dev/en/dieu-khoan"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2 py-1 rounded-lg text-[10px] font-bold bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100"
                    >
                      {t('admOpsBExt.cms_btnViewEn')}
                    </a>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblPageTitleVi')}</label>
                    <input
                      type="text"
                      value={termsTitle}
                      onChange={(e) => setTermsTitle(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblVerEffDate')}</label>
                    <div className="mt-0.5 flex gap-2">
                      <input
                        type="text"
                        value={termsVersion}
                        onChange={(e) => setTermsVersion(e.target.value)}
                        placeholder="v2.0"
                        className="w-20 rounded-xl border border-slate-200 bg-white p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                      <input
                        type="text"
                        value={termsEffectiveDate}
                        onChange={(e) => setTermsEffectiveDate(e.target.value)}
                        placeholder="2026-12-05"
                        className="flex-1 min-w-0 rounded-xl border border-slate-200 bg-white p-2 text-xs font-mono text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                      />
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblUpdatedVi')}</label>
                    <input
                      type="text"
                      value={termsLastUpdatedVi}
                      onChange={(e) => setTermsLastUpdatedVi(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phUpdatedVi')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblUpdatedEn')}</label>
                    <input
                      type="text"
                      value={termsLastUpdatedEn}
                      onChange={(e) => setTermsLastUpdatedEn(e.target.value)}
                      placeholder="December 2026"
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                {/* Legal Entity SSOT Notice (Single Source of Truth lives in BrandIdentityModule) */}
                <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/70 dark:bg-emerald-950/30 p-3 space-y-1">
                  <div className="text-[11px] font-extrabold text-emerald-800 dark:text-emerald-200">
                    {t('admOpsBExt.cms_ssotBoxTitle')}
                  </div>
                  <p className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed m-0">
                    {t('admOpsBExt.cms_ssotBoxPre')}
                    <a
                      href="#/brand-identity"
                      className="font-bold underline hover:text-emerald-900 dark:hover:text-white"
                    >
                      {t('admOpsBExt.cms_ssotBoxLink')}
                    </a>
                    {t('admOpsBExt.cms_ssotBoxPost')}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblPinnedNoticeVi')}</label>
                    <textarea
                      rows={2}
                      value={termsCustomNoticeVi}
                      onChange={(e) => setTermsCustomNoticeVi(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phPinnedNoticeVi')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblPinnedNoticeEn')}</label>
                    <textarea
                      rows={2}
                      value={termsCustomNoticeEn}
                      onChange={(e) => setTermsCustomNoticeEn(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phPinnedNoticeEn')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumVi')}</label>
                    <textarea
                      rows={3}
                      value={termsCustomAddendumVi}
                      onChange={(e) => setTermsCustomAddendumVi(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phAddendumVi')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumEn')}</label>
                    <textarea
                      rows={3}
                      value={termsCustomAddendumEn}
                      onChange={(e) => setTermsCustomAddendumEn(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phAddendumEn')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>

                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblCmsSummaryNote')}</label>
                  <textarea
                    rows={2}
                    value={termsContent}
                    onChange={(e) => setTermsContent(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white font-sans leading-relaxed"
                  />
                </div>
              </div>

              {/* Privacy */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Lock className="w-4 h-4 text-emerald-500" />
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('admOpsBExt.cms_privacyCardTitle')}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-600 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800">
                    {t('admOpsBExt.cms_privacyLawBadge')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblTitleVi')}</label>
                    <input
                      type="text"
                      value={privacyTitle}
                      onChange={(e) => setPrivacyTitle(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblVersion')}</label>
                    <input
                      type="text"
                      value={privacyVersion}
                      onChange={(e) => setPrivacyVersion(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblEffDate')}</label>
                    <input
                      type="text"
                      value={privacyEffectiveDate}
                      onChange={(e) => setPrivacyEffectiveDate(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblNoticeViShort')}</label>
                    <textarea
                      rows={2}
                      value={privacyCustomNoticeVi}
                      onChange={(e) => setPrivacyCustomNoticeVi(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phPinnedNoticeVi')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblNoticeEnShort')}</label>
                    <textarea
                      rows={2}
                      value={privacyCustomNoticeEn}
                      onChange={(e) => setPrivacyCustomNoticeEn(e.target.value)}
                      placeholder={t('admOpsBExt.cms_phPinnedNoticeEn')}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumViShort')}</label>
                    <textarea
                      rows={2}
                      value={privacyCustomAddendumVi}
                      onChange={(e) => setPrivacyCustomAddendumVi(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumEn')}</label>
                    <textarea
                      rows={2}
                      value={privacyCustomAddendumEn}
                      onChange={(e) => setPrivacyCustomAddendumEn(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblCmsSummaryNote')}</label>
                  <textarea
                    rows={2}
                    value={privacyContent}
                    onChange={(e) => setPrivacyContent(e.target.value)}
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white font-sans leading-relaxed"
                  />
                </div>
              </div>

              {/* Seller Rules */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ShieldCheck className="w-4 h-4 text-amber-500" />
                    <span className="text-xs font-bold text-slate-900 dark:text-white">
                      {t('admOpsBExt.cms_sellerRulesCardTitle')}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
                    {t('admOpsBExt.cms_bilingualBadge')}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblTitleVi')}</label>
                    <input
                      type="text"
                      value={sellerRulesTitle}
                      onChange={(e) => setSellerRulesTitle(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblVersion')}</label>
                    <input
                      type="text"
                      value={sellerRulesVersion}
                      onChange={(e) => setSellerRulesVersion(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblEffDate')}</label>
                    <input
                      type="text"
                      value={sellerRulesEffectiveDate}
                      onChange={(e) => setSellerRulesEffectiveDate(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblNoticeViShort')}</label>
                    <textarea
                      rows={2}
                      value={sellerRulesNoticeVi}
                      onChange={(e) => setSellerRulesNoticeVi(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblNoticeEnShort')}</label>
                    <textarea
                      rows={2}
                      value={sellerRulesNoticeEn}
                      onChange={(e) => setSellerRulesNoticeEn(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumViShort')}</label>
                    <textarea
                      rows={2}
                      value={sellerRulesAddendumVi}
                      onChange={(e) => setSellerRulesAddendumVi(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblAddendumEn')}</label>
                    <textarea
                      rows={2}
                      value={sellerRulesAddendumEn}
                      onChange={(e) => setSellerRulesAddendumEn(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Support Center CMS */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-blue-500" />
                  <span className="text-xs font-bold text-slate-900 dark:text-white">
                    {t('admOpsBExt.cms_supportCenterCardTitle')}
                  </span>
                </div>
                <div>
                  <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">
                    {t('admOpsBExt.cms_lblSupportVideoUrl')}
                  </label>
                  <input
                    type="url"
                    value={supportVideoUrl}
                    onChange={(e) => setSupportVideoUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblSupportNoticeVi')}</label>
                    <textarea
                      rows={2}
                      value={supportNoticeVi}
                      onChange={(e) => setSupportNoticeVi(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-600 dark:text-slate-400">{t('admOpsBExt.cms_lblSupportNoticeEn')}</label>
                    <textarea
                      rows={2}
                      value={supportNoticeEn}
                      onChange={(e) => setSupportNoticeEn(e.target.value)}
                      className="mt-0.5 w-full rounded-xl border border-slate-200 bg-white p-2 text-xs text-slate-900 dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 8. WEBSITE BRANDING, LOGO & NỀN WEB (BRANDING & MEDIA ASSETS)             */}
        {/* ========================================== */}
        {(activeTab === 'all' || activeTab === 'branding') && (
          <div className="rounded-2xl border border-indigo-200/80 bg-white p-6 dark:border-indigo-900/50 dark:bg-slate-900 shadow-sm space-y-6">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-slate-800">
              <div className="flex items-center gap-2">
                <ImageIcon className="h-5 w-5 text-indigo-600 dark:text-indigo-400" />
                <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase tracking-wide">
                  {t('admOpsBExt.cms_sec9Title')}
                </h4>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 px-2.5 py-1 rounded-lg border border-emerald-200 dark:border-emerald-800 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_autoWebpBadge')}
                </span>
                <button
                  type="button"
                  onClick={() => handleSaveSingleSection('branding')}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 text-xs font-bold border border-indigo-200 dark:border-indigo-800 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> {t('admOpsBExt.cms_btnSaveSection')}
                </button>
              </div>
            </div>

            {/* LỐI TẮT CHUYỂN SANG MỤC ĐỔI TÊN SÀN & THƯƠNG HIỆU CHUYÊN BIỆT */}
            <div className="p-4 rounded-2xl bg-gradient-to-r from-indigo-600 via-purple-600 to-fuchsia-600 text-white shadow-md flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white/15 backdrop-blur flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5 text-amber-200" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs sm:text-sm font-extrabold tracking-tight">
                    {t('brandIdentity.cmsShortcutTitle')}
                  </div>
                  <p className="text-[11px] text-white/90 mt-0.5 leading-relaxed">
                    {t('brandIdentity.cmsShortcutDesc')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  if (onNavigate) {
                    onNavigate('brand-identity');
                    window.location.hash = '#/brand-identity';
                  } else {
                    window.location.hash = '#/brand-identity';
                  }
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white text-indigo-700 hover:bg-indigo-50 text-xs font-extrabold shadow-sm cursor-pointer transition shrink-0"
              >
                <span>{t('brandIdentity.cmsShortcutBtn')}</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* 0. TÊN WEBSITE / TIÊU ĐỀ THƯƠNG HIỆU CHÍNH */}
            <div className="space-y-3 p-4 rounded-2xl bg-gradient-to-r from-indigo-50/90 via-white to-purple-50/90 dark:from-indigo-950/40 dark:via-slate-900 dark:to-purple-950/30 border border-indigo-200/90 dark:border-indigo-800/70 shadow-xs">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-indigo-500" />
                  <span>{t('admOpsBExt.cms_siteTitleBlock')}</span>
                </span>
                <span className="text-[10px] text-indigo-600 dark:text-indigo-400 font-mono font-semibold">
                  {t('admOpsBExt.cms_siteTitleBadge')}
                </span>
              </div>
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                <input
                  type="text"
                  value={siteTitle}
                  onChange={(e) => {
                    const val = e.target.value;
                    setSiteTitle(val);
                    if (!footerBrandTitle || footerBrandTitle === 'WEB CODE GAME' || footerBrandTitle === siteTitle) {
                      setFooterBrandTitle(val);
                    }
                  }}
                  placeholder={t('admOpsBExt.cms_phFooterBrandTitle')}
                  className="flex-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-bold text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                />
                <button
                  type="button"
                  onClick={() => {
                    const titleToSync = siteTitle.trim() || 'Pine Universal Mall';
                    setFooterBrandTitle(titleToSync);
                    onShowToast(t('admOpsBExt.cms_toastSyncedTitle'), t('admOpsBExt.cms_toastSyncedDesc', { title: titleToSync }), 'info');
                  }}
                  className="px-3 py-2 text-xs font-semibold rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-600 dark:text-indigo-400 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 border border-indigo-200 dark:border-indigo-800 cursor-pointer shrink-0 transition-colors"
                  title={t('admOpsBExt.cms_btnSyncFooterTip')}
                >
                  {t('admOpsBExt.cms_btnSyncFooter')}
                </button>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {t('admOpsBExt.cms_hintSiteTitle')}
              </p>

              {/* KHẨU HIỆU / PHỤ ĐỀ HEADER (PORTAL SUBTITLE) */}
              <div className="pt-3 border-t border-indigo-100 dark:border-indigo-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>{t('admOpsBExt.cms_portalSubBlock')}</span>
                  </span>
                  <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono font-semibold">
                    {t('admOpsBExt.cms_portalSubBadge')}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={portalSubtitle}
                    onChange={(e) => setPortalSubtitle(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phPortalSub')}
                    className="flex-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      const defSub = t('admOpsBExt.cms_defPortalSubtitle');
                      setPortalSubtitle(defSub);
                      onShowToast(t('admOpsBExt.cms_toastDefaultTitle'), t('admOpsBExt.cms_toastDefaultPortalSub', { value: defSub }), 'info');
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0 transition-colors"
                    title={t('admOpsBExt.cms_btnDefaultTip')}
                  >
                    {t('admOpsBExt.cms_btnDefault')}
                  </button>
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('admOpsBExt.cms_hintPortalSub')}
                </p>
              </div>

              {/* HOTLINE / ZALO HỖ TRỢ KHÁCH HÀNG */}
              <div className="pt-3 border-t border-indigo-100 dark:border-indigo-900/50 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Phone className="w-4 h-4 text-emerald-500" />
                    <span>{t('admOpsBExt.cms_hotlineBlock')}</span>
                  </span>
                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-mono font-semibold">
                    {t('admOpsBExt.cms_hotlineBadge')}
                  </span>
                </div>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    value={supportHotline}
                    onChange={(e) => setSupportHotline(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phHotline')}
                    className="flex-1 rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setSupportHotline('0987.654.321');
                      onShowToast(t('admOpsBExt.cms_toastDefaultTitle'), t('admOpsBExt.cms_toastDefaultHotline'), 'info');
                    }}
                    className="px-3 py-2 text-xs font-semibold rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0 transition-colors"
                  >
                    {t('admOpsBExt.cms_btnDefault')}
                  </button>
                </div>
              </div>

              {/* ĐƠN VỊ TIỀN TỆ & BẢNG MÀU CHỦ ĐẠO ĐA NGÀNH */}
              <div className="pt-3 border-t border-indigo-100 dark:border-indigo-900/50 grid grid-cols-1 sm:grid-cols-2 gap-4">
                {/* Đơn vị tiền tệ */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Coins className="w-4 h-4 text-amber-500" />
                      <span>{t('admOpsBExt.cms_currencyBlock')}</span>
                    </span>
                    <span className="text-[10px] text-amber-600 dark:text-amber-400 font-mono font-semibold">
                      {currencyMode === 'VND' ? t('admOpsBExt.cms_currVndLabel') : t('admOpsBExt.cms_currCoreLabel')}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setCurrencyMode('VND')}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        currencyMode === 'VND'
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-500'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-bold text-xs flex items-center justify-between">
                        <span>💵 {t('admOpsBExt.cms_currVndBtn')}</span>
                        {currencyMode === 'VND' && <span className="text-[10px] font-mono">{t('admOpsBExt.cms_currOn')}</span>}
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {t('admOpsBExt.cms_currVndDesc')}
                      </p>
                    </button>

                    <button
                      type="button"
                      onClick={() => setCurrencyMode('CORE')}
                      className={`p-2.5 rounded-xl border text-left transition cursor-pointer ${
                        currencyMode === 'CORE'
                          ? 'border-indigo-500 bg-indigo-50 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 ring-1 ring-indigo-500'
                          : 'border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50'
                      }`}
                    >
                      <div className="font-bold text-xs flex items-center justify-between">
                        <span>💎 Core Point</span>
                        {currencyMode === 'CORE' && <span className="text-[10px] font-mono">{t('admOpsBExt.cms_currOn')}</span>}
                      </div>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                        {t('admOpsBExt.cms_currCoreDesc')}
                      </p>
                    </button>
                  </div>
                </div>

                {/* Bảng màu nhận diện */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Palette className="w-4 h-4 text-purple-500" />
                      <span>{t('admOpsBExt.cms_paletteBlock')}</span>
                    </span>
                    <span className="text-[10px] text-purple-600 dark:text-purple-400 font-mono font-semibold capitalize">
                      {themeAccent}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    {[
                      { id: 'orange', name: t('admOpsBExt.cms_colorOrange'), bg: 'bg-[#ee4d2d]', desc: 'Shopee' },
                      { id: 'blue', name: t('admOpsBExt.cms_colorBlue'), bg: 'bg-blue-600', desc: 'Tech' },
                      { id: 'red', name: t('admOpsBExt.cms_colorRed'), bg: 'bg-rose-600', desc: 'Hot' },
                      { id: 'green', name: t('admOpsBExt.cms_colorGreen'), bg: 'bg-emerald-600', desc: 'Fresh' },
                      { id: 'purple', name: t('admOpsBExt.cms_colorPurple'), bg: 'bg-purple-600', desc: 'Luxury' },
                    ].map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setThemeAccent(c.id as any)}
                        className={`p-2 rounded-xl border flex flex-col items-center gap-1 transition cursor-pointer ${
                          themeAccent === c.id
                            ? 'border-indigo-500 ring-2 ring-indigo-500 bg-white dark:bg-slate-800'
                            : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-slate-800/50 hover:bg-white'
                        }`}
                        title={`${c.name} (${c.desc})`}
                      >
                        <div className={`w-4 h-4 rounded-full ${c.bg} shadow-xs`} />
                        <span className="text-[9px] font-bold text-slate-700 dark:text-slate-300 leading-none">{c.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* KẾT NỐI CỔNG THANH TOÁN TỰ ĐỘNG VIETQR / SEPAY */}
              <div className="pt-3 border-t border-indigo-100 dark:border-indigo-900/50">
                <div className="p-3.5 rounded-xl bg-white dark:bg-slate-800/80 border border-indigo-100 dark:border-indigo-900/60 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shrink-0">
                      <CreditCard className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>{t('admOpsBExt.cms_sepayTitle')}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 font-mono font-bold">{t('admOpsBExt.cms_sepayZeroSec')}</span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {sepaySummary?.accountNumber ? (
                          <span>{t('admOpsBExt.cms_sepayConfigured', { bank: sepaySummary.bankName, acc: sepaySummary.accountNumber, holder: sepaySummary.bankAccount })}</span>
                        ) : (
                          <span>{t('admOpsBExt.cms_sepayUnconfigured')}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      if (onNavigate) {
                        onNavigate('sepay');
                      } else {
                        window.location.hash = '#/sepay';
                      }
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    <span>{t('admOpsBExt.cms_btnConfigSepay')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* LIÊN KẾT NHANH SANG TAB 10 DANH MỤC NGÀNH HÀNG */}
              <div className="pt-3 border-t border-indigo-100 dark:border-indigo-900/50">
                <div className="p-3.5 rounded-xl bg-gradient-to-r from-purple-50 to-indigo-50 dark:from-purple-950/30 dark:to-indigo-950/30 border border-purple-200/70 dark:border-purple-900/50 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-xl bg-purple-600 text-white flex items-center justify-center shrink-0 shadow-sm">
                      <Layers className="w-5 h-5" />
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <span>{t('admOpsBExt.cms_catLinkTitle')}</span>
                        <span className="text-[10px] px-1.5 py-0.2 rounded bg-purple-200 text-purple-800 dark:bg-purple-900/60 dark:text-purple-300 font-mono font-bold uppercase">
                          {selectedPresetId}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 mt-0.5">
                        {t('admOpsBExt.cms_catLinkDesc', { count: categoriesConfig.categories.length })}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setActiveTab('categories')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold transition cursor-pointer shrink-0"
                  >
                    <span>{t('admOpsBExt.cms_btnViewSwitchCat')}</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* A. LOGO CHO WEB */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Gamepad2 className="w-4 h-4 text-indigo-500" />
                    <span>{t('admOpsBExt.cms_logoBlockTitle')}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">{t('admOpsBExt.cms_logoBlockHint')}</span>
                </div>

                <ImageUploadInput
                  label={t('admOpsBExt.cms_logoUploadLabel')}
                  value={logoUrl}
                  onChange={(val) => setLogoUrl(val)}
                  maxWidth={400}
                  maxHeight={400}
                  quality={0.9}
                  helperText={t('admOpsBExt.cms_logoUploadHelper')}
                />

                {/* Logo Preview */}
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400 font-mono">{t('admOpsBExt.cms_logoPreviewLabel')}</span>
                  <div className="flex items-center gap-2.5">
                    <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600 flex items-center justify-center overflow-hidden shrink-0 shadow-md">
                      {logoUrl ? (
                        <img src={logoUrl} alt="Logo" className="w-full h-full object-contain p-1" />
                      ) : (
                        <Gamepad2 className="w-5 h-5 text-white" />
                      )}
                    </div>
                    <div className="flex flex-col min-w-0">
                      <span className="font-bold text-white text-xs truncate">{siteTitle || 'Pine Universal Mall'}</span>
                      <span className="text-[10px] text-slate-400 truncate">{portalSubtitle || t('admOpsBExt.cms_defPortalSubtitle')}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* B. HÌNH ẢNH ĐẠI DIỆN / FAVICON WEB */}
              <div className="space-y-3 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                    <Globe className="w-4 h-4 text-emerald-500" />
                    <span>{t('admOpsBExt.cms_avatarBlockTitle')}</span>
                  </span>
                  <span className="text-[10px] text-slate-400">{t('admOpsBExt.cms_avatarBlockHint')}</span>
                </div>

                <ImageUploadInput
                  label={t('admOpsBExt.cms_avatarUploadLabel')}
                  value={avatarUrl}
                  onChange={(val) => setAvatarUrl(val)}
                  maxWidth={300}
                  maxHeight={300}
                  quality={0.85}
                  helperText={t('admOpsBExt.cms_avatarUploadHelper')}
                />

                {/* Avatar Preview */}
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 flex items-center justify-between gap-3">
                  <span className="text-[11px] text-slate-400 font-mono">{t('admOpsBExt.cms_avatarPreviewLabel')}</span>
                  <div className="flex items-center gap-3">
                    <div className="w-8 h-8 rounded-full overflow-hidden border border-slate-600 bg-slate-800 flex items-center justify-center">
                      {avatarUrl ? (
                        <img src={avatarUrl} alt="Avatar" className="w-full h-full object-cover" />
                      ) : (
                        <Globe className="w-4 h-4 text-indigo-400" />
                      )}
                    </div>
                    <div className="w-8 h-8 rounded-lg overflow-hidden border border-slate-600 bg-slate-800 flex items-center justify-center">
                      {avatarUrl ? (
                        <img src={avatarUrl} alt="Favicon" className="w-full h-full object-cover" />
                      ) : (
                        <Globe className="w-4 h-4 text-emerald-400" />
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

            {/* C. NỀN WEB (WEBSITE BACKGROUND WALLPAPER) */}
            <div className="space-y-4 p-4 rounded-2xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Layers className="w-4 h-4 text-purple-500" />
                  <span>{t('admOpsBExt.cms_bgBlockTitle')}</span>
                </span>
                <span className="text-[10px] text-slate-400">{t('admOpsBExt.cms_bgBlockHint')}</span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <ImageUploadInput
                  label={t('admOpsBExt.cms_bgUploadLabel')}
                  value={backgroundUrl}
                  onChange={(val) => setBackgroundUrl(val)}
                  maxWidth={1920}
                  maxHeight={1080}
                  quality={0.8}
                  helperText={t('admOpsBExt.cms_bgUploadHelper')}
                />

                {/* Background Options */}
                <div className="space-y-3">
                  <div>
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                      {t('admOpsBExt.cms_lblBgStyle')}
                    </label>
                    <select
                      value={backgroundStyle}
                      onChange={(e: any) => setBackgroundStyle(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white cursor-pointer"
                    >
                      <option value="ambient">🎮 {t('admOpsBExt.cms_optBgAmbient')}</option>
                      <option value="cover">🖼️ {t('admOpsBExt.cms_optBgCover')}</option>
                      <option value="header_only">⚡ {t('admOpsBExt.cms_optBgHeaderOnly')}</option>
                      <option value="pattern">🔲 {t('admOpsBExt.cms_optBgPattern')}</option>
                    </select>
                  </div>

                  <div>
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center gap-1">
                        <Sliders className="w-3.5 h-3.5 text-slate-400" />
                        <span>{t('admOpsBExt.cms_lblBgOpacity')}</span>
                      </label>
                      <span className="text-xs font-mono font-bold text-indigo-600 dark:text-indigo-400">
                        {Math.round(backgroundOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min="0.05"
                      max="1"
                      step="0.05"
                      value={backgroundOpacity}
                      onChange={(e) => setBackgroundOpacity(parseFloat(e.target.value))}
                      className="w-full mt-2 cursor-pointer accent-indigo-600"
                    />
                    <div className="flex justify-between text-[10px] text-slate-400 mt-0.5">
                      <span>{t('admOpsBExt.cms_opacityLow')}</span>
                      <span>{t('admOpsBExt.cms_opacityMid')}</span>
                      <span>60%</span>
                      <span>{t('admOpsBExt.cms_opacityHigh')}</span>
                    </div>
                  </div>
                </div>
              </div>

              {/* Live Background Mockup Preview */}
              <div className="relative rounded-2xl overflow-hidden border border-slate-700 bg-slate-950 p-4 h-40 flex flex-col justify-between">
                {backgroundUrl && (
                  <div
                    className={`absolute inset-0 pointer-events-none transition-all ${
                      backgroundStyle === 'ambient'
                        ? 'bg-cover bg-center blur-md scale-105'
                        : backgroundStyle === 'cover'
                        ? 'bg-cover bg-center'
                        : backgroundStyle === 'pattern'
                        ? 'bg-repeat'
                        : 'bg-cover bg-top'
                    }`}
                    style={{
                      backgroundImage: `url(${backgroundUrl})`,
                      opacity: backgroundOpacity,
                    }}
                  />
                )}

                {/* Mockup UI over background */}
                <div className="relative z-10 flex items-center justify-between pb-2 border-b border-white/10">
                  <div className="flex items-center gap-2">
                    <div className="w-6 h-6 rounded-lg bg-indigo-600 flex items-center justify-center text-white text-xs font-bold">
                      {logoUrl ? <img src={logoUrl} alt="Logo" className="w-full h-full object-contain" /> : 'G'}
                    </div>
                    <span className="text-xs font-bold text-white">{siteTitle}</span>
                  </div>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 font-mono">
                    ● {t('admOpsBExt.cms_previewLive')}
                  </span>
                </div>

                <div className="relative z-10 text-center py-2">
                  <span className="text-xs font-extrabold text-white block truncate">
                    {heroTitle}
                  </span>
                  <span className="text-[10px] text-slate-300 line-clamp-1">
                    {heroSubtitle}
                  </span>
                </div>

                <div className="relative z-10 flex items-center justify-center gap-2 text-[10px] text-slate-400">
                  <span>{t('admOpsBExt.cms_bgPreviewNote')}</span>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* ========================================================================= */}
        {/* 10. DANH MỤC HÀNG HÓA & NGÀNH HÀNG (PRODUCT CATEGORIES & INDUSTRY PRESETS) */}
        {/* ========================================================================= */}
        {(activeTab === 'all' || activeTab === 'categories') && (
          <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-b from-indigo-50/40 to-white p-5 sm:p-6 dark:border-indigo-900/60 dark:from-indigo-950/20 dark:to-slate-900 shadow-sm space-y-5">
            {/* Header section */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between pb-4 border-b border-indigo-100 dark:border-indigo-900/50 gap-3">
              <div className="flex items-center gap-3">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-md shrink-0">
                  <Layers className="h-5 w-5" />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
                    <span>{t('admOpsBExt.cms_sec10Title')}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-400 font-mono font-bold">
                      {t('admOpsBExt.cms_multiIndustryBadge')}
                    </span>
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {t('admOpsBExt.cms_sec10Desc')}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleOpenAddCategory}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white px-3.5 py-2 text-xs font-bold transition shadow-sm cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.cms_btnAddCategory')}</span>
                </button>
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => handleSaveSingleSection('categories')}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 text-xs font-bold transition shadow-sm cursor-pointer disabled:opacity-50"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>{t('admOpsBExt.cms_btnSaveThisSection')}</span>
                </button>
              </div>
            </div>

            {/* BLOCK 1: BỘ 5 MẪU NGÀNH HÀNG SẴN CÓ (1-CLICK INDUSTRY PRESETS) */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Sparkles className="w-4 h-4 text-amber-500" />
                  <span>{t('admOpsBExt.cms_choosePresetTitle')}</span>
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t('admOpsBExt.cms_currentlySelected')} <strong className="text-indigo-600 dark:text-indigo-400 font-bold uppercase">{selectedPresetId}</strong>
                </span>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
                {INDUSTRY_PRESETS_LIST.map((preset) => {
                  const isSelected = selectedPresetId === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleSelectPreset(preset)}
                      className={`p-3 rounded-xl border text-left transition cursor-pointer flex flex-col justify-between ${
                        isSelected
                          ? 'border-indigo-600 bg-indigo-50 dark:bg-indigo-950/40 ring-2 ring-indigo-500'
                          : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-800 hover:bg-slate-50'
                      }`}
                    >
                      <div>
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xl">{preset.icon}</span>
                          <span className="text-[9px] px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-300 font-semibold truncate">
                            {preset.badge}
                          </span>
                        </div>
                        <div className="font-bold text-xs text-slate-900 dark:text-white mt-1.5 line-clamp-1">
                          {preset.name}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                          {t('admOpsBExt.cms_presetCatCount', { count: preset.categories.length })}
                        </div>
                      </div>

                      <div className="mt-2 pt-2 border-t border-slate-100 dark:border-slate-700/60 text-[10px] font-bold">
                        {isSelected ? (
                          <span className="text-indigo-600 dark:text-indigo-400">{t('admOpsBExt.cms_statusActiveCheck')}</span>
                        ) : (
                          <span className="text-slate-400">{t('admOpsBExt.cms_clickToLoadPreset')}</span>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* BLOCK 2: TIÊU ĐỀ & TỪ KHÓA TÌM KIẾM GỢI Ý */}
            <div className="p-4 rounded-xl bg-slate-50/70 dark:bg-slate-800/40 border border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {t('admOpsBExt.cms_lblHeaderCatTitle')}
                  </label>
                  <input
                    type="text"
                    value={headerCatTitle}
                    onChange={(e) => setHeaderCatTitle(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phHeaderCatTitle')}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {t('admOpsBExt.cms_lblFooterCatTitle')}
                  </label>
                  <input
                    type="text"
                    value={footerCatTitle}
                    onChange={(e) => setFooterCatTitle(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phFooterCatTitle')}
                    className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block mb-1 flex items-center justify-between">
                  <span>{t('admOpsBExt.cms_lblSearchKeywords')}</span>
                  <span className="text-[10px] text-slate-400">{t('admOpsBExt.cms_hintSearchKeywords')}</span>
                </label>
                <input
                  type="text"
                  value={searchKeywordsText}
                  onChange={(e) => setSearchKeywordsText(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phSearchKeywords')}
                  className="w-full rounded-xl border border-slate-200 bg-white p-2.5 text-xs font-medium text-slate-900 focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-800 dark:text-white"
                />
              </div>
            </div>

            {/* BLOCK 3: BẢNG QUẢN LÝ DANH MỤC (SINGLE-SCREEN FIRST, RULE 9) */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-indigo-500" />
                  <span>{t('admOpsBExt.cms_catTreeListTitle', { count: categoriesConfig.categories.length })}</span>
                </span>
                <span className="text-[10px] text-slate-400">
                  {t('admOpsBExt.cms_catTreeListHint')}
                </span>
              </div>

              <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900">
                <table className="table-fixed w-full text-xs text-left">
                  <thead className="bg-slate-100/80 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-bold uppercase text-[10px] border-b border-slate-200 dark:border-slate-800">
                    <tr>
                      <th className="p-2.5 w-[12%] text-center">{t('admOpsBExt.cms_thIcon')}</th>
                      <th className="p-2.5 w-[28%]">{t('admOpsBExt.cms_thCatName')}</th>
                      <th className="p-2.5 w-[22%]">{t('admOpsBExt.cms_thSlug')}</th>
                      <th className="p-2.5 w-[24%]">{t('admOpsBExt.cms_thDescKeywords')}</th>
                      <th className="p-2.5 w-[14%] text-right pr-3">{t('admOpsBExt.cms_thActions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/60">
                    {categoriesConfig.categories.map((cat, idx) => (
                      <tr key={cat.id || idx} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                        <td className="p-2.5 text-center">
                          <span className="text-lg inline-block w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto shadow-xs">
                            {cat.icon || '📦'}
                          </span>
                        </td>
                        <td className="p-2.5">
                          <div className="font-bold text-slate-900 dark:text-white truncate" title={cat.label}>
                            {cat.label}
                          </div>
                          {cat.id === 'all' && (
                            <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400 font-mono font-bold">
                              {t('admOpsBExt.cms_platformDefaultBadge')}
                            </span>
                          )}
                        </td>
                        <td className="p-2.5">
                          <code className="text-[11px] font-mono text-indigo-600 dark:text-indigo-400 bg-indigo-50 dark:bg-indigo-950/40 px-1.5 py-0.5 rounded truncate block" title={cat.id}>
                            {cat.id}
                          </code>
                        </td>
                        <td className="p-2.5">
                          <div className="text-slate-500 dark:text-slate-400 truncate" title={cat.description || (cat.matchKeywords || []).join(', ')}>
                            {cat.description || (cat.matchKeywords || []).join(', ') || '—'}
                          </div>
                        </td>
                        <td className="p-2.5 text-right pr-3">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleOpenEditCategory(cat)}
                              className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-indigo-50 hover:text-indigo-600 dark:hover:bg-indigo-950/60 dark:hover:text-indigo-400 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                              title={t('admOpsBExt.cms_tipEditCat')}
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            {cat.id !== 'all' && (
                              <button
                                type="button"
                                onClick={() => handleDeleteCategory(cat.id)}
                                className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/60 dark:hover:text-rose-400 text-slate-600 dark:text-slate-300 transition cursor-pointer"
                                title={t('admOpsBExt.cms_tipDeleteCat')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* Global Save Button */}
        <div className="sticky bottom-4 z-20 flex items-center justify-between rounded-2xl bg-slate-900/90 backdrop-blur-md p-4 border border-slate-700 shadow-2xl">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <Sparkles className="h-4 w-4 text-amber-400" />
            <span>{t('admOpsBExt.cms_stickySyncNote')}</span>
          </div>

          <button
            type="submit"
            disabled={isSaving}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-purple-600 px-6 py-3 text-xs font-bold text-white shadow-lg hover:opacity-95 cursor-pointer disabled:opacity-50 transition-all active:scale-95"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>{isSaving ? t('admOpsBExt.cms_btnSaving') : t('admOpsBExt.cms_btnSaveAll')}</span>
          </button>
        </div>
      </form>
      )}

      {/* MODAL THÊM / SỬA DANH MỤC HÀNG HÓA */}
      {isCategoryModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
          <div className="relative w-full max-w-md bg-white dark:bg-slate-900 rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden">
            <div className="bg-gradient-to-r from-indigo-600 to-purple-600 text-white p-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="w-5 h-5" />
                <h4 className="font-bold text-sm">
                  {editingCategory ? t('admOpsBExt.cms_modalEditCatTitle') : t('admOpsBExt.cms_modalAddCatTitle')}
                </h4>
              </div>
              <button
                type="button"
                onClick={() => setIsCategoryModalOpen(false)}
                aria-label={t('common.close')}
                className="w-7 h-7 rounded-full bg-black/20 hover:bg-black/30 text-white flex items-center justify-center transition cursor-pointer text-xs"
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleSaveCategoryModal} className="p-5 space-y-4 text-xs">
              <div>
                <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblModalCatName')}
                </label>
                <input
                  type="text"
                  value={catFormLabel}
                  onChange={(e) => setCatFormLabel(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phModalCatName')}
                  required
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.cms_lblModalCatIcon')}
                  </label>
                  <input
                    type="text"
                    value={catFormIcon}
                    onChange={(e) => setCatFormIcon(e.target.value)}
                    placeholder={t('admOpsBExt.cms_phModalCatIcon')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 text-center text-lg"
                  />
                </div>
                <div>
                  <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                    {t('admOpsBExt.cms_lblModalCatSlug')}
                  </label>
                  <input
                    type="text"
                    value={catFormId}
                    onChange={(e) => setCatFormId(e.target.value)}
                    disabled={editingCategory?.id === 'all'}
                    placeholder={t('admOpsBExt.cms_phModalCatSlug')}
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500 disabled:opacity-50 font-mono"
                  />
                </div>
              </div>

              <div>
                <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblModalCatDesc')}
                </label>
                <input
                  type="text"
                  value={catFormDesc}
                  onChange={(e) => setCatFormDesc(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phModalCatDesc')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
              </div>

              <div>
                <label className="font-bold block mb-1 text-slate-700 dark:text-slate-300">
                  {t('admOpsBExt.cms_lblModalCatKw')}
                </label>
                <input
                  type="text"
                  value={catFormKeywords}
                  onChange={(e) => setCatFormKeywords(e.target.value)}
                  placeholder={t('admOpsBExt.cms_phModalCatKw')}
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-1 focus:ring-indigo-500"
                />
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                  {t('admOpsBExt.cms_hintModalCatKw')}
                </p>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => setIsCategoryModalOpen(false)}
                  className="px-4 py-2 rounded-xl text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer"
                >
                  {t('admOpsBExt.cms_btnCancel')}
                </button>
                <button
                  type="submit"
                  className="bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-4 py-2 rounded-xl shadow-sm transition cursor-pointer"
                >
                  {editingCategory ? t('admOpsBExt.cms_btnSaveChanges') : t('admOpsBExt.cms_btnAddToList')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
