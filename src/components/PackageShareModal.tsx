import React, { useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Copy,
  Check,
  Share2,
  Globe,
  Send,
  MessageCircle,
  ShoppingBag,
  CheckCircle2,
  AlertCircle,
  Zap,
  Sparkles,
} from 'lucide-react';
import type { StoreProduct, ProductPackageVariant } from '../types/game';
import { formatCore } from '../utils/textUtils';
import { PHYSICAL_DEFAULT_IMAGE_URL, resolveProductCoverImage } from '../utils/safeImageUrl';
import { useLanguage } from '../context/LanguageContext';
import { useModalEscape } from '../hooks/useModalEscape';

export interface PackageShareModalProps {
  isOpen: boolean;
  onClose: () => void;
  product: StoreProduct | any;
  packageItem: ProductPackageVariant;
  onBuyNow?: (pkg: ProductPackageVariant) => void;
  onShowToast: (title: string, message?: string, type?: 'success' | 'error' | 'info') => void;
}

const slugifyGameName = (name: string): string => {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[đĐ]/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
};

export const PackageShareModal: React.FC<PackageShareModalProps> = ({
  isOpen,
  onClose,
  product,
  packageItem,
  onBuyNow,
  onShowToast,
}) => {
  const { t, formatCurrency } = useLanguage();
  const [copied, setCopied] = useState(false);

  useModalEscape(Boolean(isOpen && packageItem), onClose);

  if (!isOpen || !packageItem || typeof document === 'undefined') return null;

  const origin =
    typeof window !== 'undefined' && (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1')
      ? window.location.origin
      : 'https://universal-mall-shop.pages.dev';

  const gameSlug =
    product?.game_slug ||
    (product?.game_name ? slugifyGameName(product.game_name) : 'store');

  const shareUrl = `${origin}/store?game=${encodeURIComponent(gameSlug)}&pkg=${encodeURIComponent(packageItem.id)}`;

  const gameName = product?.game_name || product?.title || 'Game';
  const isPhysicalProduct = product?.product_type === 'physical';
  const gameAvatar = resolveProductCoverImage(product, '/package-placeholder.svg');

  const isEscalating = packageItem?.sale_mode === 'escalating';
  const currentPrice = isEscalating
    ? (packageItem.escalating_current_price ?? packageItem.escalating_base_price ?? packageItem.price)
    : packageItem.price;
  const originalPrice = isEscalating
    ? currentPrice
    : (typeof packageItem.original_price === 'number' && packageItem.original_price > currentPrice
      ? packageItem.original_price
      : 0);

  const firstPurchaseOfferPrice = packageItem.first_purchase_price
    ? Number(packageItem.first_purchase_price)
    : 0;
  const isFirstPurchaseBadgeEligible =
    !isEscalating &&
    packageItem.first_purchase_enabled !== false &&
    firstPurchaseOfferPrice > 0 &&
    firstPurchaseOfferPrice < currentPrice;

  const discountPercent = isEscalating
    ? 0
    : (originalPrice > currentPrice
      ? Math.round(((originalPrice - currentPrice) / originalPrice) * 100)
      : 0);

  const pkgStock =
    typeof packageItem.stock_quantity === 'number'
      ? packageItem.stock_quantity
      : (typeof product?.stock_quantity === 'number' ? product.stock_quantity : 1);

  const isOutOfStock = pkgStock <= 0;
  const formatSharePrice = (amount: number) =>
    isPhysicalProduct ? formatCurrency(amount) : formatCore(amount);

  const shareTitle = t('packageShareModal.shareTitleFormat', {
    name: packageItem.name,
    price: formatSharePrice(currentPrice),
    game: gameName,
  });
  const shareText = t('packageShareModal.shareTextFormat', {
    name: packageItem.name,
    game: gameName,
    price: formatSharePrice(currentPrice),
  });

  const fallbackCopyText = (text: string): boolean => {
    try {
      const textArea = document.createElement('textarea');
      textArea.value = text;
      textArea.style.position = 'fixed';
      textArea.style.left = '-999999px';
      textArea.style.top = '-999999px';
      document.body.appendChild(textArea);
      textArea.focus();
      textArea.select();
      const successful = document.execCommand('copy');
      document.body.removeChild(textArea);
      return successful;
    } catch {
      return false;
    }
  };

  const handleCopyLink = () => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(shareUrl).then(() => {
        // clipboard write succeeded
      }).catch(() => {
        fallbackCopyText(shareUrl);
      });
    } else {
      fallbackCopyText(shareUrl);
    }
    setCopied(true);
    onShowToast(t('packageShareModal.linkCopied'), t('packageShareModal.linkCopiedDesc', { name: packageItem.name }), 'success');
    setTimeout(() => setCopied(false), 2000);
  };

  const hasNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const handleNativeShare = async () => {
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
      } catch (err: any) {
        if (err.name !== 'AbortError') {
          handleCopyLink();
        }
      }
    } else {
      handleCopyLink();
    }
  };

  const shareFacebook = () => {
    window.open(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(shareUrl)}`, '_blank');
  };

  const shareMessenger = () => {
    window.open(`fb-messenger://share/?link=${encodeURIComponent(shareUrl)}`, '_blank');
  };

  const shareZalo = () => {
    window.open(`https://zalo.me/share?url=${encodeURIComponent(shareUrl)}`, '_blank');
  };

  const shareTelegram = () => {
    window.open(
      `https://t.me/share/url?url=${encodeURIComponent(shareUrl)}&text=${encodeURIComponent(shareTitle)}`,
      '_blank'
    );
  };

  return createPortal(
    <div
      onClick={onClose}
      className="fixed inset-0 z-[60] flex items-start sm:items-start justify-center p-3 sm:p-4 pt-20 sm:pt-[180px] bg-black/80 backdrop-blur-md overflow-hidden animate-fade-in"
    >
      <div
        className="w-full max-w-sm sm:max-w-md bg-card border border-border/90 rounded-2xl sm:rounded-3xl p-4 sm:p-5 shadow-2xl animate-scale-in space-y-3.5 max-h-[calc(100vh-5.5rem)] sm:max-h-[calc(100vh-192px)] overflow-y-auto flex flex-col justify-between"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header Modal */}
        <div className="flex items-center justify-between pb-2.5 border-b border-border/70">
          <div className="flex items-center gap-2.5 min-w-0 flex-1 mr-2">
            <div className="p-2 rounded-xl bg-secondary/15 text-secondary border border-secondary/30 shrink-0">
              <ShoppingBag className="w-4 h-4" />
            </div>
            <div className="min-w-0 flex-1">
              <h3 className="font-heading font-bold text-sm sm:text-base text-foreground truncate">
                {isPhysicalProduct ? t('packageShareModal.shareTitlePhysical') : t('packageShareModal.shareTitle')}
              </h3>
              <p className="text-[11px] text-muted-foreground truncate font-medium">
                {gameName}
              </p>
            </div>
          </div>
          {/* Nút Đóng góc trên */}
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white border border-slate-200 dark:border-slate-700 shadow-sm cursor-pointer transition-all active:scale-90 flex items-center justify-center shrink-0 min-h-[44px] min-w-[44px]"
            aria-label={t('packageShareModal.close')}
            title={t('packageShareModal.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Khối Tóm Tắt Gói Đang Chia Sẻ (Game, Tên gói, Giá to rõ, % giảm, Tồn kho) */}
        <div className="p-3 rounded-2xl bg-muted/40 border border-border/80 flex items-center gap-3">
          <div className="relative w-12 h-12 sm:w-14 sm:h-14 rounded-xl overflow-hidden shrink-0 bg-background border border-primary/30 shadow-md">
            <img
              key={gameAvatar}
              src={gameAvatar}
              alt={gameName}
              className="w-full h-full object-cover"
              onError={(e) => {
                const target = e.currentTarget as HTMLImageElement;
                console.warn('[PackageShareImageError]', {
                  failedSrc: target.currentSrc || target.src,
                  productId: product?.id,
                  cover_image_url: product?.cover_image_url,
                });
                if (isPhysicalProduct && !target.src.includes(PHYSICAL_DEFAULT_IMAGE_URL)) {
                  target.src = PHYSICAL_DEFAULT_IMAGE_URL;
                  return;
                }
                target.onerror = null;
                target.src = '/package-placeholder.svg';
              }}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 mb-0.5 flex-wrap">
              <span className="text-[10px] font-bold uppercase tracking-wider text-secondary bg-secondary/10 px-1.5 py-0.5 rounded border border-secondary/20">
                {isPhysicalProduct ? t('packageShareModal.physicalItemType') : t('packageShareModal.packageType')}
              </span>
              {isEscalating && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/40 shrink-0 flex items-center gap-1">
                  <Zap className="w-2.5 h-2.5 text-amber-600 dark:text-amber-400" />
                  {t('packageShareModal.escalatingStep', { step: formatSharePrice(packageItem.escalating_step || 0) })}
                </span>
              )}
              {isFirstPurchaseBadgeEligible && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30 shrink-0 flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5 text-rose-600 dark:text-rose-400" />
                  {t('packageShareModal.firstPurchasePrice', { price: formatSharePrice(firstPurchaseOfferPrice) })}
                </span>
              )}
              {packageItem.badge && (
                <span className="text-[9px] font-bold px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-500/20 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-500/30">
                  {packageItem.badge}
                </span>
              )}
            </div>

            <h4 className="font-heading font-bold text-xs sm:text-sm text-foreground truncate">
              {packageItem.name}
            </h4>

            {/* Giá to rõ + % giảm + Trạng thái kho */}
            <div className="flex items-baseline gap-2 mt-1 flex-wrap">
              <span className="font-mono font-extrabold text-base sm:text-lg text-emerald-700 dark:text-emerald-400">
                {formatSharePrice(currentPrice)}
              </span>
              {originalPrice > currentPrice && (
                <span className="text-xs text-muted-foreground line-through font-mono">
                  {formatSharePrice(originalPrice)}
                </span>
              )}
              {discountPercent > 0 && (
                <span className="text-[9px] font-mono font-bold px-1 py-0.2 rounded bg-rose-50 dark:bg-rose-500/20 text-rose-700 dark:text-rose-300 border border-rose-200 dark:border-rose-500/30">
                  -{discountPercent}%
                </span>
              )}
              {isOutOfStock ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-50 dark:bg-rose-500/15 border border-rose-200 dark:border-rose-500/30 text-rose-700 dark:text-rose-400 inline-flex items-center gap-1">
                  <AlertCircle className="w-3 h-3" /> {t('packageShareModal.outOfStockShort')}
                </span>
              ) : (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/15 border border-emerald-200 dark:border-emerald-500/30 text-emerald-700 dark:text-emerald-400 inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> {t('packageShareModal.inStockShort')}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Ô Hiển Thị Deep Link & Nút Chép Link */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between">
            <label className="text-[11px] font-semibold text-muted-foreground flex items-center gap-1.5">
              <Globe className="w-3.5 h-3.5 text-secondary" />
              <span>{isPhysicalProduct ? t('packageShareModal.deepLinkPhysical') : t('packageShareModal.deepLink')}</span>
            </label>
            {copied && (
              <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 animate-fade-in flex items-center gap-1">
                <Check className="w-3 h-3" /> {t('packageShareModal.copiedNotice')}
              </span>
            )}
          </div>
          <div className="flex items-center gap-2 bg-muted/60 border border-border focus-within:border-secondary/60 rounded-xl p-1 pl-2.5 transition-colors">
            <input
              type="text"
              readOnly
              value={shareUrl}
              onFocus={(e) => e.target.select()}
              onClick={(e) => (e.target as HTMLInputElement).select()}
              className="bg-transparent text-xs text-foreground font-mono flex-1 outline-none truncate cursor-pointer"
            />
            {/* Nút Chép Link: 1 chạm chép link, min-h-[44px] */}
            <button
              type="button"
              onClick={handleCopyLink}
              className={`min-h-[44px] px-3.5 rounded-lg text-xs font-bold transition-all cursor-pointer shrink-0 active:scale-95 flex items-center gap-1.5 ${
                copied
                  ? 'bg-emerald-500 text-white shadow-emerald-500/20'
                  : 'bg-gradient-to-r from-secondary to-primary hover:opacity-90 text-white shadow-sm'
              }`}
              title={t('packageShareModal.copyLink')}
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{t('packageShareModal.copied')}</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>{t('packageShareModal.copyLink')}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Hàng Nút Hành Động Bố Cục 1 Màn Hình: Chia sẻ hệ thống, Mua ngay, Đóng (Tất cả cao tối thiểu 44px) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
          {hasNativeShare && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="min-h-[44px] py-2.5 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold text-xs flex items-center justify-center gap-2 border border-slate-700 hover:border-slate-600 transition-all cursor-pointer active:scale-95"
            >
              <Share2 className="w-4 h-4 text-cyan-400" />
              <span>{t('packageShareModal.shareNative')}</span>
            </button>
          )}

          {onBuyNow && (
            <button
              type="button"
              disabled={isOutOfStock}
              onClick={() => {
                onClose();
                onBuyNow(packageItem);
              }}
              className={`min-h-[44px] py-2.5 px-3 rounded-xl font-display font-bold text-xs flex items-center justify-center gap-2 transition-all active:scale-95 cursor-pointer shadow-md ${
                !hasNativeShare ? 'sm:col-span-2' : ''
              } ${
                !isOutOfStock
                  ? 'bg-gradient-to-r from-emerald-500 via-teal-500 to-emerald-600 hover:opacity-95 text-white shadow-emerald-500/20'
                  : 'bg-muted text-muted-foreground cursor-not-allowed opacity-50'
              }`}
            >
              <Zap className="w-4 h-4" />
              <span>
                {isOutOfStock
                  ? (isPhysicalProduct ? t('packageShareModal.outOfStockPhysical') : t('packageShareModal.outOfStock'))
                  : t('packageShareModal.buyNow', { price: formatSharePrice(currentPrice) })}
              </span>
            </button>
          )}
        </div>

        {/* Nút Đóng Toàn Diện Ở Chân Modal (Nếu không có nút chia sẻ hệ thống hoặc trên màn hình nhỏ) */}
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[44px] py-2 px-3 rounded-xl bg-muted/30 hover:bg-muted/60 text-muted-foreground hover:text-foreground border border-border/60 text-xs font-semibold transition-all cursor-pointer active:scale-95 flex items-center justify-center"
        >
          {t('packageShareModal.closeWindow')}
        </button>

        {/* Nút Chia Sẻ Mạng Xã Hội Nhanh (Zalo, Messenger, Facebook, Telegram) */}
        <div className="pt-2 border-t border-border/60">
          <div className="grid grid-cols-4 gap-2 text-center">
            {/* Zalo */}
            <button
              type="button"
              onClick={shareZalo}
              className="flex flex-col items-center gap-1 group cursor-pointer min-h-[44px] justify-center"
              title={t('packageShareModal.shareZalo')}
            >
              <div className="w-8 h-8 rounded-xl bg-[#0068FF]/15 border border-[#0068FF]/30 text-[#0068FF] flex items-center justify-center group-hover:scale-110 transition-transform">
                <span className="font-bold text-[10px]">Zalo</span>
              </div>
              <span className="text-[10px] text-muted-foreground group-hover:text-foreground">Zalo</span>
            </button>

            {/* Messenger */}
            <button
              type="button"
              onClick={shareMessenger}
              className="flex flex-col items-center gap-1 group cursor-pointer min-h-[44px] justify-center"
              title={t('packageShareModal.shareMessenger')}
            >
              <div className="w-8 h-8 rounded-xl bg-[#00B2FF]/15 border border-[#00B2FF]/30 text-[#00B2FF] flex items-center justify-center group-hover:scale-110 transition-transform">
                <MessageCircle className="w-4 h-4" />
              </div>
              <span className="text-[10px] text-muted-foreground group-hover:text-foreground">Messenger</span>
            </button>

            {/* Facebook */}
            <button
              type="button"
              onClick={shareFacebook}
              className="flex flex-col items-center gap-1 group cursor-pointer min-h-[44px] justify-center"
              title={t('packageShareModal.shareFacebook')}
            >
              <div className="w-8 h-8 rounded-xl bg-[#1877F2]/15 border border-[#1877F2]/30 text-[#1877F2] flex items-center justify-center group-hover:scale-110 transition-transform">
                <span className="font-bold text-xs">f</span>
              </div>
              <span className="text-[10px] text-muted-foreground group-hover:text-foreground">Facebook</span>
            </button>

            {/* Telegram */}
            <button
              type="button"
              onClick={shareTelegram}
              className="flex flex-col items-center gap-1 group cursor-pointer min-h-[44px] justify-center"
              title={t('packageShareModal.shareTelegram')}
            >
              <div className="w-8 h-8 rounded-xl bg-[#229ED9]/15 border border-[#229ED9]/30 text-[#229ED9] flex items-center justify-center group-hover:scale-110 transition-transform">
                <Send className="w-4 h-4" />
              </div>
              <span className="text-[10px] text-muted-foreground group-hover:text-foreground">Telegram</span>
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
