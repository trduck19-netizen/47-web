import React, { useState, useEffect } from 'react';
import { AccessibleModalShell } from '../ui/AccessibleModalShell';
import { appConfirm } from '../../utils/appDialog';
import {
  Heart,
  X,
  Trash2,
  ShoppingCart,
  ExternalLink,
  ShoppingBag,
  Sparkles,
  BellRing,
} from 'lucide-react';
import { wishlistService, type WishlistRecord } from '../../services/wishlistService';
import {
  DEFAULT_PUBLIC_DIGITAL_FEATURES,
  deleteDigitalWatchRule,
  fetchMyWatchList,
  fetchPublicDigitalFeatures,
  markDigitalWatchNotificationRead,
  updateDigitalWatchRule,
  type PublicDigitalFeaturesState,
} from '../../services/digitalFeaturesService';
import { cartService } from '../../services/cartService';
import type { UserProfile } from '../../types/game';
import { formatCore, formatCurrencyVND } from '../../utils/textUtils';
import { useLanguage } from '../../context/LanguageContext';
import { useBrand } from '../../context/BrandContext';
import { pickBilingualRecordField } from '../../i18n/storefrontMultilangText';

interface WishlistDrawerModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onOpenLogin: () => void;
  onOpenCart: () => void;
  onNavigateDetail?: (targetId: string, targetType: 'game' | 'product') => void;
}

export const WishlistDrawerModal: React.FC<WishlistDrawerModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onOpenLogin,
  onOpenCart,
  onNavigateDetail,
}) => {
  const { t, language } = useLanguage();
  const { platformWalletEnabled } = useBrand();
  const formatAmount = (amount: number) =>
    platformWalletEnabled ? formatCore(amount, language) : formatCurrencyVND(amount, language);
  const pickLocaleText = (enText: string, viText: string) =>
    pickBilingualRecordField(language, viText, enText);
  const [items, setItems] = useState<WishlistRecord[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [drawerTab, setDrawerTab] = useState<'wishlist' | 'watch'>('wishlist');
  const [watchRules, setWatchRules] = useState<any[]>([]);
  const [watchNotifs, setWatchNotifs] = useState<any[]>([]);
  const [watchUnread, setWatchUnread] = useState(0);
  const [digitalFlags, setDigitalFlags] = useState<PublicDigitalFeaturesState>(DEFAULT_PUBLIC_DIGITAL_FEATURES);

  const loadWatchData = async () => {
    const flags = await fetchPublicDigitalFeatures();
    setDigitalFlags(flags);
    if (!currentUser) {
      setWatchRules([]);
      setWatchNotifs([]);
      setWatchUnread(0);
      return;
    }
    const res = await fetchMyWatchList();
    if (res.ok) {
      setWatchRules(res.rules);
      setWatchNotifs(res.notifications);
      setWatchUnread(res.unread_count);
    }
  };

  const loadItems = async () => {
    setIsLoading(true);
    try {
      const list = await wishlistService.getWishlist();
      setItems(list);
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      loadItems();
      loadWatchData();
    }
  }, [isOpen, currentUser]);

  useEffect(() => {
    const handleUpdate = () => {
      wishlistService.getWishlist().then(setItems).catch(() => {});
    };
    const handleAuthChanged = (e: any) => {
      if (e?.detail?.loggedIn === false) {
        setItems([]);
        setIsLoading(false);
      } else {
        loadItems();
      }
    };
    window.addEventListener('pine_wishlist_updated', handleUpdate);
    window.addEventListener('pine_auth_state_changed', handleAuthChanged);
    return () => {
      window.removeEventListener('pine_wishlist_updated', handleUpdate);
      window.removeEventListener('pine_auth_state_changed', handleAuthChanged);
    };
  }, []);

  if (!isOpen || typeof document === 'undefined') return null;

  const handleRemove = async (targetId: string, targetType: 'game' | 'product') => {
    await wishlistService.toggleWishlist({ target_id: targetId, target_type: targetType });
    setItems((prev) => prev.filter((it: any) => !((it.item_id || it.target_id) === targetId && (it.item_type || it.target_type || 'product') === targetType)));
  };

  const handleClearAll = async () => {
    if (await appConfirm(t('wishlist.clearConfirm'), { tone: 'danger' })) {
      await wishlistService.clearWishlist();
      setItems([]);
    }
  };

  const handleAddToCart = async (record: WishlistRecord) => {
    const meta = record.metadata;
    if (!meta) return;

    const res = await cartService.addToCartDurable({
      product_id: record.target_id,
      title: meta.title || t('wishlist.productFallback'),
      price: meta.price || 0,
      image_url: meta.image_url || '',
      category: meta.category || 'MALL',
      product_type: (record.target_type === 'game' ? 'game' : 'digital') as any,
    });

    if (res.storageError) {
      return;
    }

    onClose();
    onOpenCart();
  };

  return (
    <AccessibleModalShell
      isOpen={isOpen}
      onClose={onClose}
      labelledBy="wishlist-drawer-title"
      backdropTone="subtle"
      containerClassName="items-stretch justify-end p-0 animate-fade-in"
      panelClassName="w-full max-w-md bg-card border-l border-border h-[100dvh] max-h-[100dvh] flex flex-col shadow-2xl animate-slide-left"
    >
        {/* Header */}
        <div className="p-4 border-b border-border flex items-center justify-between bg-card/80 sticky top-0 z-10 backdrop-blur-md">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center">
              <Heart className="w-5 h-5 fill-rose-500" aria-hidden="true" />
            </div>
            <div>
              <h1 id="wishlist-drawer-title" className="font-bold text-sm sm:text-base text-foreground flex items-center gap-2">
                {t('wishlist.title')}
                <span className="text-xs px-2 py-0.5 rounded-full bg-rose-500/10 text-rose-500 font-bold border border-rose-500/20">
                  {items.length}
                </span>
              </h1>
              <p className="text-xs text-muted-foreground">
                {t('wishlist.subtitle')}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-1">
            {items.length > 0 && (
              <button
                onClick={handleClearAll}
                className="p-2 rounded-xl text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                title={t('wishlist.clearAll')}
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              onClick={onClose}
              className="p-2 rounded-xl text-muted-foreground hover:text-foreground hover:bg-muted transition-colors"
              aria-label={t('wishlist.close')}
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Sync Status Banner */}
        {!currentUser && (
          <div className="mx-4 mt-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/20 text-xs text-amber-500 flex items-center justify-between gap-2">
            <span>{t('wishlist.syncNotice')}</span>
            <button
              onClick={() => {
                onClose();
                onOpenLogin();
              }}
              className="px-2.5 py-1 rounded-xl bg-amber-500 text-black font-bold shrink-0 hover:bg-amber-400"
            >
              {t('wishlist.signIn')}
            </button>
          </div>
        )}

        {/* Tab Switch: Wishlist vs Watch Rules (always allows viewing/canceling saved watches even when flag OFF) */}
        {(digitalFlags.features.digital_watch || watchRules.length > 0 || watchNotifs.length > 0) && (
          <div className="px-4 pt-3 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setDrawerTab('wishlist')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold border transition-colors ${
                drawerTab === 'wishlist'
                  ? 'bg-rose-500/15 border-rose-500/40 text-rose-500'
                  : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              {t('wishlist.title')} ({items.length})
            </button>
            <button
              type="button"
              onClick={() => setDrawerTab('watch')}
              className={`flex-1 py-1.5 px-3 rounded-xl text-xs font-bold border transition-colors inline-flex items-center justify-center gap-1.5 ${
                drawerTab === 'watch'
                  ? 'bg-violet-500/15 border-violet-500/40 text-violet-500'
                  : 'bg-muted/40 border-border text-muted-foreground hover:text-foreground'
              }`}
            >
              <BellRing className="w-3.5 h-3.5" />
              <span>{t('digitalFeatures.watch.drawerTabRules', { count: String(watchRules.length) })}</span>
              {watchUnread > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-violet-600 text-white text-[10px]">{watchUnread}</span>
              )}
            </button>
          </div>
        )}

        {/* Content list */}
        <div className="flex-1 overflow-y-auto p-4 space-y-3">
          {drawerTab === 'watch' ? (
            <div className="space-y-4 text-xs">
              {!digitalFlags.features.digital_watch && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300">
                  {t('digitalFeatures.watch.featureOffBanner')}
                </div>
              )}

              <div className="space-y-2">
                <h4 className="font-bold text-foreground">
                  {t('digitalFeatures.watch.drawerNotifsTitle', { unread: String(watchUnread) })}
                </h4>
                {watchNotifs.length === 0 ? (
                  <p className="text-muted-foreground text-[11px]">{t('digitalFeatures.watch.emptyNotifs')}</p>
                ) : (
                  watchNotifs.map((n: any) => (
                    <div
                      key={n.id}
                      className={`p-3 rounded-xl border ${
                        n.read_at ? 'bg-muted/20 border-border/60' : 'bg-violet-500/10 border-violet-500/30'
                      } space-y-1`}
                    >
                      <div className="font-bold text-foreground">{pickLocaleText(n.title_en, n.title_vi)}</div>
                      <p className="text-[11px] text-muted-foreground">{pickLocaleText(n.body_en, n.body_vi)}</p>
                      {!n.read_at && (
                        <button
                          type="button"
                          onClick={async () => {
                            await markDigitalWatchNotificationRead(n.id);
                            loadWatchData();
                          }}
                          className="text-[11px] font-semibold text-violet-600 hover:underline"
                        >
                          {t('digitalFeatures.watch.markReadBtn')}
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>

              <div className="space-y-2">
                <h4 className="font-bold text-foreground">{t('digitalFeatures.watch.drawerRulesTitle')}</h4>
                {watchRules.length === 0 ? (
                  <p className="text-muted-foreground text-[11px]">{t('digitalFeatures.watch.emptyRules')}</p>
                ) : (
                  watchRules.map((rule: any) => (
                    <div
                      key={rule.id}
                      className="p-3 rounded-xl border border-border bg-muted/20 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-bold text-foreground truncate">
                            {rule.product_title || rule.product_id}
                          </div>
                          <div className="text-[11px] text-muted-foreground">
                            {rule.seller_name} • {rule.condition_type}
                            {rule.target_price_core ? ` ≤ ${formatAmount(Number(rule.target_price_core))}` : ''}
                          </div>
                        </div>
                        <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-muted text-foreground shrink-0">
                          {rule.status === 'ACTIVE'
                            ? t('digitalFeatures.watch.statusActive')
                            : t('digitalFeatures.watch.statusPaused')}
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        {rule.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await updateDigitalWatchRule(rule.id, { status: 'PAUSED' });
                              loadWatchData();
                            }}
                            className="px-2.5 py-1 rounded-lg border border-border text-[11px] font-medium hover:bg-muted"
                          >
                            {t('digitalFeatures.watch.pauseBtn')}
                          </button>
                        ) : (
                          digitalFlags.features.digital_watch && (
                            <button
                              type="button"
                              onClick={async () => {
                                await updateDigitalWatchRule(rule.id, { status: 'ACTIVE' });
                                loadWatchData();
                              }}
                              className="px-2.5 py-1 rounded-lg border border-violet-500/40 text-violet-600 text-[11px] font-medium hover:bg-violet-500/10"
                            >
                              {t('digitalFeatures.watch.resumeBtn')}
                            </button>
                          )
                        )}
                        <button
                          type="button"
                          onClick={async () => {
                            await deleteDigitalWatchRule(rule.id);
                            loadWatchData();
                          }}
                          className="px-2.5 py-1 rounded-lg border border-rose-500/30 text-rose-500 text-[11px] font-medium hover:bg-rose-500/10"
                        >
                          {t('digitalFeatures.watch.deleteBtn')}
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </div>
          ) : isLoading ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-10 h-10 rounded-full border-2 border-rose-500 border-t-transparent animate-spin" />
              <p className="text-xs text-muted-foreground font-medium">{t('wishlist.loading')}</p>
            </div>
          ) : items.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center p-6 space-y-3">
              <div className="w-16 h-16 rounded-full bg-rose-500/10 border border-rose-500/20 text-rose-500 flex items-center justify-center">
                <Heart className="w-8 h-8 opacity-40" />
              </div>
              <div className="space-y-1">
                <h4 className="font-bold text-foreground text-sm sm:text-base">
                  {t('wishlist.empty')}
                </h4>
                <p className="text-xs text-muted-foreground max-w-xs">
                  {t('wishlist.emptyHint')}
                </p>
              </div>
            </div>
          ) : (
            items.map((record: any) => {
              const meta = record.metadata || {};
              const targetId = record.item_id || record.target_id || '';
              const targetType: 'game' | 'product' = (record.item_type || record.target_type) === 'game' ? 'game' : 'product';
              const title = meta.title || record.item_title || targetId;
              const price = Number(meta.price ?? record.price_core ?? 0);
              const imageUrl = meta.image_url || record.item_image || '';

              return (
                <div
                  key={`${targetType}_${targetId}`}
                  className="p-3 rounded-2xl bg-muted/30 border border-border/70 hover:border-border transition-all flex items-center gap-3 group"
                >
                  {/* Thumbnail */}
                  <div className="w-14 h-14 rounded-xl bg-slate-900 border border-border/80 overflow-hidden shrink-0 flex items-center justify-center relative">
                    {imageUrl ? (
                      <img src={imageUrl} alt={title} className="w-full h-full object-cover" />
                    ) : (
                      <ShoppingBag className="w-6 h-6 text-muted-foreground" />
                    )}
                    <span className="absolute top-1 left-1 px-1 text-[9px] font-bold rounded bg-black/60 text-white uppercase">
                      {targetType}
                    </span>
                  </div>

                  {/* Details */}
                  <div className="min-w-0 flex-1">
                    <h5
                      onClick={() => onNavigateDetail && onNavigateDetail(targetId, targetType)}
                      className="text-xs sm:text-sm font-semibold text-foreground truncate cursor-pointer hover:text-primary transition-colors"
                      title={title}
                    >
                      {title}
                    </h5>
                    <div className="flex items-center gap-2 mt-1">
                      <span className="text-xs font-bold text-primary font-mono">
                        {formatAmount(price)}
                      </span>
                      {meta.category && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-muted text-muted-foreground">
                          {meta.category}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Actions */}
                  <div className="flex items-center gap-1">
                    <button
                      onClick={() => handleAddToCart({ ...record, target_id: targetId, target_type: targetType, metadata: { ...meta, title, price, image_url: imageUrl } })}
                      className="p-2 rounded-xl bg-primary/10 hover:bg-primary text-primary hover:text-white transition-all cursor-pointer"
                      title={t('wishlist.addToCart')}
                    >
                      <ShoppingCart className="w-4 h-4" />
                    </button>
                    <button
                      onClick={() => handleRemove(targetId, targetType)}
                      className="p-2 rounded-xl text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-all cursor-pointer"
                      title={t('wishlist.remove')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Footer */}
        {items.length > 0 && (
          <div className="p-4 border-t border-border bg-card flex items-center justify-between gap-3">
            <span className="text-xs text-muted-foreground">
              {t('wishlist.itemsSaved', { count: items.length })}
            </span>
            <button
              onClick={() => {
                onClose();
                onOpenCart();
              }}
              className="px-4 py-2.5 rounded-2xl bg-primary text-white font-bold text-xs flex items-center gap-2 hover:bg-primary-hover transition-colors shadow-glow-primary"
            >
              <ShoppingCart className="w-4 h-4" />
              <span>{t('wishlist.viewCart')}</span>
            </button>
          </div>
        )}
    </AccessibleModalShell>
  );
};
