import React from 'react';
import { useLanguage } from '../context/LanguageContext';
import { useBrand } from '../context/BrandContext';
import { normalizeStorefrontLang, st } from '../i18n/storefrontMultilangText';
import { normalizeAsciiLower } from '../utils/asciiNormalize';

export interface CyberLoaderProps {
  title?: string;
  subText?: string;
  size?: number;
  avatarSize?: number;
  isOverlay?: boolean;
  className?: string;
}

export const CyberLoader: React.FC<CyberLoaderProps> = ({
  title,
  subText,
  size = 180,
  avatarSize,
  isOverlay = false,
  className = '',
}) => {
  const { brand } = useBrand();
  let activeLang = 'en';
  try {
    const langCtx = useLanguage();
    activeLang = normalizeStorefrontLang(langCtx.language);
  } catch {
    if (typeof window !== 'undefined') {
      const p = window.location.pathname.toLowerCase();
      const prefixMatch = p.match(/^\/(vi|en|zh|lo|th|ru)(?=\/|$)/i);
      const queryLang = new URLSearchParams(window.location.search).get('lang');
      activeLang = normalizeStorefrontLang(prefixMatch ? prefixMatch[1] : queryLang);
    }
  }
  const isNonVi = activeLang !== 'vi';

  const dynamicShortUpper = (brand.shortName || brand.brandName || 'PINE MALL').toUpperCase();

  // Automatic multilingual + brand-aware fallback mapping
  let resolvedTitle = title;
  if (!resolvedTitle) {
    resolvedTitle = dynamicShortUpper;
  } else if (resolvedTitle === 'CODE GAME' || resolvedTitle === 'PINE MALL') {
    resolvedTitle = dynamicShortUpper;
  } else if (isNonVi) {
    const titleAscii = normalizeAsciiLower(resolvedTitle);
    if (titleAscii === 'dang giat code...') resolvedTitle = st(activeLang, 'loaderClaimingCode');
    else if (titleAscii === 'dang xu ly don...') resolvedTitle = st(activeLang, 'loaderProcessingOrder');
    else if (titleAscii === 'dang tao ma qr...') resolvedTitle = st(activeLang, 'loaderCreatingQr');
    else if (titleAscii === 'dang xu ly tien ich...') resolvedTitle = st(activeLang, 'loaderProcessingUtility');
    else if (titleAscii === 'dang tai giao dien...') resolvedTitle = st(activeLang, 'loaderLoadingInterface');
  }

  let resolvedSubText = subText;
  if (isNonVi && resolvedSubText) {
    const subAscii = normalizeAsciiLower(resolvedSubText);
    if (subAscii.includes('ket noi kho giftcode cloudflare d1')) {
      resolvedSubText = st(activeLang, 'loaderSubVaultConnect');
    } else if (subAscii.includes('kiem tra so du vi & xuat ma qua tang')) {
      resolvedSubText = st(activeLang, 'loaderSubWalletCheck');
    } else if (subAscii.includes('tam giu ma qua tang trong kho bao mat')) {
      resolvedSubText = st(activeLang, 'loaderSubReserveCode');
    } else if (subAscii.includes('kiem tra vi & xuat ma tien ich')) {
      resolvedSubText = st(activeLang, 'loaderSubUtilityCheck');
    } else if (subAscii.includes('dang nap du lieu')) {
      resolvedSubText = st(activeLang, 'loaderSubLoadingData');
    }
  }

  const calcAvatarSize = avatarSize || Math.round(size * 0.6);
  const letters = resolvedTitle.split('');

  const content = (
    <div className={`flex flex-col items-center justify-center gap-4 text-center select-none ${className}`}>
      {/* 3D Glowing Ring & Center Avatar */}
      <div
        className="loader-wrapper"
        style={{ width: `${size}px`, height: `${size}px` }}
      >
        <div className="loader" />
        <div
          className="loader-center-avatar"
          style={{ width: `${calcAvatarSize}px`, height: `${calcAvatarSize}px` }}
        >
          <img
            src={brand.logoUrl && brand.logoUrl !== '/logo.png' ? brand.logoUrl : '/logo.webp'}
            alt={`${brand.brandName} Logo`}
            className="w-full h-full object-cover rounded-full"
            onError={(e) => {
              const target = e.target as HTMLImageElement;
              target.onerror = null;
              target.src = '/favicon.png';
            }}
          />
        </div>
      </div>

      {/* Bouncing neon letters */}
      {resolvedTitle && (
        <div className="flex flex-wrap items-center justify-center gap-0.5 sm:gap-1 max-w-full px-2 text-sm sm:text-base font-extrabold text-white tracking-widest font-display drop-shadow-[0_0_12px_rgba(139,92,246,0.6)]">
          {letters.map((char, idx) => (
            <span
              key={idx}
              className="loader-letter inline-block"
              style={{ animationDelay: `${(idx % 12) * 0.1}s` }}
            >
              {char === ' ' ? '\u00A0' : char}
            </span>
          ))}
        </div>
      )}

      {/* Subtitle / Status details */}
      {resolvedSubText && (
        <p className="text-xs sm:text-sm text-slate-300/90 font-medium max-w-xs leading-relaxed animate-pulse">
          {resolvedSubText}
        </p>
      )}
    </div>
  );

  if (isOverlay) {
    return (
      <div className="fixed inset-0 z-[200] flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-fade-in pointer-events-auto">
        {content}
      </div>
    );
  }

  return content;
};
