export type ClientTrustTier = 'DIAMOND' | 'TRUSTED' | 'STANDARD' | 'WARNING' | 'HIGH_RISK';

export function resolveTrustScore(raw: unknown, fallback = 70): number {
  if (raw === undefined || raw === null || raw === '') return fallback;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(0, Math.min(100, Math.round(parsed)));
}

export function getClientTrustTier(scoreInput: unknown, fallback = 70): {
  score: number;
  tier: ClientTrustTier;
  badgeClass: string;
} {
  const score = resolveTrustScore(scoreInput, fallback);
  if (score >= 90) {
    return {
      score,
      tier: 'DIAMOND',
      badgeClass: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30',
    };
  }
  if (score >= 75) {
    return {
      score,
      tier: 'TRUSTED',
      badgeClass: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300 border-emerald-500/30',
    };
  }
  if (score >= 60) {
    return {
      score,
      tier: 'STANDARD',
      badgeClass: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
    };
  }
  if (score >= 40) {
    return {
      score,
      tier: 'WARNING',
      badgeClass: 'bg-orange-500/15 text-orange-600 dark:text-orange-300 border-orange-500/30',
    };
  }
  return {
    score,
    tier: 'HIGH_RISK',
    badgeClass: 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30',
  };
}
