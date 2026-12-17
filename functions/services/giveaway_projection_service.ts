/**
 * Unified Giveaway Public Projection Service (A8)
 *
 * Applies a strict field allowlist immediately before returning giveaway payloads
 * across D1, system_settings, static fallback JSON, and cached responses.
 * Public responses NEVER include codes_pool, claim_history, or private admin metadata.
 */

export const EXCLUDED_LEGACY_GIVEAWAY_IDS = new Set([
  'gw_alienware_vaultbreakers',
  'gw_garena_delta_force',
]);

function isGiveawayClosed(gw: any): boolean {
  return (
    gw?.is_active === false ||
    gw?.is_active === 0 ||
    gw?.is_active === '0' ||
    gw?.status === 'PAUSED' ||
    gw?.status === 'CLOSED'
  );
}

function resolveRawRemainingCount(gw: any): number {
  if (Array.isArray(gw?.codes_pool) && gw.codes_pool.length > 0) {
    return gw.codes_pool.length;
  }
  if (gw?.remaining_codes !== undefined && gw?.remaining_codes !== null && Number.isFinite(Number(gw.remaining_codes))) {
    return Math.max(0, Number(gw.remaining_codes));
  }
  if (Array.isArray(gw?.codes_pool)) {
    return gw.codes_pool.length;
  }
  return 0;
}

/**
 * Strict allowlist projection for public (unauthenticated) giveaway responses.
 * Guaranteed to never expose codes_pool or claim_history.
 */
export function projectGiveawayForPublic(gw: any, options?: { lean?: boolean }): Record<string, any> {
  const closed = isGiveawayClosed(gw);
  const rawRemaining = resolveRawRemainingCount(gw);
  const claimedCount = Math.max(0, Number(gw?.claimed_codes ?? 0) || 0);
  const totalCount =
    gw?.total_codes !== undefined && gw?.total_codes !== null && Number(gw.total_codes) > 0
      ? Number(gw.total_codes)
      : rawRemaining + claimedCount;
  const slug = String(gw?.game_slug || '');
  const defaultIcon = slug ? `/game_icons/${slug}.webp` : '';

  const base: Record<string, any> = {
    id: String(gw?.id || ''),
    title: String(gw?.title || ''),
    game_slug: slug,
    game_name: String(gw?.game_name || ''),
    description: String(gw?.description || ''),
    rewards: String(gw?.rewards || 'Giftcode'),
    total_codes: totalCount,
    remaining_codes: closed ? 0 : rawRemaining,
    claimed_codes: claimedCount,
    virtual_claimed_offset: Number(gw?.virtual_claimed_offset ?? 0) || 0,
    show_claimed_count: gw?.show_claimed_count !== false,
    show_remaining_count: gw?.show_remaining_count !== false,
    start_time: gw?.start_time ?? null,
    end_time: gw?.end_time ?? null,
    is_active: !closed,
    status: gw?.status === 'ENDED' ? 'ENDED' : closed ? 'PAUSED' : 'ACTIVE',
    cover_image_url: String(gw?.cover_image_url || gw?.game_icon_url || defaultIcon),
    game_icon_url: String(gw?.game_icon_url || gw?.cover_image_url || defaultIcon),
    fomo_anchor_time: gw?.fomo_anchor_time ?? null,
    custom_banner_enabled: Boolean(
      gw?.custom_banner_enabled || (gw?.custom_banner_link && String(gw.custom_banner_link).trim() !== '')
    ),
    custom_banner_text: String(gw?.custom_banner_text || 'Join our official community group here'),
    custom_banner_link: String(gw?.custom_banner_link || ''),
    last_claimer_name: String(gw?.last_claimer_name || ''),
  };

  if (options?.lean) {
    return base;
  }

  return {
    ...base,
    use_template: gw?.use_template !== false,
    min_account_age_days: Number(gw?.min_account_age_days ?? gw?.minAccountAgeDays ?? 0) || 0,
    max_per_user: Number(gw?.max_per_user ?? gw?.maxPerUser ?? 1) || 1,
    max_per_ip: Number(gw?.max_per_ip ?? gw?.maxPerIp ?? 1) || 1,
    cooldown_hours: Number(gw?.cooldown_hours ?? gw?.cooldownHours ?? 0) || 0,
    cooldown_minutes:
      Number(
        gw?.cooldown_minutes ??
          (gw?.cooldown_hours
            ? Number(gw.cooldown_hours) * 60
            : gw?.cooldownHours
              ? Number(gw.cooldownHours) * 60
              : 0)
      ) || 0,
    global_cooldown_seconds: Number(gw?.global_cooldown_seconds ?? gw?.globalCooldownSeconds ?? 0) || 0,
    enable_waiting_room: gw?.enable_waiting_room !== false,
    waiting_users_min: Number(gw?.waiting_users_min ?? 0) || 0,
    waiting_users_max: Number(gw?.waiting_users_max ?? 0) || 0,
    custom_cooldown_msg: String(gw?.custom_cooldown_msg || ''),
    custom_success_msg: String(gw?.custom_success_msg || ''),
    custom_out_of_stock_msg: String(gw?.custom_out_of_stock_msg || ''),
    last_global_claim_at: String(gw?.last_global_claim_at || ''),
    virtual_claimed_updated_at: gw?.virtual_claimed_updated_at ?? null,
    virtual_remaining_addition:
      gw?.virtual_remaining_addition !== undefined ? Number(gw.virtual_remaining_addition) : undefined,
    virtual_remaining_current:
      gw?.virtual_remaining_current !== undefined ? Number(gw.virtual_remaining_current) : undefined,
    created_at: gw?.created_at || null,
    updated_at: gw?.updated_at || gw?.created_at || null,
  };
}

/**
 * Admin projection preserves codes_pool and claim_history alongside normalized fields.
 */
export function projectGiveawayForAdmin(gw: any): Record<string, any> {
  const closed = isGiveawayClosed(gw);
  const rawRemaining = resolveRawRemainingCount(gw);
  const claimedCount = Math.max(0, Number(gw?.claimed_codes ?? 0) || 0);
  const totalCount =
    gw?.total_codes !== undefined && gw?.total_codes !== null && Number(gw.total_codes) > 0
      ? Number(gw.total_codes)
      : rawRemaining + claimedCount;

  return {
    ...projectGiveawayForPublic(gw, { lean: false }),
    remaining_codes: rawRemaining,
    total_codes: totalCount,
    codes_pool: Array.isArray(gw?.codes_pool) ? gw.codes_pool : [],
    claim_history: Array.isArray(gw?.claim_history) ? gw.claim_history : [],
    is_active: !closed,
    status: gw?.status === 'ENDED' ? 'ENDED' : closed ? 'PAUSED' : 'ACTIVE',
  };
}

export interface ProjectGiveawayListOptions {
  authorized: boolean;
  deletedSet?: Set<string>;
  excludeEnded?: boolean;
  lean?: boolean;
}

export function projectGiveawayList(
  list: any[],
  options: ProjectGiveawayListOptions
): Record<string, any>[] {
  const deletedSet = options.deletedSet;
  const excludeEnded = options.excludeEnded !== false;

  return (Array.isArray(list) ? list : [])
    .filter((g: any) => {
      if (!g || typeof g !== 'object' || !g.id) return false;
      const id = String(g.id);
      if (EXCLUDED_LEGACY_GIVEAWAY_IDS.has(id)) return false;
      if (deletedSet && deletedSet.has(id)) return false;
      if (excludeEnded && g.status === 'ENDED') return false;
      return true;
    })
    .map((gw: any) =>
      options.authorized
        ? projectGiveawayForAdmin(gw)
        : projectGiveawayForPublic(gw, { lean: options.lean })
    )
    .sort((a: any, b: any) => {
      const inStockA = (Number(a.remaining_codes) || 0) > 0 ? 1 : 0;
      const inStockB = (Number(b.remaining_codes) || 0) > 0 ? 1 : 0;
      if (inStockA !== inStockB) return inStockB - inStockA;
      if (inStockA > 0 && a.remaining_codes !== b.remaining_codes) {
        return (Number(b.remaining_codes) || 0) - (Number(a.remaining_codes) || 0);
      }
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0;
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0;
      return timeB - timeA;
    });
}
