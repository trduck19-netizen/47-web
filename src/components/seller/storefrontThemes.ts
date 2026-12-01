/**
 * Storefront Banner & Holiday Theme Engine (Shared across Backend Workers, Seller Studio, PublicStoreView & UniversalMallView)
 * Pure TypeScript (no DOM / React dependencies) so Cloudflare Edge Workers can share exact validation & schedule resolution.
 */

export type BrandBannerPresetId =
  | 'shopee_flame'
  | 'aurora_indigo'
  | 'cyber_emerald'
  | 'royal_violet'
  | 'crimson_gaming'
  | 'gold_luxury';

export type HolidayBannerPresetId =
  | 'lunar_tet'
  | 'christmas_winter'
  | 'black_friday'
  | 'halloween_night'
  | 'valentine_love'
  | 'new_year_gala';

export type StorefrontBannerPresetId =
  | BrandBannerPresetId
  | HolidayBannerPresetId
  | 'auto_holiday';

export type HolidayScheduleMode = 'always' | 'scheduled' | 'off';

export interface AdminHolidayGateResult {
  allowed: boolean;
  reason: 'ALWAYS_OPEN' | 'IN_SCHEDULE_WINDOW' | 'BEFORE_SCHEDULE' | 'AFTER_SCHEDULE' | 'INVALID_SCHEDULE' | 'ADMIN_DISABLED';
  scheduleMode: HolidayScheduleMode;
  themesEnabled: boolean;
  activeFrom: string;
  activeUntil: string;
  allowedPresets: HolidayBannerPresetId[];
}

export interface StorefrontBannerPreset {
  id: BrandBannerPresetId | HolidayBannerPresetId;
  category: 'brand' | 'holiday';
  labelVi: string;
  labelEn: string;
  seasonVi?: string;
  seasonEn?: string;
  tagText: string;
  gradientClass: string;
  meshOverlay: string;
  accentHex: string;
  primaryHex: string;
  pillClass: string;
  ringClass: string;
  shelfCardClass: string;
  shelfBadgeClass: string;
  heroBorderGradient?: string;
  particles?: string[];
  particleDirection?: 'fall' | 'rise';
  forceDarkHero?: boolean;
}

export const DEFAULT_STOREFRONT_BANNER_PRESET: BrandBannerPresetId = 'aurora_indigo';

export const BRAND_BANNER_PRESETS: StorefrontBannerPreset[] = [
  {
    id: 'aurora_indigo',
    category: 'brand',
    labelVi: 'Aurora Indigo (Chuyên Nghiệp)',
    labelEn: 'Aurora Indigo (Flagship)',
    tagText: 'MALL',
    gradientClass: 'from-slate-900 via-indigo-900 to-blue-800',
    meshOverlay:
      'radial-gradient(circle at 18% 25%, rgba(99,102,241,0.45), transparent 52%), radial-gradient(circle at 82% 75%, rgba(56,189,248,0.35), transparent 50%)',
    accentHex: '#4f46e5',
    primaryHex: '#4f46e5',
    pillClass: 'bg-indigo-500/20 text-indigo-100 border-indigo-300/30',
    ringClass: 'ring-indigo-500',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
  {
    id: 'shopee_flame',
    category: 'brand',
    labelVi: 'Shopee Mall Cam Rực',
    labelEn: 'Mall Flame Orange',
    tagText: 'MALL',
    gradientClass: 'from-[#d73211] via-[#ee4d2d] to-amber-500',
    meshOverlay:
      'radial-gradient(circle at 15% 20%, rgba(255,237,213,0.28), transparent 48%), radial-gradient(circle at 88% 80%, rgba(251,191,36,0.35), transparent 52%)',
    accentHex: '#ee4d2d',
    primaryHex: '#ee4d2d',
    pillClass: 'bg-white/20 text-white border-white/30',
    ringClass: 'ring-[#ee4d2d]',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
  {
    id: 'cyber_emerald',
    category: 'brand',
    labelVi: 'Fintech Ngọc Lục Bảo',
    labelEn: 'Cyber Emerald Fintech',
    tagText: 'FINTECH',
    gradientClass: 'from-emerald-950 via-teal-900 to-emerald-700',
    meshOverlay:
      'radial-gradient(circle at 20% 25%, rgba(16,185,129,0.42), transparent 50%), radial-gradient(circle at 85% 70%, rgba(45,212,191,0.32), transparent 52%)',
    accentHex: '#059669',
    primaryHex: '#059669',
    pillClass: 'bg-emerald-400/20 text-emerald-100 border-emerald-300/30',
    ringClass: 'ring-emerald-500',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
  {
    id: 'royal_violet',
    category: 'brand',
    labelVi: 'Hoàng Gia Tím Sapphire',
    labelEn: 'Royal Violet',
    tagText: 'ROYAL',
    gradientClass: 'from-[#2e1065] via-purple-900 to-fuchsia-800',
    meshOverlay:
      'radial-gradient(circle at 16% 30%, rgba(192,132,252,0.42), transparent 50%), radial-gradient(circle at 84% 72%, rgba(244,114,182,0.32), transparent 52%)',
    accentHex: '#7c3aed',
    primaryHex: '#7c3aed',
    pillClass: 'bg-purple-400/20 text-purple-100 border-purple-300/30',
    ringClass: 'ring-purple-500',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
  {
    id: 'crimson_gaming',
    category: 'brand',
    labelVi: 'Esports Đỏ Đen',
    labelEn: 'Esports Crimson',
    tagText: 'ESPORTS',
    gradientClass: 'from-zinc-950 via-rose-950 to-red-800',
    meshOverlay:
      'radial-gradient(circle at 22% 28%, rgba(244,63,94,0.45), transparent 52%), radial-gradient(circle at 85% 75%, rgba(251,146,60,0.3), transparent 50%)',
    accentHex: '#e11d48',
    primaryHex: '#e11d48',
    pillClass: 'bg-rose-500/25 text-rose-100 border-rose-300/30',
    ringClass: 'ring-rose-500',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
  {
    id: 'gold_luxury',
    category: 'brand',
    labelVi: 'VIP Vàng Ánh Kim',
    labelEn: 'Luxury Gold VIP',
    tagText: 'LUXURY',
    gradientClass: 'from-stone-950 via-amber-950 to-yellow-800',
    meshOverlay:
      'radial-gradient(circle at 18% 22%, rgba(251,191,36,0.38), transparent 50%), radial-gradient(circle at 82% 78%, rgba(245,158,11,0.32), transparent 50%)',
    accentHex: '#d97706',
    primaryHex: '#d97706',
    pillClass: 'bg-amber-400/20 text-amber-100 border-amber-300/30',
    ringClass: 'ring-amber-500',
    shelfCardClass: '',
    shelfBadgeClass: '',
  },
];

export const HOLIDAY_BANNER_PRESETS: StorefrontBannerPreset[] = [
  {
    id: 'lunar_tet',
    category: 'holiday',
    labelVi: 'Tết Nguyên Đán Vàng Đỏ',
    labelEn: 'Lunar New Year Gold & Crimson',
    seasonVi: '14/01 – 20/02',
    seasonEn: 'Jan 14 – Feb 20',
    tagText: 'TẾT VIP',
    gradientClass: 'from-[#450a0a] via-[#991b1b] to-[#92400e]',
    meshOverlay:
      'radial-gradient(circle at 15% 20%, rgba(251,191,36,0.45), transparent 52%), radial-gradient(circle at 85% 78%, rgba(239,68,68,0.4), transparent 50%)',
    accentHex: '#f59e0b',
    primaryHex: '#dc2626',
    pillClass: 'bg-amber-400/25 text-amber-100 border-amber-300/50',
    ringClass: 'ring-amber-500',
    shelfCardClass: 'ring-2 ring-amber-400/85 border-red-500/80 shadow-[0_4px_14px_-4px_rgba(245,158,11,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-red-600 to-amber-500 text-white border border-amber-200/70',
    heroBorderGradient: 'linear-gradient(125deg, #dc2626, #fbbf24, #ef4444, #fde047, #dc2626)',
    particles: ['🏮', '🌼', '🧧', '✨'],
    particleDirection: 'fall',
  },
  {
    id: 'christmas_winter',
    category: 'holiday',
    labelVi: 'Giáng Sinh Tuyết Rơi Pha Lê',
    labelEn: 'Christmas Snowfall & Crystal',
    seasonVi: '03/12 – 26/12',
    seasonEn: 'Dec 03 – Dec 26',
    tagText: 'NOEL 3D',
    gradientClass: 'from-[#062c22] via-[#14532d] to-[#7f1d1d]',
    meshOverlay:
      'radial-gradient(circle at 18% 22%, rgba(56,189,248,0.4), transparent 50%), radial-gradient(circle at 85% 75%, rgba(248,113,113,0.35), transparent 52%)',
    accentHex: '#38bdf8',
    primaryHex: '#16a34a',
    pillClass: 'bg-sky-400/20 text-sky-100 border-sky-300/45',
    ringClass: 'ring-emerald-500',
    shelfCardClass: 'ring-2 ring-sky-400/85 border-emerald-500/80 shadow-[0_4px_14px_-4px_rgba(56,189,248,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-emerald-600 via-red-600 to-sky-500 text-white border border-sky-200/70',
    heroBorderGradient: 'linear-gradient(125deg, #dc2626, #22c55e, #e0f2fe, #ef4444, #38bdf8)',
    particles: ['❄️', '🎄', '🎁', '⭐'],
    particleDirection: 'fall',
  },
  {
    id: 'black_friday',
    category: 'holiday',
    labelVi: 'Black Friday Tia Chớp Neon',
    labelEn: 'Black Friday Lightning Surge',
    seasonVi: '20/11 – 02/12',
    seasonEn: 'Nov 20 – Dec 02',
    tagText: 'BLACK FRIDAY',
    gradientClass: 'from-zinc-950 via-[#450a0a] to-zinc-900',
    meshOverlay:
      'radial-gradient(circle at 20% 25%, rgba(250,204,21,0.38), transparent 48%), radial-gradient(circle at 82% 75%, rgba(239,68,68,0.45), transparent 52%)',
    accentHex: '#facc15',
    primaryHex: '#ef4444',
    pillClass: 'bg-yellow-400/25 text-yellow-100 border-yellow-300/50',
    ringClass: 'ring-yellow-400',
    shelfCardClass: 'ring-2 ring-yellow-400/90 border-red-600/90 shadow-[0_4px_14px_-4px_rgba(250,204,21,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-zinc-950 via-red-600 to-amber-500 text-yellow-300 border border-yellow-400/70',
    heroBorderGradient: 'linear-gradient(125deg, #09090b, #ef4444, #facc15, #ef4444, #09090b)',
    particles: ['⚡', '🔥', '💥', '🏷️'],
    particleDirection: 'fall',
    forceDarkHero: true,
  },
  {
    id: 'halloween_night',
    category: 'holiday',
    labelVi: 'Halloween Bí Ngô & Phù Thủy',
    labelEn: 'Halloween Pumpkin & Arcane',
    seasonVi: '20/10 – 02/11',
    seasonEn: 'Oct 20 – Nov 02',
    tagText: 'HALLOWEEN',
    gradientClass: 'from-[#1e0b36] via-[#3b0764] to-[#7c2d12]',
    meshOverlay:
      'radial-gradient(circle at 18% 25%, rgba(251,146,60,0.42), transparent 50%), radial-gradient(circle at 85% 75%, rgba(168,85,247,0.45), transparent 52%)',
    accentHex: '#fb923c',
    primaryHex: '#9333ea',
    pillClass: 'bg-orange-400/25 text-orange-100 border-orange-300/45',
    ringClass: 'ring-orange-500',
    shelfCardClass: 'ring-2 ring-orange-400/85 border-purple-500/85 shadow-[0_4px_14px_-4px_rgba(251,146,60,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-purple-700 to-orange-500 text-white border border-orange-200/70',
    heroBorderGradient: 'linear-gradient(125deg, #f97316, #7e22ce, #10b981, #ea580c, #9333ea)',
    particles: ['🎃', '🦇', '👻', '🍬'],
    particleDirection: 'fall',
    forceDarkHero: true,
  },
  {
    id: 'valentine_love',
    category: 'holiday',
    labelVi: 'Valentine Trái Tim Ruby',
    labelEn: 'Valentine Ruby Romance',
    seasonVi: '12/02 – 15/02',
    seasonEn: 'Feb 12 – Feb 15',
    tagText: 'VALENTINE',
    gradientClass: 'from-[#3f0722] via-[#831843] to-[#9f1239]',
    meshOverlay:
      'radial-gradient(circle at 20% 25%, rgba(244,114,182,0.45), transparent 50%), radial-gradient(circle at 85% 75%, rgba(244,63,94,0.42), transparent 52%)',
    accentHex: '#f43f5e',
    primaryHex: '#ec4899',
    pillClass: 'bg-pink-400/25 text-pink-100 border-pink-300/45',
    ringClass: 'ring-rose-500',
    shelfCardClass: 'ring-2 ring-pink-400/85 border-rose-500/80 shadow-[0_4px_14px_-4px_rgba(244,63,94,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-rose-600 to-pink-500 text-white border border-pink-200/70',
    heroBorderGradient: 'linear-gradient(125deg, #e11d48, #f472b6, #fda4af, #be123c, #fb7185)',
    particles: ['💖', '🌹', '💝', '💎'],
    particleDirection: 'rise',
  },
  {
    id: 'new_year_gala',
    category: 'holiday',
    labelVi: 'Giao Thừa Pháo Hoa Champagne',
    labelEn: 'New Year Fireworks Gala',
    seasonVi: '27/12 – 05/01',
    seasonEn: 'Dec 27 – Jan 05',
    tagText: 'NYE GALA',
    gradientClass: 'from-[#090d24] via-[#172554] to-[#78350f]',
    meshOverlay:
      'radial-gradient(circle at 20% 25%, rgba(251,191,36,0.42), transparent 50%), radial-gradient(circle at 82% 78%, rgba(56,189,248,0.38), transparent 52%)',
    accentHex: '#fbbf24',
    primaryHex: '#2563eb',
    pillClass: 'bg-amber-400/25 text-amber-100 border-amber-300/45',
    ringClass: 'ring-amber-400',
    shelfCardClass: 'ring-2 ring-amber-400/85 border-blue-500/80 shadow-[0_4px_14px_-4px_rgba(251,191,36,0.45)]',
    shelfBadgeClass: 'bg-gradient-to-r from-blue-700 to-amber-500 text-white border border-amber-200/70',
    heroBorderGradient: 'linear-gradient(125deg, #1d4ed8, #fbbf24, #38bdf8, #f59e0b, #1e3a8a)',
    particles: ['🎆', '🥂', '🎇', '✨'],
    particleDirection: 'fall',
    forceDarkHero: true,
  },
];

export const STOREFRONT_BANNER_PRESETS: StorefrontBannerPreset[] = [
  ...BRAND_BANNER_PRESETS,
  ...HOLIDAY_BANNER_PRESETS,
];

export const BRAND_PRESET_IDS: BrandBannerPresetId[] = BRAND_BANNER_PRESETS.map((p) => p.id as BrandBannerPresetId);
export const HOLIDAY_PRESET_IDS: HolidayBannerPresetId[] = HOLIDAY_BANNER_PRESETS.map((p) => p.id as HolidayBannerPresetId);
export const VALID_BANNER_PRESET_IDS: StorefrontBannerPresetId[] = [
  ...BRAND_PRESET_IDS,
  ...HOLIDAY_PRESET_IDS,
  'auto_holiday',
];

const HOLIDAY_PRESET_SET = new Set<string>(HOLIDAY_PRESET_IDS);
const BRAND_PRESET_SET = new Set<string>(BRAND_PRESET_IDS);

export function isHolidayPresetId(presetId?: string | null): presetId is HolidayBannerPresetId {
  return Boolean(presetId && HOLIDAY_PRESET_SET.has(presetId));
}

export function isHolidayOrAutoPresetId(presetId?: string | null): boolean {
  return presetId === 'auto_holiday' || isHolidayPresetId(presetId);
}

export function sanitizeBrandPreset(presetId?: string | null): BrandBannerPresetId {
  if (presetId && BRAND_PRESET_SET.has(presetId)) {
    return presetId as BrandBannerPresetId;
  }
  return DEFAULT_STOREFRONT_BANNER_PRESET;
}

/**
 * Picks the calendar-matched global holiday preset in Vietnam time (UTC+7).
 * Returns null outside defined global festival windows so shops cleanly fall back to their brand theme.
 */
export function resolveCalendarHolidayPreset(now: Date = new Date()): HolidayBannerPresetId | null {
  const vnTime = new Date(now.getTime() + 7 * 60 * 60 * 1000);
  const m = vnTime.getUTCMonth() + 1;
  const d = vnTime.getUTCDate();
  const mmdd = m * 100 + d;

  if (mmdd >= 1227 || mmdd <= 105) return 'new_year_gala';
  if (mmdd >= 212 && mmdd <= 215) return 'valentine_love';
  if (mmdd >= 114 && mmdd <= 220) return 'lunar_tet';
  if (mmdd >= 1020 && mmdd <= 1102) return 'halloween_night';
  if (mmdd >= 1120 && mmdd <= 1202) return 'black_friday';
  if (mmdd >= 1203 && mmdd <= 1226) return 'christmas_winter';
  return null;
}

export function evaluateAdminHolidayGate(
  config: {
    holiday_themes_enabled?: boolean;
    holiday_schedule_mode?: string;
    holiday_active_from?: string;
    holiday_active_until?: string;
    holiday_allowed_presets?: string[];
  } | null | undefined,
  now: Date = new Date()
): AdminHolidayGateResult {
  const themesEnabled = config?.holiday_themes_enabled !== false;
  const rawMode = String(config?.holiday_schedule_mode || 'always');
  const scheduleMode: HolidayScheduleMode =
    rawMode === 'scheduled' || rawMode === 'off' ? rawMode : 'always';
  const activeFrom = String(config?.holiday_active_from || '').trim();
  const activeUntil = String(config?.holiday_active_until || '').trim();

  const rawAllowed = Array.isArray(config?.holiday_allowed_presets)
    ? config!.holiday_allowed_presets.filter((p): p is HolidayBannerPresetId => isHolidayPresetId(p))
    : [];
  const allowedPresets = rawAllowed.length > 0 ? rawAllowed : [...HOLIDAY_PRESET_IDS];

  if (!themesEnabled || scheduleMode === 'off') {
    return {
      allowed: false,
      reason: 'ADMIN_DISABLED',
      scheduleMode,
      themesEnabled,
      activeFrom,
      activeUntil,
      allowedPresets,
    };
  }

  if (scheduleMode === 'scheduled') {
    const fromMs = activeFrom ? Date.parse(activeFrom) : NaN;
    const untilMs = activeUntil ? Date.parse(activeUntil) : NaN;
    const hasFrom = !Number.isNaN(fromMs);
    const hasUntil = !Number.isNaN(untilMs);

    if ((!hasFrom && !hasUntil) || (hasFrom && hasUntil && fromMs > untilMs)) {
      return {
        allowed: false,
        reason: 'INVALID_SCHEDULE',
        scheduleMode,
        themesEnabled,
        activeFrom,
        activeUntil,
        allowedPresets,
      };
    }

    const nowMs = now.getTime();
    if (hasFrom && nowMs < fromMs) {
      return {
        allowed: false,
        reason: 'BEFORE_SCHEDULE',
        scheduleMode,
        themesEnabled,
        activeFrom,
        activeUntil,
        allowedPresets,
      };
    }
    if (hasUntil && nowMs > untilMs) {
      return {
        allowed: false,
        reason: 'AFTER_SCHEDULE',
        scheduleMode,
        themesEnabled,
        activeFrom,
        activeUntil,
        allowedPresets,
      };
    }

    return {
      allowed: true,
      reason: 'IN_SCHEDULE_WINDOW',
      scheduleMode,
      themesEnabled,
      activeFrom,
      activeUntil,
      allowedPresets,
    };
  }

  return {
    allowed: true,
    reason: 'ALWAYS_OPEN',
    scheduleMode,
    themesEnabled,
    activeFrom,
    activeUntil,
    allowedPresets,
  };
}

/**
 * Resolves the effective storefront theme ID to render publicly.
 * Enforces BOTH:
 * 1) Platform Admin master gate + schedule window, AND
 * 2) Per-shop explicit opt-in (`holidayOptIn === true`).
 */
export function resolveEffectiveStorefrontPresetId(params: {
  bannerPreset?: string | null;
  holidayOptIn?: boolean | number | null;
  fallbackBrandPreset?: string | null;
  adminGate?: AdminHolidayGateResult | null;
  now?: Date;
}): BrandBannerPresetId | HolidayBannerPresetId {
  const fallback = sanitizeBrandPreset(
    isHolidayOrAutoPresetId(params.fallbackBrandPreset) ? DEFAULT_STOREFRONT_BANNER_PRESET : params.fallbackBrandPreset
  );
  const rawPreset = String(params.bannerPreset || '').trim();
  const optedIn = params.holidayOptIn === true || Number(params.holidayOptIn) === 1;

  // Brand preset directly chosen and opt-in not active -> always use that brand preset
  if (!optedIn) {
    return isHolidayOrAutoPresetId(rawPreset) ? fallback : sanitizeBrandPreset(rawPreset);
  }

  const gate = params.adminGate || evaluateAdminHolidayGate(undefined, params.now);
  if (!gate.allowed) {
    return isHolidayOrAutoPresetId(rawPreset) ? fallback : sanitizeBrandPreset(rawPreset);
  }

  if (rawPreset === 'auto_holiday') {
    const calPreset = resolveCalendarHolidayPreset(params.now);
    if (calPreset && gate.allowedPresets.includes(calPreset)) {
      return calPreset;
    }
    return fallback;
  }

  if (isHolidayPresetId(rawPreset)) {
    return gate.allowedPresets.includes(rawPreset) ? rawPreset : fallback;
  }

  return sanitizeBrandPreset(rawPreset);
}

export function getStorefrontBannerPreset(presetId?: string | null): StorefrontBannerPreset {
  const resolved = presetId === 'auto_holiday' ? resolveCalendarHolidayPreset() || DEFAULT_STOREFRONT_BANNER_PRESET : presetId;
  const found = STOREFRONT_BANNER_PRESETS.find((p) => p.id === resolved);
  return found || STOREFRONT_BANNER_PRESETS[0];
}
