import React, { useEffect, useState } from 'react';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Clock,
  ShieldCheck,
  Store,
} from 'lucide-react';
import type { StoreProduct } from '../../types/game';
import { applyImageFallback } from '../../utils/safeImageUrl';

export interface HeroMainCarouselProps {
  featuredProducts: StoreProduct[];
  t: (key: string, params?: Record<string, string | number>) => string;
  formatPrice: (amount: number) => string;
  resolveImage: (product: StoreProduct) => string;
  onOpenAiFeatures: () => void;
  onSelectProduct: (product: StoreProduct) => void;
  trustPanel?: React.ReactNode;
}

const HERO_SLIDE_INTERVAL_MS = 5000;

export const HeroMainCarousel: React.FC<HeroMainCarouselProps> = ({
  featuredProducts,
  t,
  formatPrice,
  resolveImage,
  onOpenAiFeatures,
  onSelectProduct,
  trustPanel,
}) => {
  const totalSlides = 1 + featuredProducts.length;
  const [activeSlide, setActiveSlide] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [prefersReducedMotion, setPrefersReducedMotion] = useState<boolean>(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setPrefersReducedMotion(Boolean(mq.matches));
    sync();
    if (typeof mq.addEventListener === 'function') {
      mq.addEventListener('change', sync);
      return () => mq.removeEventListener('change', sync);
    }
    return undefined;
  }, []);

  useEffect(() => {
    setActiveSlide((prev) => (prev >= totalSlides ? 0 : prev));
  }, [totalSlides]);

  useEffect(() => {
    if (totalSlides <= 1 || isPaused || prefersReducedMotion) {
      return undefined;
    }
    const timer = setInterval(() => {
      setActiveSlide((prev) => (prev + 1) % totalSlides);
    }, HERO_SLIDE_INTERVAL_MS);
    return () => clearInterval(timer);
  }, [totalSlides, isPaused, prefersReducedMotion]);

  const safeSlideIndex = activeSlide < totalSlides ? activeSlide : 0;
  const activeProduct = safeSlideIndex > 0 ? featuredProducts[safeSlideIndex - 1] : null;

  const goPrev = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (totalSlides <= 1) return;
    setActiveSlide((prev) => (prev - 1 + totalSlides) % totalSlides);
  };

  const goNext = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (totalSlides <= 1) return;
    setActiveSlide((prev) => (prev + 1) % totalSlides);
  };

  const renderProductSlide = (prod: StoreProduct) => {
    const isOfficial = Boolean((prod as { is_official?: boolean | null }).is_official);
    const rawScore = Number(prod.seller_reputation_score ?? 0);
    const displayScore = Number.isFinite(rawScore) ? Math.max(0, Math.min(100, Math.round(rawScore))) : 0;
    const currentPrice = Number(prod.current_price ?? 0);
    const originalPrice = Number(prod.original_price ?? 0);
    const discountPct =
      originalPrice > currentPrice && currentPrice > 0
        ? Math.round((1 - currentPrice / originalPrice) * 100)
        : 0;
    const stockCount = Math.max(0, Number(prod.stock_quantity ?? 0));
    const sellerLabel =
      String((prod as { seller_name?: string | null }).seller_name || prod.brand || '').trim();
    const imgSrc = resolveImage(prod);

    return (
      <div
        data-testid={`hero-trusted-product-slide-${safeSlideIndex}`}
        data-product-id={prod.id}
        className="z-10 flex items-center justify-between gap-3 sm:gap-5 min-w-0 flex-1"
      >
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5 mb-1.5">
            <span className="inline-flex items-center gap-1 bg-emerald-400/20 border border-emerald-300/35 text-emerald-100 px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-bold uppercase tracking-wider max-w-full">
              <ShieldCheck className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
              <span className="truncate">
                {isOfficial
                  ? t('heroAiCarousel.productBadgeOfficial')
                  : t('heroAiCarousel.productBadgeVerified', { score: displayScore })}
              </span>
            </span>
            <span className="inline-flex items-center gap-1 bg-black/25 border border-white/15 text-white/85 px-2 py-0.5 rounded-full text-[9px] sm:text-[10px] font-semibold">
              <Clock className="w-2.5 h-2.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span>{t('heroAiCarousel.productRotateTag')}</span>
            </span>
          </div>

          <h2 className="text-sm sm:text-lg lg:text-xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words text-white">
            {prod.title}
          </h2>

          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] sm:text-xs">
            <span className="font-extrabold text-amber-300 text-sm sm:text-base">
              {formatPrice(currentPrice)}
            </span>
            {originalPrice > currentPrice && discountPct >= 1 && (
              <>
                <span className="text-white/60 line-through text-[11px]">
                  {formatPrice(originalPrice)}
                </span>
                <span className="px-1.5 py-0.5 rounded bg-amber-400/20 border border-amber-300/35 text-amber-200 text-[10px] font-extrabold">
                  {`-${discountPct}%`}
                </span>
              </>
            )}
          </div>

          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] sm:text-[11px] text-white/85">
            {sellerLabel && (
              <span className="inline-flex items-center gap-1 min-w-0 max-w-[180px]">
                <Store className="w-3 h-3 text-emerald-300 shrink-0" aria-hidden="true" />
                <span className="truncate">{sellerLabel}</span>
              </span>
            )}
            <span className="font-semibold text-emerald-200">
              {t('heroAiCarousel.productStockLabel', { count: stockCount })}
            </span>
          </div>
        </div>

        <button
          type="button"
          onClick={() => onSelectProduct(prod)}
          aria-label={prod.title}
          className="w-20 h-20 sm:w-28 sm:h-28 lg:w-[128px] lg:h-[128px] shrink-0 rounded-xl overflow-hidden bg-white/10 border border-white/20 shadow-md cursor-pointer focus-visible:outline-2 focus-visible:outline-amber-300 focus-visible:outline-offset-2 transition hover:scale-[1.03]"
        >
          <img
            src={imgSrc}
            width={128}
            height={128}
            alt={prod.title}
            loading="eager"
            decoding="async"
            fetchPriority="high"
            onError={(e) => applyImageFallback(e.currentTarget)}
            className="w-full h-full object-cover"
          />
        </button>
      </div>
    );
  };

  return (
    <div
      data-testid="hero-main-carousel"
      role="region"
      aria-roledescription="carousel"
      aria-label={t('heroAiCarousel.regionLabel')}
      onMouseEnter={() => setIsPaused(true)}
      onMouseLeave={() => setIsPaused(false)}
      onFocusCapture={() => setIsPaused(true)}
      onBlurCapture={() => setIsPaused(false)}
      className="md:col-span-2 rounded-xl bg-gradient-to-r from-emerald-700 via-teal-700 to-slate-900 text-white p-3 sm:p-5 relative overflow-hidden flex flex-col justify-between min-h-[168px] sm:min-h-[196px] shadow-sm group"
    >
      {totalSlides > 1 && (
        <>
          <button
            type="button"
            onClick={goPrev}
            className="hidden sm:flex absolute left-2 top-1/2 -translate-y-1/2 w-8 h-8 after:content-[''] after:absolute after:-inset-2 rounded-full bg-black/35 hover:bg-black/60 text-white items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition z-20 cursor-pointer"
            title={t('heroAiCarousel.prevSlide')}
            aria-label={t('heroAiCarousel.prevSlide')}
          >
            <ChevronLeft className="w-5 h-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={goNext}
            className="hidden sm:flex absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 after:content-[''] after:absolute after:-inset-2 rounded-full bg-black/35 hover:bg-black/60 text-white items-center justify-center opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition z-20 cursor-pointer"
            title={t('heroAiCarousel.nextSlide')}
            aria-label={t('heroAiCarousel.nextSlide')}
          >
            <ChevronRight className="w-5 h-5" aria-hidden="true" />
          </button>
        </>
      )}

      {safeSlideIndex === 0 || !activeProduct ? (
        <div
          data-testid="hero-ai-automation-slide"
          className="z-10 flex items-start justify-between gap-4 min-w-0 flex-1"
        >
          <div className="min-w-0 flex-1">
            <div className="inline-flex items-center gap-1.5 bg-white/15 border border-white/20 px-2.5 py-0.5 rounded-full text-[10px] sm:text-xs font-bold uppercase tracking-wider mb-1.5 max-w-full break-words">
              <Bot className="w-3.5 h-3.5 text-amber-300 shrink-0" aria-hidden="true" />
              <span className="truncate">{t('heroAiCarousel.slide0Badge')}</span>
            </div>
            <h1 className="text-base sm:text-xl lg:text-2xl font-extrabold tracking-tight leading-snug line-clamp-2 break-words text-white">
              {t('heroAiCarousel.slide0Title')}
            </h1>
            <p className="text-[11px] sm:text-xs text-white/90 mt-1 max-w-lg line-clamp-3 break-words leading-relaxed">
              {t('heroAiCarousel.slide0Desc')}
            </p>
          </div>
          {trustPanel}
        </div>
      ) : (
        renderProductSlide(activeProduct)
      )}

      <div className="z-10 flex items-center justify-between gap-2 mt-2.5">
        {safeSlideIndex === 0 || !activeProduct ? (
          <button
            type="button"
            data-testid="hero-ai-automation-cta"
            onClick={(e) => {
              e.stopPropagation();
              onOpenAiFeatures();
            }}
            className="relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 sm:after:hidden bg-amber-400 text-slate-950 font-extrabold px-3.5 sm:px-4 py-1.5 rounded-lg shadow-md hover:bg-amber-300 text-xs transition cursor-pointer min-w-0 break-words"
          >
            {t('heroAiCarousel.slide0Btn')}
          </button>
        ) : (
          <button
            type="button"
            data-testid="hero-trusted-product-cta"
            onClick={(e) => {
              e.stopPropagation();
              onSelectProduct(activeProduct);
            }}
            className="relative after:content-[''] after:absolute after:-inset-y-2 after:inset-x-0 sm:after:hidden bg-amber-400 text-slate-950 font-extrabold px-3.5 sm:px-4 py-1.5 rounded-lg shadow-md hover:bg-amber-300 text-xs transition cursor-pointer min-w-0 break-words"
          >
            {t('heroAiCarousel.productCta')}
          </button>
        )}

        {totalSlides > 1 && (
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={goPrev}
              aria-label={t('heroAiCarousel.prevSlide')}
              title={t('heroAiCarousel.prevSlide')}
              className="sm:hidden w-6 h-6 rounded-full bg-black/30 hover:bg-black/50 text-white flex items-center justify-center cursor-pointer relative after:content-[''] after:absolute after:-inset-2"
            >
              <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
            {Array.from({ length: totalSlides }).map((_, idx) => {
              const label =
                idx === 0
                  ? t('heroAiCarousel.aiSlideAria')
                  : t('heroAiCarousel.productSlideAria', { index: idx });
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setActiveSlide(idx);
                  }}
                  aria-label={label}
                  aria-current={safeSlideIndex === idx ? 'true' : undefined}
                  className={`h-1.5 rounded-full transition-all cursor-pointer relative after:content-[''] after:absolute after:-inset-2 ${
                    safeSlideIndex === idx ? 'w-4 bg-white' : 'w-1.5 bg-white/50 hover:bg-white/75'
                  }`}
                />
              );
            })}
            <button
              type="button"
              onClick={goNext}
              aria-label={t('heroAiCarousel.nextSlide')}
              title={t('heroAiCarousel.nextSlide')}
              className="sm:hidden w-6 h-6 rounded-full bg-black/30 hover:bg-black/50 text-white flex items-center justify-center cursor-pointer relative after:content-[''] after:absolute after:-inset-2"
            >
              <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
      </div>

      <div className="absolute -right-10 -bottom-10 w-60 h-60 bg-white/10 rounded-full blur-xl pointer-events-none" />
    </div>
  );
};
