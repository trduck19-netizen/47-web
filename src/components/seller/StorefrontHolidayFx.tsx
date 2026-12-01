import React from 'react';
import {
  getStorefrontBannerPreset,
  isHolidayPresetId,
} from './storefrontThemes';

interface HolidayEmblemSvgProps {
  presetId?: string | null;
  size?: 'mini' | 'sm' | 'lg';
  className?: string;
}

/**
 * Lightweight inline vector festival emblems (0 KB external assets) for Marketplace badges,
 * Seller Storefront Studio previews, and Storefront Heroes.
 */
export const HolidayEmblemSvg: React.FC<HolidayEmblemSvgProps> = ({
  presetId,
  size = 'lg',
  className = '',
}) => {
  const cls =
    size === 'mini'
      ? `w-3.5 h-3.5 shrink-0 ${className}`
      : size === 'sm'
      ? `w-11 h-11 shrink-0 ${className}`
      : `w-20 h-20 sm:w-24 sm:h-24 shrink-0 ${className}`;

  if (presetId === 'lunar_tet') {
    return (
      <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-swing drop-shadow-[0_6px_14px_rgba(245,158,11,0.45)]`} aria-hidden="true">
        <line x1="60" y1="4" x2="60" y2="20" stroke="#fde047" strokeWidth="4" />
        <rect x="44" y="18" width="32" height="8" rx="3" fill="#f59e0b" />
        <ellipse cx="60" cy="56" rx="34" ry="30" fill="#dc2626" stroke="#fde047" strokeWidth="3" />
        <ellipse cx="60" cy="56" rx="18" ry="30" fill="none" stroke="#fbbf24" strokeWidth="1.5" />
        <line x1="60" y1="26" x2="60" y2="86" stroke="#fbbf24" strokeWidth="1.5" />
        <circle cx="60" cy="56" r="12" fill="#fef08a" />
        <circle cx="60" cy="56" r="6" fill="#dc2626" />
        <rect x="44" y="84" width="32" height="8" rx="3" fill="#f59e0b" />
        <line x1="52" y1="92" x2="50" y2="112" stroke="#f59e0b" strokeWidth="3" />
        <line x1="60" y1="92" x2="60" y2="116" stroke="#ef4444" strokeWidth="3.5" />
        <line x1="68" y1="92" x2="70" y2="112" stroke="#f59e0b" strokeWidth="3" />
      </svg>
    );
  }

  if (presetId === 'christmas_winter') {
    return (
      <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-float drop-shadow-[0_6px_14px_rgba(56,189,248,0.45)]`} aria-hidden="true">
        <polygon points="60,8 65,20 78,20 68,28 72,40 60,32 48,40 52,28 42,20 55,20" fill="#fde047" stroke="#fff" strokeWidth="1" />
        <polygon points="60,26 86,58 34,58" fill="#16a34a" stroke="#bbf7d0" strokeWidth="1.8" />
        <polygon points="60,44 96,80 24,80" fill="#15803d" stroke="#bbf7d0" strokeWidth="1.8" />
        <polygon points="60,64 104,100 16,100" fill="#166534" stroke="#86efac" strokeWidth="1.8" />
        <rect x="52" y="100" width="16" height="14" rx="2" fill="#92400e" />
        <circle cx="52" cy="50" r="4" fill="#ef4444" />
        <circle cx="70" cy="68" r="4.5" fill="#fde047" />
        <circle cx="44" cy="74" r="4" fill="#38bdf8" />
        <circle cx="76" cy="90" r="4.5" fill="#ef4444" />
      </svg>
    );
  }

  if (presetId === 'black_friday') {
    return (
      <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-float drop-shadow-[0_6px_14px_rgba(250,204,21,0.55)]`} aria-hidden="true">
        <polygon points="66,10 26,64 56,64 46,110 94,52 62,52" fill="#facc15" stroke="#ef4444" strokeWidth="3.5" />
        <circle cx="24" cy="28" r="5" fill="#ef4444" />
        <circle cx="96" cy="92" r="6" fill="#facc15" />
      </svg>
    );
  }

  if (presetId === 'halloween_night') {
    return (
      <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-float drop-shadow-[0_6px_14px_rgba(249,115,22,0.55)]`} aria-hidden="true">
        <path d="M56,22 Q62,8 70,16" fill="none" stroke="#16a34a" strokeWidth="6" strokeLinecap="round" />
        <ellipse cx="60" cy="68" rx="44" ry="34" fill="#ea580c" stroke="#fdba74" strokeWidth="2.5" />
        <ellipse cx="60" cy="68" rx="26" ry="34" fill="#f97316" stroke="#c2410c" strokeWidth="1.8" />
        <polygon points="40,56 50,50 48,62" fill="#fef08a" />
        <polygon points="80,56 70,50 72,62" fill="#fef08a" />
        <path d="M38,78 L46,84 L54,78 L60,84 L66,78 L74,84 L82,78" fill="none" stroke="#fef08a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    );
  }

  if (presetId === 'valentine_love') {
    return (
      <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-float drop-shadow-[0_6px_14px_rgba(244,63,94,0.55)]`} aria-hidden="true">
        <defs>
          <linearGradient id="wcgRubyHeartGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#fda4af" />
            <stop offset="50%" stopColor="#e11d48" />
            <stop offset="100%" stopColor="#881337" />
          </linearGradient>
        </defs>
        <path
          d="M60,104 C60,104 14,74 14,42 C14,24 28,14 43,14 C52,14 57,19 60,26 C63,19 68,14 77,14 C92,14 106,24 106,42 C106,74 60,104 60,104 Z"
          fill="url(#wcgRubyHeartGrad)"
          stroke="#ffe4e6"
          strokeWidth="3"
        />
        <polygon points="60,26 42,46 60,92 78,46" fill="rgba(255,255,255,0.22)" />
        <circle cx="34" cy="36" r="5" fill="rgba(255,255,255,0.65)" />
      </svg>
    );
  }

  // new_year_gala (or fallback festive emblem)
  return (
    <svg viewBox="0 0 120 120" className={`${cls} wcg-fest-float drop-shadow-[0_6px_14px_rgba(251,191,36,0.5)]`} aria-hidden="true">
      <g stroke="#fbbf24" strokeWidth="3" strokeLinecap="round">
        <line x1="60" y1="12" x2="60" y2="34" />
        <line x1="60" y1="86" x2="60" y2="108" />
        <line x1="12" y1="60" x2="34" y2="60" />
        <line x1="86" y1="60" x2="108" y2="60" />
        <line x1="26" y1="26" x2="42" y2="42" />
        <line x1="78" y1="78" x2="94" y2="94" />
        <line x1="94" y1="26" x2="78" y2="42" />
        <line x1="42" y1="78" x2="26" y2="94" />
      </g>
      <circle cx="60" cy="60" r="15" fill="#fde047" stroke="#38bdf8" strokeWidth="3" />
      <circle cx="24" cy="24" r="4" fill="#38bdf8" />
      <circle cx="96" cy="24" r="4" fill="#f472b6" />
      <circle cx="24" cy="96" r="4" fill="#f472b6" />
      <circle cx="96" cy="96" r="4" fill="#38bdf8" />
    </svg>
  );
};

interface HolidayParticlesLayerProps {
  presetId?: string | null;
  paused?: boolean;
}

/**
 * Compositor-only GPU particle overlay inside the Storefront Hero banner.
 * Disabled gracefully when `paused === true` or OS prefers reduced motion.
 */
export const HolidayParticlesLayer: React.FC<HolidayParticlesLayerProps> = ({
  presetId,
  paused = false,
}) => {
  if (paused || !isHolidayPresetId(presetId)) return null;
  const preset = getStorefrontBannerPreset(presetId);
  const particles = preset.particles || ['✨'];
  const isRise = preset.particleDirection === 'rise';
  const leftPositions = ['left-[10%]', 'left-[35%]', 'left-[64%]', 'left-[88%]'];

  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden select-none" aria-hidden="true">
      {leftPositions.map((posCls, idx) => (
        <span
          key={posCls}
          className={`absolute ${posCls} -top-4 text-lg sm:text-xl ${
            isRise ? `wcg-fest-rise-${(idx % 3) + 1}` : `wcg-fest-fall-${idx + 1}`
          }`}
        >
          {particles[idx % particles.length]}
        </span>
      ))}
    </div>
  );
};
