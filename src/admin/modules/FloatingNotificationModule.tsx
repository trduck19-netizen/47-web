import React, { useState, useEffect, useRef } from 'react';
import { appConfirm } from '../../utils/appDialog';
import {
  BellRing,
  CheckCircle2,
  Save,
  RotateCcw,
  Sparkles,
  Gift,
  Flame,
  Star,
  Shield,
  Clock,
  Eye,
  Layout,
  ExternalLink,
  Sliders,
  Palette,
  Layers,
  X,
  Smartphone,
  Monitor,
  Link2,
  Zap,
} from 'lucide-react';
import { RichTextRenderer } from '../../components/RichTextRenderer';
import { adminDataService } from '../services/adminDataService';
import { useLanguage } from '../../context/LanguageContext';
import { getStorefrontLocaleTag } from '../../i18n/storefrontMultilangText';
import { formatCore } from '../../utils/textUtils';
import {
  FloatingNotificationConfig,
  DEFAULT_FLOATING_NOTIFICATION,
  MAINTENANCE_FLOATING_NOTIFICATION,
  FloatingNotificationPosition,
  FloatingNotificationFrequency,
  FloatingNotificationTheme,
  FloatingNotificationIconType,
  EventSpotlightType,
  FloatingEventSpotlight,
} from '../../types/floatingNotification';
import type { GiveawayCampaign, StoreProduct, UtilityProduct } from '../../types/game';

interface FloatingNotificationModuleProps {
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

export const FloatingNotificationModule: React.FC<FloatingNotificationModuleProps> = ({ onShowToast }) => {
  const { t, language } = useLanguage();
  const defaultLinkText = t('admGrowthExt.fnDefaultLinkText');
  const [config, setConfig] = useState<FloatingNotificationConfig>(() =>
    adminDataService.getFloatingNotificationConfig()
  );
  const [isSaving, setIsSaving] = useState(false);
  const [previewDevice, setPreviewDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [previewDismissed, setPreviewDismissed] = useState(false);
  const [currentTimeStr, setCurrentTimeStr] = useState<string>('');

  // Link Inserter State
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkText, setLinkText] = useState(() => defaultLinkText);
  const [linkUrl, setLinkUrl] = useState('');
  const messageTextareaRef = useRef<HTMLTextAreaElement>(null);

  const handleInsertLink = () => {
    const text = linkText.trim() || defaultLinkText;
    const url = linkUrl.trim();
    if (!url) {
      onShowToast(t('admGrowthExt.fnUrlRequiredTitle'), t('admGrowthExt.fnUrlRequiredDesc'), 'error');
      return;
    }

    const markdownLink = `[${text}](${url})`;
    const textarea = messageTextareaRef.current;

    if (textarea) {
      const start = textarea.selectionStart || 0;
      const end = textarea.selectionEnd || 0;
      const current = config.message || '';
      const nextMessage = current.substring(0, start) + markdownLink + current.substring(end);
      setConfig({ ...config, message: nextMessage });
      setShowLinkModal(false);
      setLinkUrl('');
      setLinkText(defaultLinkText);
      setTimeout(() => {
        textarea.focus();
        const newPos = start + markdownLink.length;
        textarea.setSelectionRange(newPos, newPos);
      }, 50);
    } else {
      const current = config.message ? `${config.message} ${markdownLink}` : markdownLink;
      setConfig({ ...config, message: current });
      setShowLinkModal(false);
      setLinkUrl('');
      setLinkText(defaultLinkText);
    }

    onShowToast(t('admGrowthExt.fnLinkInsertedTitle'), t('admGrowthExt.fnLinkInsertedDesc', { text, url }), 'success');
  };

  // Live Events from DB for Spotlight
  const [giveaways, setGiveaways] = useState<GiveawayCampaign[]>([]);
  const [storeProducts, setStoreProducts] = useState<StoreProduct[]>([]);
  const [utilities, setUtilities] = useState<UtilityProduct[]>([]);
  const [spotlightTab, setSpotlightTab] = useState<EventSpotlightType>('giveaway');

  // Load real events on mount
  useEffect(() => {
    try {
      setGiveaways(adminDataService.getGiveaways());
      setStoreProducts(adminDataService.getStoreProducts());
      setUtilities(adminDataService.getUtilities());
    } catch (e) {
      console.warn('[FloatingNotificationModule] Error loading live events:', e);
    }
  }, []);

  // Event Spotlight Handlers
  const handleToggleSpotlight = (enabled: boolean) => {
    const currentSp = config.eventSpotlight || {
      enabled: false,
      type: 'giveaway',
      title: t('admGrowthExt.fnSpDefaultTitle'),
      subtitle: t('admGrowthExt.fnSpDefaultSubtitle'),
      badgeText: t('admGrowthExt.fnSpDefaultBadge'),
      ctaText: t('admGrowthExt.fnSpDefaultCta'),
      ctaLink: '#giveaways',
    };
    setConfig({
      ...config,
      eventSpotlight: {
        ...currentSp,
        enabled,
      },
    });
  };

  const handleSelectSpotlightItem = (type: EventSpotlightType, itemId: string) => {
    if (type === 'giveaway') {
      const found = giveaways.find((g) => g.id === itemId);
      if (!found) return;
      const stock = typeof found.remaining_codes === 'number'
        ? found.remaining_codes
        : Array.isArray(found.codes_pool)
        ? found.codes_pool.length
        : 0;

      setConfig({
        ...config,
        eventSpotlight: {
          enabled: true,
          type: 'giveaway',
          targetId: found.id,
          title: found.title,
          subtitle: found.game_name
            ? t('admGrowthExt.fnSpGwSubtitleGame', { game: found.game_name, stock })
            : t('admGrowthExt.fnSpGwSubtitleNoGame', { stock }),
          badgeText: t('admGrowthExt.fnSpDefaultBadge'),
          imageUrl: found.cover_image_url || found.game_icon_url || '',
          remainingCodes: stock,
          ctaText: t('admGrowthExt.fnSpGwCta'),
          ctaLink: `#giveaways?gw=${found.id}`,
        },
      });
      onShowToast(
        t('admGrowthExt.fnToastGwSelectedTitle'),
        t('admGrowthExt.fnToastGwSelectedDesc', { title: found.title }),
        'info'
      );
    } else if (type === 'store_discount') {
      const found = storeProducts.find((p) => p.id === itemId);
      if (!found) return;
      const hasDiscount = found.original_price && found.original_price > found.current_price;
      const percent = hasDiscount
        ? Math.round(((found.original_price - found.current_price) / found.original_price) * 100)
        : found.discount_percent || 0;

      setConfig({
        ...config,
        eventSpotlight: {
          enabled: true,
          type: 'store_discount',
          targetId: found.id,
          title: found.title,
          subtitle: percent > 0
            ? t('admGrowthExt.fnSpStoreSubtitleDiscount', { percent, price: formatCore(found.current_price, language) })
            : t('admGrowthExt.fnSpStoreSubtitleNoDiscount', { price: formatCore(found.current_price, language) }),
          badgeText: percent > 0
            ? t('admGrowthExt.fnSpStoreBadgeDiscount', { percent })
            : t('admGrowthExt.fnSpStoreBadgeFlash'),
          imageUrl: found.cover_image_url || found.game_icon_url || '',
          originalPrice: found.original_price,
          discountPrice: found.current_price,
          ctaText: t('admGrowthExt.fnSpDefaultCta'),
          ctaLink: `#store?product=${found.id}`,
        },
      });
      onShowToast(
        t('admGrowthExt.fnToastStoreSelectedTitle'),
        t('admGrowthExt.fnToastStoreSelectedDesc', { title: found.title }),
        'info'
      );
    } else if (type === 'utility_hot') {
      const found = utilities.find((u) => u.id === itemId);
      if (!found) return;
      const price = found.current_price || 0;

      setConfig({
        ...config,
        eventSpotlight: {
          enabled: true,
          type: 'utility_hot',
          targetId: found.id,
          title: found.title,
          subtitle: t('admGrowthExt.fnSpUtilitySubtitle', { price: formatCore(price, language) }),
          badgeText: t('admGrowthExt.fnSpUtilityBadge'),
          imageUrl: found.cover_image_url || found.icon_url || '',
          ctaText: t('admGrowthExt.fnSpDefaultCta'),
          ctaLink: `#utilities?utility=${found.id}`,
        },
      });
      onShowToast(
        t('admGrowthExt.fnToastUtilitySelectedTitle'),
        t('admGrowthExt.fnToastUtilitySelectedDesc', { name: found.title }),
        'info'
      );
    }
  };

  const handleApplySpotlightToNotification = () => {
    const sp = config.eventSpotlight;
    if (!sp || !sp.title) {
      onShowToast(t('admGrowthExt.fnToastNoEventTitle'), t('admGrowthExt.fnToastNoEventDesc'), 'error');
      return;
    }

    const newTitle = t('admGrowthExt.fnAppliedEventTitle', { title: sp.title });
    const newMsg = sp.subtitle
      ? t('admGrowthExt.fnAppliedEventMsgWithSub', { title: sp.title, subtitle: sp.subtitle })
      : t('admGrowthExt.fnAppliedEventMsg', { title: sp.title });
    const newIcon = sp.type === 'giveaway' ? 'gift' : 'flame';
    const newCta = sp.ctaText || t('admGrowthExt.fnSpDefaultCta');
    const newLink = sp.ctaLink || '#giveaways';

    setConfig({
      ...config,
      title: newTitle,
      message: newMsg,
      iconType: newIcon,
      showCta: true,
      ctaText: newCta,
      ctaLink: newLink,
      ctaTargetBlank: false,
    });

    onShowToast(t('admGrowthExt.fnToastAppliedTitle'), t('admGrowthExt.fnToastAppliedDesc'), 'success');
  };

  const handleUpdateSpotlightField = <K extends keyof FloatingEventSpotlight>(field: K, value: FloatingEventSpotlight[K]) => {
    const currentSp = config.eventSpotlight || {
      enabled: true,
      type: 'giveaway',
      title: '',
      ctaText: t('admGrowthExt.fnSpDefaultCta'),
      ctaLink: '#giveaways',
    };
    setConfig({
      ...config,
      eventSpotlight: {
        ...currentSp,
        [field]: value,
      },
    });
  };

  // Clock ticker for time-of-day comparison
  useEffect(() => {
    const updateTime = () => {
      const now = new Date();
      setCurrentTimeStr(
        now.toLocaleTimeString(getStorefrontLocaleTag(language), { hour: '2-digit', minute: '2-digit', second: '2-digit' })
      );
    };
    updateTime();
    const timer = setInterval(updateTime, 1000);
    return () => clearInterval(timer);
  }, [language]);

  // Listen to remote changes if any
  useEffect(() => {
    const handleUpdate = () => {
      setConfig(adminDataService.getFloatingNotificationConfig());
    };
    window.addEventListener('pine_admin_content_updated', handleUpdate);
    window.addEventListener('pine_floating_notification_updated', handleUpdate);
    return () => {
      window.removeEventListener('pine_admin_content_updated', handleUpdate);
      window.removeEventListener('pine_floating_notification_updated', handleUpdate);
    };
  }, []);

  const handleSave = async () => {
    try {
      setIsSaving(true);
      await adminDataService.saveFloatingNotificationConfig(config);
      // Sync in parallel via standardized D1 endpoint gated by FLOATING_NOTIFICATIONS_MANAGE
      let d1SyncWarning = '';
      try {
        const token =
          localStorage.getItem('pine_auth_token') ||
          sessionStorage.getItem('pine_auth_token') ||
          '';
        const syncKey =
          sessionStorage.getItem('pine_admin_sync_key') ||
          localStorage.getItem('pine_admin_sync_key') ||
          '';
        const headers: Record<string, string> = { 'Content-Type': 'application/json' };
        if (token) headers['Authorization'] = `Bearer ${token}`;
        if (syncKey) headers['X-Sync-Key'] = syncKey;
        const d1Res = await fetch('/api/admin/floating-notification', {
          method: 'PUT',
          headers,
          body: JSON.stringify({ config }),
        });
        if (!d1Res.ok) {
          const errPayload: any = await d1Res.json().catch(() => ({}));
          d1SyncWarning = errPayload?.error || `HTTP ${d1Res.status}`;
          console.warn('[FloatingNotificationModule] D1 sync failed:', d1Res.status, d1SyncWarning);
        }
      } catch (d1Err: any) {
        d1SyncWarning = String(d1Err?.message || d1Err);
        console.warn('[FloatingNotificationModule] D1 sync error:', d1SyncWarning);
      }
      if (d1SyncWarning) {
        onShowToast(
          t('admGrowthExt.fnToastLocalSyncWarnTitle'),
          t('admGrowthExt.fnToastLocalSyncWarnDesc', { warning: d1SyncWarning }),
          'info'
        );
      } else {
        onShowToast(
          t('admGrowthExt.fnToastSaveSuccessTitle'),
          t('admGrowthExt.fnToastSaveSuccessDesc'),
          'success'
        );
      }
    } catch (err: any) {
      onShowToast(t('admGrowthExt.fnToastSaveErrorTitle'), err.message || t('admGrowthExt.fnToastSaveErrorFallback'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  const handleResetToDefault = async () => {
    if (await appConfirm(t('admGrowthExt.fnConfirmReset'), { tone: 'danger' })) {
      setConfig({ ...DEFAULT_FLOATING_NOTIFICATION, updatedAt: new Date().toISOString() });
      setPreviewDismissed(false);
      onShowToast(t('admGrowthExt.fnToastResetTitle'), t('admGrowthExt.fnToastResetDesc'), 'info');
    }
  };

  const handleApplyMaintenancePreset = () => {
    setConfig({ ...MAINTENANCE_FLOATING_NOTIFICATION, updatedAt: new Date().toISOString() });
    setPreviewDismissed(false);
    onShowToast(
      t('admGrowthExt.fnToastMaintenanceTitle'),
      t('admGrowthExt.fnToastMaintenanceDesc'),
      'success'
    );
  };

  // Helper check if currently within scheduled time
  const isCurrentlyInSchedule = () => {
    if (config.scheduleMode === 'all_day') return true;
    const now = new Date();
    const currentMinutes = now.getHours() * 60 + now.getMinutes();

    const [startH, startM] = (config.startTime || '00:00').split(':').map(Number);
    const [endH, endM] = (config.endTime || '23:59').split(':').map(Number);
    const startMinutes = (startH || 0) * 60 + (startM || 0);
    const endMinutes = (endH || 0) * 60 + (endM || 0);

    if (startMinutes <= endMinutes) {
      return currentMinutes >= startMinutes && currentMinutes <= endMinutes;
    }
    // Overnight range (e.g. 22:00 -> 06:00)
    return currentMinutes >= startMinutes || currentMinutes <= endMinutes;
  };

  // Render icon for preview
  const renderIcon = (type: FloatingNotificationIconType, customUrl?: string, className = 'w-6 h-6') => {
    if (type === 'custom' && customUrl) {
      return <img src={customUrl} alt="icon" className={`${className} object-cover rounded-full`} />;
    }
    switch (type) {
      case 'bell':
        return <BellRing className={`${className} text-amber-400`} />;
      case 'flame':
        return <Flame className={`${className} text-rose-500`} />;
      case 'sparkles':
        return <Sparkles className={`${className} text-cyan-400`} />;
      case 'star':
        return <Star className={`${className} text-yellow-400`} />;
      case 'shield':
        return <Shield className={`${className} text-emerald-400`} />;
      case 'gift':
      default:
        return <Gift className={`${className} text-purple-400`} />;
    }
  };

  // Theme styling classes
  const getThemeClasses = (theme: FloatingNotificationTheme) => {
    switch (theme) {
      case 'gold':
        return {
          wrapper: 'bg-gradient-to-br from-amber-950/90 via-zinc-900/95 to-yellow-950/90 border-amber-500/40 shadow-amber-500/20',
          title: 'text-amber-300',
          cta: 'bg-gradient-to-r from-amber-500 to-yellow-500 text-black font-bold hover:brightness-110 shadow-amber-500/30',
          badge: 'bg-amber-500/20 text-amber-300 border-amber-500/40',
        };
      case 'emerald':
        return {
          wrapper: 'bg-gradient-to-br from-emerald-950/90 via-zinc-900/95 to-teal-950/90 border-emerald-500/40 shadow-emerald-500/20',
          title: 'text-emerald-300',
          cta: 'bg-gradient-to-r from-emerald-500 to-teal-500 text-black font-bold hover:brightness-110 shadow-emerald-500/30',
          badge: 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
        };
      case 'crimson':
        return {
          wrapper: 'bg-gradient-to-br from-rose-950/90 via-zinc-900/95 to-red-950/90 border-rose-500/40 shadow-rose-500/20',
          title: 'text-rose-300',
          cta: 'bg-gradient-to-r from-rose-600 to-red-500 text-white font-bold hover:brightness-110 shadow-rose-500/30',
          badge: 'bg-rose-500/20 text-rose-300 border-rose-500/40',
        };
      case 'cyber':
      default:
        return {
          wrapper: 'bg-gradient-to-br from-purple-950/90 via-zinc-900/95 to-cyan-950/90 border-purple-500/40 shadow-purple-500/20',
          title: 'text-cyan-300',
          cta: 'bg-gradient-to-r from-cyan-500 to-purple-600 text-white font-bold hover:brightness-110 shadow-cyan-500/30',
          badge: 'bg-purple-500/20 text-purple-300 border-purple-500/40',
        };
    }
  };

  const themeStyles = getThemeClasses(config.theme);
  const isInSchedule = isCurrentlyInSchedule();

  return (
    <div className="space-y-6 pb-12">
      {/* Header bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-zinc-900/70 p-5 rounded-2xl border border-zinc-800 backdrop-blur-sm">
        <div>
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-400">
              <BellRing className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h1 className="text-xl md:text-2xl font-bold text-white flex items-center gap-2">
                {t('admGrowthExt.fnHeaderTitle')}
                <span className="text-xs px-2.5 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-medium">
                  {t('admGrowthExt.fnClientWidgetBadge')}
                </span>
              </h1>
              <p className="text-xs md:text-sm text-zinc-400 mt-0.5">
                {t('admGrowthExt.fnHeaderSubtitle')}
              </p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={handleResetToDefault}
            className="flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium text-zinc-400 bg-zinc-800/80 hover:bg-zinc-800 hover:text-white border border-zinc-700/60 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            {t('admGrowthExt.fnResetBtn')}
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={isSaving}
            className="flex items-center gap-2 px-5 py-2 rounded-xl text-xs font-semibold text-white bg-gradient-to-r from-purple-600 to-cyan-600 hover:from-purple-500 hover:to-cyan-500 shadow-lg shadow-purple-900/30 transition-all disabled:opacity-50"
          >
            <Save className="w-4 h-4" />
            {isSaving ? t('admGrowthExt.fnSavingBtn') : t('admGrowthExt.fnSaveBtn')}
          </button>
        </div>
      </div>

      {/* Quick Presets Bar */}
      <div className="bg-gradient-to-r from-amber-950/40 via-zinc-900 to-purple-950/40 p-4 rounded-2xl border border-amber-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 shadow-lg shadow-black/40">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/20 text-amber-400 shrink-0">
            <Zap className="w-5 h-5 animate-pulse" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-black uppercase tracking-wider text-amber-400">{t('admGrowthExt.fnPresetsHeading')}</span>
              <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-500/20 text-rose-300 font-bold border border-rose-500/30">{t('admGrowthExt.fnPresetsNewBadge')}</span>
            </div>
            <p className="text-xs text-zinc-300 mt-0.5">
              {t('admGrowthExt.fnPresetsSubtitle')}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleApplyMaintenancePreset}
            className="flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-rose-600 to-amber-600 hover:from-rose-500 hover:to-amber-500 border border-rose-400/40 shadow-md shadow-rose-900/30 transition-all hover:scale-[1.02] cursor-pointer"
          >
            <Shield className="w-4 h-4 text-rose-200" />
            <span>{t('admGrowthExt.fnPresetMaintenanceBtn')}</span>
          </button>

          <button
            type="button"
            onClick={handleResetToDefault}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-zinc-300 bg-zinc-800/80 hover:bg-zinc-700 hover:text-white border border-zinc-700 transition-colors cursor-pointer"
          >
            <Gift className="w-3.5 h-3.5 text-purple-400" />
            <span>{t('admGrowthExt.fnPresetWelcomeBtn')}</span>
          </button>
        </div>
      </div>

      {/* Main Grid: Form Left, Preview Right */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left Column: Form Settings (7 cols) */}
        <div className="lg:col-span-7 space-y-6">
          {/* Card 1: Toggle & Basic Info */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400">
                  <Sliders className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{t('admGrowthExt.fnCard1Title')}</h3>
                  <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCard1Subtitle')}</p>
                </div>
              </div>

              {/* Master Toggle */}
              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enabled}
                  onChange={(e) => {
                    setConfig({ ...config, enabled: e.target.checked });
                    setPreviewDismissed(false);
                  }}
                  className="sr-only peer"
                />
                <div className="w-11 h-6 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-gradient-to-r peer-checked:from-purple-600 peer-checked:to-cyan-500"></div>
                <span className="ml-3 text-xs font-semibold text-zinc-300">
                  {config.enabled ? t('admGrowthExt.fnStatusOn') : t('admGrowthExt.fnStatusOff')}
                </span>
              </label>
            </div>

            {/* Title Input (VI & EN) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  {t('admGrowthExt.fnTitleViLabel')} <span className="text-rose-400">*</span>
                </label>
                <input
                  type="text"
                  value={config.title}
                  onChange={(e) => setConfig({ ...config, title: e.target.value })}
                  placeholder={t('admGrowthExt.fnTitleViPlaceholder')}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-violet-500 transition-colors"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  {t('admGrowthExt.fnTitleEnLabel')}
                </label>
                <input
                  type="text"
                  value={config.title_en || ''}
                  onChange={(e) => setConfig({ ...config, title_en: e.target.value })}
                  placeholder={t('admGrowthExt.fnTitleEnPlaceholder')}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-violet-500 transition-colors"
                />
              </div>
            </div>

            {/* Message Body with Link Inserter */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-zinc-300">
                  {t('admGrowthExt.fnMsgLabel')}
                </label>
                <button
                  type="button"
                  onClick={() => {
                    const textarea = messageTextareaRef.current;
                    if (textarea && textarea.selectionStart !== textarea.selectionEnd) {
                      const selected = textarea.value.substring(textarea.selectionStart, textarea.selectionEnd);
                      if (selected.trim()) setLinkText(selected.trim());
                    }
                    setShowLinkModal(!showLinkModal);
                  }}
                  className="flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold bg-cyan-500/15 text-cyan-300 hover:bg-cyan-500/25 border border-cyan-500/30 transition-all cursor-pointer shadow-xs active:scale-95"
                  title={t('admGrowthExt.fnInsertLinkTitleAttr')}
                >
                  <Link2 className="w-3.5 h-3.5" />
                  <span>{t('admGrowthExt.fnInsertLinkBtn')}</span>
                </button>
              </div>

              {/* Inline Link Inserter Panel */}
              {showLinkModal && (
                <div className="mb-3 p-3.5 rounded-xl bg-zinc-950 border border-cyan-500/40 shadow-xl space-y-3 animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-center justify-between text-xs font-bold text-cyan-300">
                    <span className="flex items-center gap-1.5">
                      <Link2 className="w-4 h-4 text-cyan-400" />
                      {t('admGrowthExt.fnLinkModalHeading')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowLinkModal(false)}
                      className="text-zinc-400 hover:text-white p-0.5 rounded"
                      title={t('admGrowthExt.fnCloseDialogTitle')}
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                        {t('admGrowthExt.fnLinkTextLabel')}
                      </label>
                      <input
                        type="text"
                        value={linkText}
                        onChange={(e) => setLinkText(e.target.value)}
                        placeholder={t('admGrowthExt.fnLinkTextPlaceholder')}
                        className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-400"
                      />
                    </div>

                    <div>
                      <label className="block text-[11px] font-medium text-zinc-400 mb-1">
                        {t('admGrowthExt.fnLinkUrlLabel')} <span className="text-rose-400">*</span>
                      </label>
                      <input
                        type="text"
                        value={linkUrl}
                        onChange={(e) => setLinkUrl(e.target.value)}
                        placeholder={t('admGrowthExt.fnLinkUrlPlaceholder')}
                        className="w-full bg-zinc-900 border border-zinc-700/80 rounded-lg px-3 py-1.5 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-400"
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                            e.preventDefault();
                            handleInsertLink();
                          }
                        }}
                      />
                    </div>
                  </div>

                  {/* Quick Preset Links */}
                  <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                    <span className="text-[10px] text-zinc-500">{t('admGrowthExt.fnQuickLinksLabel')}</span>
                    {[
                      { label: t('admGrowthExt.fnQuickLinkStore'), url: '/store' },
                      { label: t('admGrowthExt.fnQuickLinkGiveaways'), url: '/giveaways' },
                      { label: t('admGrowthExt.fnQuickLinkNews'), url: '/news' },
                      { label: t('admGrowthExt.fnQuickLinkUtilities'), url: '/utilities' },
                    ].map((preset) => (
                      <button
                        key={preset.url}
                        type="button"
                        onClick={() => {
                          setLinkUrl(preset.url);
                          if (!linkText || linkText === defaultLinkText) setLinkText(preset.label);
                        }}
                        className="text-[10px] px-2 py-0.5 rounded-md bg-zinc-800 text-zinc-300 hover:text-white hover:bg-zinc-700 border border-zinc-700 transition-colors"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center justify-end gap-2 pt-1 border-t border-zinc-800/80">
                    <button
                      type="button"
                      onClick={() => setShowLinkModal(false)}
                      className="px-3 py-1.5 rounded-lg text-xs text-zinc-400 hover:text-white bg-zinc-900 border border-zinc-800"
                    >
                      {t('admGrowthExt.fnCancelBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={handleInsertLink}
                      className="px-4 py-1.5 rounded-lg text-xs font-bold text-white bg-gradient-to-r from-cyan-600 to-purple-600 hover:from-cyan-500 hover:to-purple-500 shadow-md shadow-cyan-900/30 transition-all active:scale-95 flex items-center gap-1.5"
                    >
                      <span>{t('admGrowthExt.fnInsertIntoContentBtn')}</span>
                    </button>
                  </div>
                </div>
              )}

              <textarea
                ref={messageTextareaRef}
                rows={3}
                value={config.message}
                onChange={(e) => setConfig({ ...config, message: e.target.value })}
                placeholder={t('admGrowthExt.fnMsgPlaceholder')}
                className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2.5 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500 transition-colors"
              />

              <div className="flex items-center justify-between text-[11px] text-zinc-500 mt-1.5 flex-wrap gap-2">
                <span>
                  {t('admGrowthExt.fnCharCountLabel', { count: config.message.length })}<code className="text-cyan-400 font-mono">{t('admGrowthExt.fnLinkSyntaxSample')}</code>
                </span>
                {config.message.includes('](') && (
                  <span className="text-emerald-400 font-medium inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400" /> {t('admGrowthExt.fnLinkDetectedBadge')}
                  </span>
                )}
              </div>

              {/* Live Link Preview in Admin */}
              {config.message.includes('](') && (
                <div className="mt-2.5 p-2.5 rounded-xl bg-zinc-950/80 border border-cyan-500/30 text-xs text-zinc-300">
                  <span className="text-[10px] font-bold text-cyan-400 uppercase tracking-wider block mb-1">
                    {t('admGrowthExt.fnLinkPreviewHeading')}
                  </span>
                  <RichTextRenderer content={config.message} />
                </div>
              )}

              {/* English Message Body */}
              <div className="mt-3">
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">
                  {t('admGrowthExt.fnMsgEnLabel')}
                </label>
                <textarea
                  rows={2}
                  value={config.message_en || ''}
                  onChange={(e) => setConfig({ ...config, message_en: e.target.value })}
                  placeholder={t('admGrowthExt.fnMsgEnPlaceholder')}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3.5 py-2 text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-violet-500 transition-colors"
                />
              </div>
            </div>

            {/* Icon Picker */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-2">{t('admGrowthExt.fnIconPickerLabel')}</label>
              <div className="grid grid-cols-4 sm:grid-cols-7 gap-2">
                {[
                  { id: 'gift', label: t('admGrowthExt.fnIconGift'), icon: Gift },
                  { id: 'bell', label: t('admGrowthExt.fnIconBell'), icon: BellRing },
                  { id: 'flame', label: t('admGrowthExt.fnIconFlame'), icon: Flame },
                  { id: 'sparkles', label: t('admGrowthExt.fnIconSparkles'), icon: Sparkles },
                  { id: 'star', label: t('admGrowthExt.fnIconStar'), icon: Star },
                  { id: 'shield', label: t('admGrowthExt.fnIconShield'), icon: Shield },
                  { id: 'custom', label: t('admGrowthExt.fnIconCustom'), icon: Palette },
                ].map((item) => {
                  const IconComp = item.icon;
                  const isSelected = config.iconType === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setConfig({ ...config, iconType: item.id as FloatingNotificationIconType })}
                      className={`flex flex-col items-center justify-center p-2.5 rounded-xl border transition-all ${
                        isSelected
                          ? 'bg-purple-500/20 border-purple-500 text-purple-300 shadow-sm shadow-purple-500/20'
                          : 'bg-zinc-950/60 border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-white'
                      }`}
                    >
                      <IconComp className="w-5 h-5 mb-1" />
                      <span className="text-[10px] font-medium">{item.label}</span>
                    </button>
                  );
                })}
              </div>

              {config.iconType === 'custom' && (
                <div className="mt-3">
                  <label className="block text-[11px] text-zinc-400 mb-1">{t('admGrowthExt.fnCustomIconUrlLabel')}</label>
                  <input
                    type="text"
                    value={config.customIconUrl || ''}
                    onChange={(e) => setConfig({ ...config, customIconUrl: e.target.value })}
                    placeholder={t('admGrowthExt.fnCustomIconUrlPlaceholder')}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white placeholder-zinc-500 focus:outline-none focus:border-cyan-500"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Card: Attach Live Event (Event Spotlight) */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                  <Zap className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <span>{t('admGrowthExt.fnCardSpotlightTitle')}</span>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium">
                      {t('admGrowthExt.fnCardSpotlightBadge')}
                    </span>
                  </h3>
                  <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCardSpotlightSubtitle')}</p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(config.eventSpotlight?.enabled)}
                  onChange={(e) => handleToggleSpotlight(e.target.checked)}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-amber-500"></div>
                <span className="ml-2.5 text-xs text-zinc-300">
                  {config.eventSpotlight?.enabled ? t('admGrowthExt.fnStatusOn') : t('admGrowthExt.fnStatusOff')}
                </span>
              </label>
            </div>

            {config.eventSpotlight?.enabled && (
              <div className="space-y-4 animate-in fade-in duration-200">
                {/* Event source selection tabs */}
                <div className="flex flex-wrap items-center gap-2 p-1 rounded-xl bg-zinc-950 border border-zinc-800">
                  {(
                    [
                      { id: 'giveaway', label: t('admGrowthExt.fnTabGiveaway'), count: giveaways.length },
                      { id: 'store_discount', label: t('admGrowthExt.fnTabStoreDiscount'), count: storeProducts.length },
                      { id: 'utility_hot', label: t('admGrowthExt.fnTabUtilityHot'), count: utilities.length },
                      { id: 'custom', label: t('admGrowthExt.fnTabCustom') },
                    ] satisfies Array<{ id: EventSpotlightType; label: string; count?: number }>
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSpotlightTab(tab.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                        spotlightTab === tab.id
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40 shadow-sm'
                          : 'text-zinc-400 hover:text-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                {/* Live events dropdown selector */}
                {spotlightTab === 'giveaway' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-300">
                      {t('admGrowthExt.fnSelectGwLabel')}
                    </label>
                    <select
                      value={config.eventSpotlight?.targetId || ''}
                      onChange={(e) => handleSelectSpotlightItem('giveaway', e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="">{t('admGrowthExt.fnSelectGwPlaceholder')}</option>
                      {giveaways.map((gw) => {
                        const stock = typeof gw.remaining_codes === 'number'
                          ? gw.remaining_codes
                          : Array.isArray(gw.codes_pool)
                          ? gw.codes_pool.length
                          : 0;
                        return (
                          <option key={gw.id} value={gw.id}>
                            {gw.title} {gw.game_name ? `(${gw.game_name})` : ''} - {t('admGrowthExt.fnGwStockSuffix', { stock })}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {spotlightTab === 'store_discount' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-300">
                      {t('admGrowthExt.fnSelectStoreLabel')}
                    </label>
                    <select
                      value={config.eventSpotlight?.targetId || ''}
                      onChange={(e) => handleSelectSpotlightItem('store_discount', e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="">{t('admGrowthExt.fnSelectStorePlaceholder')}</option>
                      {storeProducts.map((sp) => {
                        const hasDiscount = sp.original_price && sp.original_price > sp.current_price;
                        return (
                          <option key={sp.id} value={sp.id}>
                            {sp.title} - {formatCore(sp.current_price, language)} {hasDiscount ? t('admGrowthExt.fnStoreOriginalPrice', { price: formatCore(sp.original_price, language) }) : ''}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                )}

                {spotlightTab === 'utility_hot' && (
                  <div className="space-y-2">
                    <label className="block text-xs font-semibold text-zinc-300">
                      {t('admGrowthExt.fnSelectUtilityLabel')}
                    </label>
                    <select
                      value={config.eventSpotlight?.targetId || ''}
                      onChange={(e) => handleSelectSpotlightItem('utility_hot', e.target.value)}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none focus:border-amber-500"
                    >
                      <option value="">{t('admGrowthExt.fnSelectUtilityPlaceholder')}</option>
                      {utilities.map((ut) => (
                        <option key={ut.id} value={ut.id}>
                          {ut.title} - {formatCore(ut.current_price || 0, language)}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {/* Quick Preview Card & Auto-Fill Notification Button */}
                {config.eventSpotlight?.title && (
                  <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      {config.eventSpotlight.imageUrl ? (
                        <img
                          src={config.eventSpotlight.imageUrl}
                          alt="event"
                          className="w-10 h-10 rounded-lg object-cover border border-amber-500/40 shrink-0"
                          onError={(e) => { e.currentTarget.style.display = 'none'; }}
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg bg-black/40 border border-amber-500/40 flex items-center justify-center shrink-0">
                          <Gift className="w-5 h-5 text-amber-400" />
                        </div>
                      )}
                      <div className="min-w-0">
                        <span className="text-[10px] font-bold text-amber-400 uppercase tracking-wider block">
                          {config.eventSpotlight.badgeText || t('admGrowthExt.fnSpDefaultBadgePlain')}
                        </span>
                        <h4 className="text-xs font-bold text-white truncate">
                          {config.eventSpotlight.title}
                        </h4>
                        <p className="text-[11px] text-zinc-300 truncate">
                          {config.eventSpotlight.subtitle}
                        </p>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleApplySpotlightToNotification}
                      className="flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-zinc-950 font-bold text-xs shadow-md transition-transform active:scale-95 shrink-0 cursor-pointer"
                      title={t('admGrowthExt.fnApplySpotlightTitleAttr')}
                    >
                      <Sparkles className="w-3.5 h-3.5" />
                      <span>{t('admGrowthExt.fnApplySpotlightBtn')}</span>
                    </button>
                  </div>
                )}

                {/* Customize event detail fields */}
                <div className="pt-3 border-t border-zinc-800 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      {t('admGrowthExt.fnSpFieldTitleLabel')}
                    </label>
                    <input
                      type="text"
                      value={config.eventSpotlight?.title || ''}
                      onChange={(e) => handleUpdateSpotlightField('title', e.target.value)}
                      placeholder={t('admGrowthExt.fnSpFieldTitlePlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      {t('admGrowthExt.fnSpFieldSubtitleLabel')}
                    </label>
                    <input
                      type="text"
                      value={config.eventSpotlight?.subtitle || ''}
                      onChange={(e) => handleUpdateSpotlightField('subtitle', e.target.value)}
                      placeholder={t('admGrowthExt.fnSpFieldSubtitlePlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      {t('admGrowthExt.fnSpFieldBadgeLabel')}
                    </label>
                    <input
                      type="text"
                      value={config.eventSpotlight?.badgeText || t('admGrowthExt.fnSpDefaultBadge')}
                      onChange={(e) => handleUpdateSpotlightField('badgeText', e.target.value)}
                      placeholder={t('admGrowthExt.fnSpFieldBadgePlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      {t('admGrowthExt.fnSpFieldCtaLabel')}
                    </label>
                    <input
                      type="text"
                      value={config.eventSpotlight?.ctaText || t('admGrowthExt.fnSpDefaultCta')}
                      onChange={(e) => handleUpdateSpotlightField('ctaText', e.target.value)}
                      placeholder={t('admGrowthExt.fnSpFieldCtaPlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-zinc-300 mb-1">
                      {t('admGrowthExt.fnSpFieldLinkLabel')}
                    </label>
                    <input
                      type="text"
                      value={config.eventSpotlight?.ctaLink || '#giveaways'}
                      onChange={(e) => handleUpdateSpotlightField('ctaLink', e.target.value)}
                      placeholder={t('admGrowthExt.fnSpFieldLinkPlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-amber-500"
                    />
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Card 2: Display Position */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-800">
              <div className="p-2 rounded-lg bg-purple-500/10 text-purple-400">
                <Layout className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{t('admGrowthExt.fnCardPositionTitle')}</h3>
                <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCardPositionSubtitle')}</p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {[
                {
                  id: 'bottom_right',
                  title: t('admGrowthExt.fnPosBottomRightTitle'),
                  desc: t('admGrowthExt.fnPosBottomRightDesc'),
                  badge: t('admGrowthExt.fnPosRecommendedBadge'),
                },
                {
                  id: 'center_modal',
                  title: t('admGrowthExt.fnPosCenterModalTitle'),
                  desc: t('admGrowthExt.fnPosCenterModalDesc'),
                  badge: t('admGrowthExt.fnPosMostVisibleBadge'),
                },
                {
                  id: 'bottom_left',
                  title: t('admGrowthExt.fnPosBottomLeftTitle'),
                  desc: t('admGrowthExt.fnPosBottomLeftDesc'),
                  badge: '',
                },
                {
                  id: 'top_bar',
                  title: t('admGrowthExt.fnPosTopBarTitle'),
                  desc: t('admGrowthExt.fnPosTopBarDesc'),
                  badge: '',
                },
                {
                  id: 'bottom_bar',
                  title: t('admGrowthExt.fnPosBottomBarTitle'),
                  desc: t('admGrowthExt.fnPosBottomBarDesc'),
                  badge: '',
                },
              ].map((pos) => {
                const isSelected = config.position === pos.id;
                return (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => {
                      setConfig({ ...config, position: pos.id as FloatingNotificationPosition });
                      setPreviewDismissed(false);
                    }}
                    className={`text-left p-3.5 rounded-xl border transition-all ${
                      isSelected
                        ? 'bg-purple-950/40 border-purple-500 ring-1 ring-purple-500/50 shadow-md shadow-purple-950/50'
                        : 'bg-zinc-950/60 border-zinc-800 hover:border-zinc-700'
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1">
                      <span className={`text-xs font-bold ${isSelected ? 'text-purple-300' : 'text-white'}`}>
                        {pos.title}
                      </span>
                      {pos.badge && (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/10 text-cyan-400 border border-cyan-500/30">
                          {pos.badge}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-zinc-400 leading-relaxed">{pos.desc}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Card 3: Daily Time Scheduling */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-500/10 text-amber-400">
                  <Clock className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{t('admGrowthExt.fnCardScheduleTitle')}</h3>
                  <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCardScheduleSubtitle')}</p>
                </div>
              </div>

              {/* Status indicator */}
              <div className="flex items-center gap-2 px-3 py-1 rounded-full bg-zinc-950 border border-zinc-800 text-xs">
                <span className="text-zinc-400">{t('admGrowthExt.fnCurrentTimeLabel')}</span>
                <span className="font-mono text-cyan-400 font-semibold">{currentTimeStr || '--:--'}</span>
                <span
                  className={`w-2 h-2 rounded-full ${
                    isInSchedule ? 'bg-emerald-400 shadow-sm shadow-emerald-400/50' : 'bg-zinc-500'
                  }`}
                />
              </div>
            </div>

            {/* Mode selection */}
            <div className="grid grid-cols-2 gap-3">
              <label
                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                  config.scheduleMode === 'all_day'
                    ? 'bg-purple-950/40 border-purple-500 text-white'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <input
                  type="radio"
                  name="scheduleMode"
                  checked={config.scheduleMode === 'all_day'}
                  onChange={() => setConfig({ ...config, scheduleMode: 'all_day' })}
                  className="text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <div className="text-xs font-semibold">{t('admGrowthExt.fnScheduleAllDayTitle')}</div>
                  <div className="text-[11px] text-zinc-400">{t('admGrowthExt.fnScheduleAllDayDesc')}</div>
                </div>
              </label>

              <label
                className={`flex items-center gap-3 p-3 rounded-xl border cursor-pointer transition-all ${
                  config.scheduleMode === 'time_range'
                    ? 'bg-purple-950/40 border-purple-500 text-white'
                    : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                }`}
              >
                <input
                  type="radio"
                  name="scheduleMode"
                  checked={config.scheduleMode === 'time_range'}
                  onChange={() => setConfig({ ...config, scheduleMode: 'time_range' })}
                  className="text-purple-600 focus:ring-purple-500"
                />
                <div>
                  <div className="text-xs font-semibold">{t('admGrowthExt.fnScheduleTimeRangeTitle')}</div>
                  <div className="text-[11px] text-zinc-400">{t('admGrowthExt.fnScheduleTimeRangeDesc')}</div>
                </div>
              </label>
            </div>

            {config.scheduleMode === 'time_range' && (
              <div className="grid grid-cols-2 gap-4 p-4 rounded-xl bg-zinc-950 border border-zinc-800/80">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('admGrowthExt.fnStartTimeLabel')}</label>
                  <input
                    type="time"
                    value={config.startTime}
                    onChange={(e) => setConfig({ ...config, startTime: e.target.value })}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">{t('admGrowthExt.fnStartTimeHint')}</p>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('admGrowthExt.fnEndTimeLabel')}</label>
                  <input
                    type="time"
                    value={config.endTime}
                    onChange={(e) => setConfig({ ...config, endTime: e.target.value })}
                    className="w-full bg-zinc-900 border border-zinc-700 rounded-lg px-3 py-2 text-sm text-white focus:outline-none focus:border-cyan-500"
                  />
                  <p className="text-[10px] text-zinc-500 mt-1">{t('admGrowthExt.fnEndTimeHint')}</p>
                </div>
              </div>
            )}
          </div>

          {/* Card 4: Call-to-Action (CTA) Button */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-400">
                  <ExternalLink className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-semibold text-white">{t('admGrowthExt.fnCardCtaTitle')}</h3>
                  <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCardCtaSubtitle')}</p>
                </div>
              </div>

              <label className="relative inline-flex items-center cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.showCta}
                  onChange={(e) => setConfig({ ...config, showCta: e.target.checked })}
                  className="sr-only peer"
                />
                <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-emerald-500"></div>
                <span className="ml-2.5 text-xs text-zinc-300">{config.showCta ? t('admGrowthExt.fnShowCtaOn') : t('admGrowthExt.fnShowCtaOff')}</span>
              </label>
            </div>

            {config.showCta && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('admGrowthExt.fnCtaTextViLabel')}</label>
                  <input
                    type="text"
                    value={config.ctaText}
                    onChange={(e) => setConfig({ ...config, ctaText: e.target.value })}
                    placeholder={t('admGrowthExt.fnCtaTextViPlaceholder')}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('admGrowthExt.fnCtaTextEnLabel')}</label>
                  <input
                    type="text"
                    value={config.ctaText_en || ''}
                    onChange={(e) => setConfig({ ...config, ctaText_en: e.target.value })}
                    placeholder={t('admGrowthExt.fnCtaTextEnPlaceholder')}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-semibold text-zinc-300 mb-1">{t('admGrowthExt.fnCtaLinkLabel')}</label>
                  <input
                    type="text"
                    value={config.ctaLink}
                    onChange={(e) => setConfig({ ...config, ctaLink: e.target.value })}
                    placeholder={t('admGrowthExt.fnCtaLinkPlaceholder')}
                    className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-violet-500"
                  />
                </div>
                <div className="sm:col-span-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    id="targetBlank"
                    checked={config.ctaTargetBlank}
                    onChange={(e) => setConfig({ ...config, ctaTargetBlank: e.target.checked })}
                    className="rounded bg-zinc-900 border-zinc-700 text-purple-600 focus:ring-purple-500"
                  />
                  <label htmlFor="targetBlank" className="text-xs text-zinc-400 cursor-pointer">
                    {t('admGrowthExt.fnOpenNewTabLabel')}
                  </label>
                </div>
              </div>
            )}

            {/* Secondary Button / Dismiss settings */}
            <div className="pt-3 border-t border-zinc-800/80 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-zinc-300">{t('admGrowthExt.fnSecondaryBtnToggleLabel')}</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input
                    type="checkbox"
                    checked={config.showSecondaryButton}
                    onChange={(e) => setConfig({ ...config, showSecondaryButton: e.target.checked })}
                    className="sr-only peer"
                  />
                  <div className="w-9 h-5 bg-zinc-800 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-4 after:w-4 after:transition-all peer-checked:bg-purple-500"></div>
                </label>
              </div>

              {config.showSecondaryButton && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">{t('admGrowthExt.fnSecondaryBtnViLabel')}</label>
                    <input
                      type="text"
                      value={config.secondaryButtonText}
                      onChange={(e) => setConfig({ ...config, secondaryButtonText: e.target.value })}
                      placeholder={t('admGrowthExt.fnSecondaryBtnViPlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-zinc-400 mb-1">{t('admGrowthExt.fnSecondaryBtnEnLabel')}</label>
                    <input
                      type="text"
                      value={config.secondaryButtonText_en || ''}
                      onChange={(e) => setConfig({ ...config, secondaryButtonText_en: e.target.value })}
                      placeholder={t('admGrowthExt.fnSecondaryBtnEnPlaceholder')}
                      className="w-full bg-zinc-950 border border-zinc-800 rounded-lg px-3 py-1.5 text-xs text-white focus:outline-none focus:border-violet-500"
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="showDoNotShowAgain"
                  checked={config.showDoNotShowAgain}
                  onChange={(e) => setConfig({ ...config, showDoNotShowAgain: e.target.checked })}
                  className="rounded bg-zinc-900 border-zinc-700 text-purple-600 focus:ring-purple-500"
                />
                <label htmlFor="showDoNotShowAgain" className="text-xs text-zinc-400 cursor-pointer">
                  {t('admGrowthExt.fnDoNotShowAgainTogglePrefix')}<em>{t('admGrowthExt.fnDoNotShowAgainToggleQuote')}</em>
                </label>
              </div>
            </div>
          </div>

          {/* Card 5: Frequency & Experience (Advanced) */}
          <div className="bg-zinc-900/80 rounded-2xl border border-zinc-800 p-5 space-y-4">
            <div className="flex items-center gap-2.5 pb-3 border-b border-zinc-800">
              <div className="p-2 rounded-lg bg-pink-500/10 text-pink-400">
                <Layers className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-sm font-semibold text-white">{t('admGrowthExt.fnCardFreqTitle')}</h3>
                <p className="text-xs text-zinc-400">{t('admGrowthExt.fnCardFreqSubtitle')}</p>
              </div>
            </div>

            {/* Frequency */}
            <div>
              <label className="block text-xs font-semibold text-zinc-300 mb-2">{t('admGrowthExt.fnFreqLabel')}</label>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  { id: 'once_session', label: t('admGrowthExt.fnFreqOnceSessionLabel'), desc: t('admGrowthExt.fnFreqOnceSessionDesc') },
                  { id: 'once_day', label: t('admGrowthExt.fnFreqOnceDayLabel'), desc: t('admGrowthExt.fnFreqOnceDayDesc') },
                  { id: 'always', label: t('admGrowthExt.fnFreqAlwaysLabel'), desc: t('admGrowthExt.fnFreqAlwaysDesc') },
                ].map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setConfig({ ...config, frequency: item.id as FloatingNotificationFrequency })}
                    className={`p-3 rounded-xl border text-left transition-all ${
                      config.frequency === item.id
                        ? 'bg-purple-950/40 border-purple-500 text-purple-300'
                        : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                    }`}
                  >
                    <div className="text-xs font-bold">{item.label}</div>
                    <div className="text-[10px] text-zinc-500 mt-0.5">{item.desc}</div>
                  </button>
                ))}
              </div>
            </div>

            {/* Delay & Dismiss */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('admGrowthExt.fnDelayLabel')}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="10"
                    step="1"
                    value={config.delaySeconds}
                    onChange={(e) => setConfig({ ...config, delaySeconds: Number(e.target.value) })}
                    className="w-full accent-cyan-500"
                  />
                  <span className="text-xs font-mono font-bold text-cyan-400 min-w-[2.5rem]">
                    {config.delaySeconds}s
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-1">{t('admGrowthExt.fnDelayHint', { seconds: config.delaySeconds })}</p>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1">
                  {t('admGrowthExt.fnAutoDismissLabel')}
                </label>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min="0"
                    max="30"
                    step="5"
                    value={config.autoDismissSeconds}
                    onChange={(e) => setConfig({ ...config, autoDismissSeconds: Number(e.target.value) })}
                    className="w-full accent-purple-500"
                  />
                  <span className="text-xs font-mono font-bold text-purple-400 min-w-[3rem]">
                    {config.autoDismissSeconds === 0 ? t('admGrowthExt.fnAutoDismissNone') : `${config.autoDismissSeconds}s`}
                  </span>
                </div>
                <p className="text-[10px] text-zinc-500 mt-1">
                  {config.autoDismissSeconds === 0
                    ? t('admGrowthExt.fnAutoDismissManualHint')
                    : t('admGrowthExt.fnAutoDismissAutoHint', { seconds: config.autoDismissSeconds })}
                </p>
              </div>
            </div>

            {/* Theme & Page Targeting */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">{t('admGrowthExt.fnThemeLabel')}</label>
                <div className="grid grid-cols-2 gap-2">
                  {[
                    { id: 'cyber', label: t('admGrowthExt.fnThemeCyber'), color: 'from-purple-500 to-cyan-500' },
                    { id: 'gold', label: t('admGrowthExt.fnThemeGold'), color: 'from-amber-400 to-yellow-600' },
                    { id: 'emerald', label: t('admGrowthExt.fnThemeEmerald'), color: 'from-emerald-400 to-teal-500' },
                    { id: 'crimson', label: t('admGrowthExt.fnThemeCrimson'), color: 'from-rose-500 to-red-600' },
                  ].map((themeOpt) => (
                    <button
                      key={themeOpt.id}
                      type="button"
                      onClick={() => setConfig({ ...config, theme: themeOpt.id as FloatingNotificationTheme })}
                      className={`flex items-center gap-2 p-2 rounded-lg border text-left transition-all ${
                        config.theme === themeOpt.id
                          ? 'bg-zinc-800 border-white/40 text-white'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-400 hover:text-white'
                      }`}
                    >
                      <span className={`w-3 h-3 rounded-full bg-gradient-to-br ${themeOpt.color}`} />
                      <span className="text-xs font-medium">{themeOpt.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-1.5">{t('admGrowthExt.fnTargetPagesLabel')}</label>
                <select
                  value={config.targetPages}
                  onChange={(e) => setConfig({ ...config, targetPages: e.target.value as 'all' | 'home_only' })}
                  className="w-full bg-zinc-950 border border-zinc-800 rounded-xl px-3 py-2 text-xs text-white focus:outline-none focus:border-cyan-500"
                >
                  <option value="all">{t('admGrowthExt.fnTargetPagesAll')}</option>
                  <option value="home_only">{t('admGrowthExt.fnTargetPagesHome')}</option>
                </select>
              </div>
            </div>
          </div>
        </div>

        {/* Right Column: Interactive Live Preview (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          <div className="sticky top-6">
            <div className="bg-zinc-900/90 rounded-2xl border border-zinc-800 p-5 space-y-4 shadow-xl">
              <div className="flex items-center justify-between pb-3 border-b border-zinc-800">
                <div className="flex items-center gap-2">
                  <Eye className="w-4 h-4 text-cyan-400" />
                  <span className="text-sm font-bold text-white">{t('admGrowthExt.fnPreviewTitle')}</span>
                </div>

                <div className="flex items-center gap-1.5 bg-zinc-950 p-1 rounded-xl border border-zinc-800">
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('desktop')}
                    className={`p-1.5 rounded-lg text-xs transition-colors ${
                      previewDevice === 'desktop' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                    title={t('admGrowthExt.fnPreviewDesktopTitle')}
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setPreviewDevice('mobile')}
                    className={`p-1.5 rounded-lg text-xs transition-colors ${
                      previewDevice === 'mobile' ? 'bg-zinc-800 text-white' : 'text-zinc-500 hover:text-zinc-300'
                    }`}
                    title={t('admGrowthExt.fnPreviewMobileTitle')}
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Status info */}
              <div className="flex items-center justify-between text-xs px-3 py-2 rounded-xl bg-zinc-950 border border-zinc-800/80">
                <div className="flex items-center gap-2">
                  <span
                    className={`w-2 h-2 rounded-full ${
                      config.enabled ? 'bg-emerald-400 animate-ping' : 'bg-rose-500'
                    }`}
                  />
                  <span className="text-zinc-300 font-medium">
                    {config.enabled ? t('admGrowthExt.fnPreviewStatusActive') : t('admGrowthExt.fnPreviewStatusPaused')}
                  </span>
                </div>
                {previewDismissed && (
                  <button
                    type="button"
                    onClick={() => setPreviewDismissed(false)}
                    className="text-cyan-400 hover:underline flex items-center gap-1 text-[11px]"
                  >
                    <RotateCcw className="w-3 h-3" /> {t('admGrowthExt.fnPreviewShowAgainBtn')}
                  </button>
                )}
              </div>

              {/* Mockup Canvas Screen */}
              <div
                className={`relative mx-auto bg-zinc-950 border border-zinc-800 rounded-2xl overflow-hidden transition-all duration-300 flex flex-col justify-between ${
                  previewDevice === 'mobile' ? 'w-full max-w-[280px] h-[480px]' : 'w-full h-[440px]'
                }`}
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 50% 50%, rgba(139, 92, 246, 0.08) 0%, rgba(0, 0, 0, 0.95) 100%)',
                }}
              >
                {/* Mock Website Header */}
                <div className="h-9 bg-zinc-900/90 border-b border-zinc-800/80 px-3 flex items-center justify-between text-[10px] text-zinc-400">
                  <div className="flex items-center gap-1.5 font-bold text-white">
                    <span className="w-2 h-2 rounded-full bg-cyan-400" />
                    Pine Mall Store
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="text-zinc-500">{t('admGrowthExt.fnMockGiftcode')}</span>
                    <span className="text-zinc-500">{t('admGrowthExt.fnMockTopup')}</span>
                  </div>
                </div>

                {/* Mock Web Content */}
                <div className="flex-1 p-3 space-y-2 opacity-30 select-none pointer-events-none">
                  <div className="h-16 rounded-lg bg-zinc-800/60" />
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-12 rounded bg-zinc-800/40" />
                    <div className="h-12 rounded bg-zinc-800/40" />
                  </div>
                  <div className="h-20 rounded bg-zinc-800/30" />
                </div>

                {/* Render the actual notification in preview! */}
                {config.enabled && !previewDismissed && (
                  <div
                    className={`transition-all duration-300 ${
                      config.position === 'center_modal'
                        ? 'absolute inset-0 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3 z-30'
                        : config.position === 'top_bar'
                        ? 'absolute top-9 left-0 right-0 z-30'
                        : config.position === 'bottom_bar'
                        ? 'absolute bottom-0 left-0 right-0 z-30'
                        : config.position === 'bottom_left'
                        ? 'absolute bottom-3 left-3 max-w-[90%] z-30'
                        : 'absolute bottom-3 right-3 max-w-[90%] z-30'
                    }`}
                  >
                    {/* Bar positions */}
                    {config.position === 'top_bar' || config.position === 'bottom_bar' ? (
                      <div
                        className={`w-full p-2.5 px-3 border shadow-lg flex items-center justify-between gap-2 ${themeStyles.wrapper}`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          {renderIcon(config.iconType, config.customIconUrl, 'w-4 h-4 shrink-0')}
                          <div className="truncate text-left">
                            <span className={`text-[11px] font-bold ${themeStyles.title} mr-1.5`}>
                              {config.title}
                            </span>
                            <span className="text-[10px] text-zinc-300 truncate hidden sm:inline">
                              <RichTextRenderer content={config.message} />
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          {config.showCta && (
                            <button
                              type="button"
                              className={`px-2.5 py-1 rounded-md text-[10px] shadow transition-transform ${themeStyles.cta}`}
                            >
                              {config.ctaText || t('admGrowthExt.fnPreviewViewBtnFallback')}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setPreviewDismissed(true)}
                            className="text-zinc-400 hover:text-white p-0.5"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      /* Card & Modal positions */
                      <div
                        className={`relative rounded-xl p-3.5 border shadow-2xl text-left ${themeStyles.wrapper} ${
                          config.position === 'center_modal' ? 'w-full max-w-[280px]' : 'w-[250px]'
                        }`}
                      >
                        {/* Close button */}
                        <button
                          type="button"
                          onClick={() => setPreviewDismissed(true)}
                          className="absolute top-2 right-2 p-1 text-zinc-400 hover:text-white rounded-lg transition-colors"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>

                        <div className="flex items-start gap-2.5 mb-2">
                          <div className="p-1.5 rounded-lg bg-black/40 border border-white/10 shrink-0">
                            {renderIcon(config.iconType, config.customIconUrl, 'w-5 h-5')}
                          </div>
                          <div className="pr-4">
                            <h4 className={`text-xs font-bold leading-tight ${themeStyles.title}`}>
                              {config.title || t('admGrowthExt.fnPreviewTitleFallback')}
                            </h4>
                          </div>
                        </div>

                        <div className="text-[11px] text-zinc-300 leading-relaxed mb-3 line-clamp-3">
                          <RichTextRenderer content={config.message || t('admGrowthExt.fnPreviewMsgFallback')} />
                        </div>

                        {/* Actions */}
                        <div className="flex items-center gap-2 pt-1">
                          {config.showCta && (
                            <button
                              type="button"
                              className={`flex-1 py-1.5 px-3 rounded-lg text-xs text-center shadow transition-transform active:scale-95 ${themeStyles.cta}`}
                            >
                              {config.ctaText || t('admGrowthExt.fnPreviewExploreFallback')}
                            </button>
                          )}
                          {config.showSecondaryButton && (
                            <button
                              type="button"
                              onClick={() => setPreviewDismissed(true)}
                              className="py-1.5 px-2.5 rounded-lg text-[11px] text-zinc-400 hover:text-white bg-zinc-800/80 border border-zinc-700/60"
                            >
                              {config.secondaryButtonText || t('admGrowthExt.fnPreviewCloseFallback')}
                            </button>
                          )}
                        </div>

                        {config.showDoNotShowAgain && (
                          <div className="mt-2 text-center">
                            <span className="inline-flex items-center justify-center gap-1 text-[9px] text-zinc-400 hover:text-zinc-300 cursor-pointer">
                              <X className="w-2.5 h-2.5 shrink-0" aria-hidden="true" />
                              <span>{t('admGrowthExt.fnPreviewDismissToday')}</span>
                            </span>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Instructions banner */}
              <div className="p-3 rounded-xl bg-purple-500/10 border border-purple-500/20 text-purple-300 text-xs flex items-start gap-2">
                <Sparkles className="w-4 h-4 shrink-0 mt-0.5 text-purple-400" />
                <p className="text-[11px] leading-relaxed">
                  {t('admGrowthExt.fnSyncInfoBanner')}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default FloatingNotificationModule;
