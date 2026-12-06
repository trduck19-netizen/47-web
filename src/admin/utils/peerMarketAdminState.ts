export type PeerSliceStatus = 'loading' | 'ready' | 'error';

export interface PeerSliceState {
  status: PeerSliceStatus;
  error?: string;
}

export interface PeerMarketConfigPayload {
  enabled: boolean;
  allow_create: boolean;
  pilot_open_all_sellers: boolean;
  pilot_seller_ids: string[];
  default_hold_hours: number;
  default_offer_ttl_hours: number;
}

export const PEER_CONFIG_MIN_HOLD_HOURS = 1;
export const PEER_CONFIG_MAX_HOLD_HOURS = 168;
export const PEER_CONFIG_MIN_OFFER_TTL_HOURS = 1;
export const PEER_CONFIG_MAX_OFFER_TTL_HOURS = 72;

export function validatePeerConfigPayloadStrict(
  c: any
): { ok: true; config: PeerMarketConfigPayload } | { ok: false; error: string } {
  if (!c || typeof c !== 'object' || Array.isArray(c)) {
    return { ok: false, error: 'Invalid peer market configuration object' };
  }
  if (
    typeof c.enabled !== 'boolean' ||
    typeof c.allow_create !== 'boolean' ||
    typeof c.pilot_open_all_sellers !== 'boolean'
  ) {
    return { ok: false, error: 'Invalid peer market boolean flags in configuration schema' };
  }
  if (
    typeof c.default_hold_hours !== 'number' ||
    !Number.isInteger(c.default_hold_hours) ||
    c.default_hold_hours < PEER_CONFIG_MIN_HOLD_HOURS ||
    c.default_hold_hours > PEER_CONFIG_MAX_HOLD_HOURS
  ) {
    return {
      ok: false,
      error: `default_hold_hours must be an integer between ${PEER_CONFIG_MIN_HOLD_HOURS} and ${PEER_CONFIG_MAX_HOLD_HOURS}`,
    };
  }
  if (
    typeof c.default_offer_ttl_hours !== 'number' ||
    !Number.isInteger(c.default_offer_ttl_hours) ||
    c.default_offer_ttl_hours < PEER_CONFIG_MIN_OFFER_TTL_HOURS ||
    c.default_offer_ttl_hours > PEER_CONFIG_MAX_OFFER_TTL_HOURS
  ) {
    return {
      ok: false,
      error: `default_offer_ttl_hours must be an integer between ${PEER_CONFIG_MIN_OFFER_TTL_HOURS} and ${PEER_CONFIG_MAX_OFFER_TTL_HOURS}`,
    };
  }
  if (!Array.isArray(c.pilot_seller_ids)) {
    return { ok: false, error: 'pilot_seller_ids must be an array of valid seller IDs' };
  }
  const cleanIds: string[] = [];
  const seen = new Set<string>();
  for (const id of c.pilot_seller_ids) {
    if (typeof id !== 'string') {
      return { ok: false, error: 'Every entry in pilot_seller_ids must be a string' };
    }
    const trimmed = id.trim();
    if (trimmed.length < 1 || trimmed.length > 120) {
      return { ok: false, error: 'Every entry in pilot_seller_ids must be 1..120 characters' };
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      cleanIds.push(trimmed);
    }
  }

  return {
    ok: true,
    config: {
      enabled: c.enabled,
      allow_create: c.allow_create,
      pilot_open_all_sellers: c.pilot_open_all_sellers,
      pilot_seller_ids: cleanIds,
      default_hold_hours: c.default_hold_hours,
      default_offer_ttl_hours: c.default_offer_ttl_hours,
    },
  };
}

export type PeerSaveOutcomeKind = 'write_failed' | 'unverified' | 'conflict' | 'forbidden' | 'validation';

export interface PeerSaveFeedbackState {
  kind: PeerSaveOutcomeKind;
  errorCode?: string;
  serverMessage?: string;
}

export function arePeerConfigsEqual(a: PeerMarketConfigPayload, b: PeerMarketConfigPayload): boolean {
  if (
    a.enabled !== b.enabled ||
    a.allow_create !== b.allow_create ||
    a.pilot_open_all_sellers !== b.pilot_open_all_sellers ||
    a.default_hold_hours !== b.default_hold_hours ||
    a.default_offer_ttl_hours !== b.default_offer_ttl_hours ||
    a.pilot_seller_ids.length !== b.pilot_seller_ids.length
  ) {
    return false;
  }
  for (let i = 0; i < a.pilot_seller_ids.length; i++) {
    if (a.pilot_seller_ids[i] !== b.pilot_seller_ids[i]) return false;
  }
  return true;
}

export function classifyPeerSaveFailure(status: number, json: any): PeerSaveOutcomeKind {
  const outcome = typeof json?.outcome === 'string' ? json.outcome : '';
  const code = typeof json?.error_code === 'string' ? json.error_code : '';

  if (
    status === 503 ||
    outcome === 'unverified' ||
    code === 'PEER_CONFIG_WRITE_UNVERIFIED' ||
    json?.recheck_required === true
  ) {
    return 'unverified';
  }
  if (
    status === 409 ||
    outcome === 'conflict' ||
    code === 'PEER_CONFIG_CONFLICT' ||
    code === 'CORRUPT_PEER_MARKET_CONFIG'
  ) {
    return 'conflict';
  }
  if (
    status === 401 ||
    status === 403 ||
    outcome === 'forbidden' ||
    code.startsWith('FORBIDDEN') ||
    code === 'ADMIN_UNAUTHORIZED'
  ) {
    return 'forbidden';
  }
  if (
    status === 400 ||
    outcome === 'validation' ||
    code.startsWith('INVALID_')
  ) {
    return 'validation';
  }
  return 'write_failed';
}

export function validatePeerConfigResponse(
  resOk: boolean,
  json: any
): { ok: true; config: PeerMarketConfigPayload; configVersion?: string; metrics?: any } | { ok: false; error: string } {
  if (!resOk || !json || json.success !== true || !json.config || typeof json.config !== 'object') {
    return { ok: false, error: String(json?.error || 'Failed to load peer market configuration') };
  }
  const checked = validatePeerConfigPayloadStrict(json.config);
  if (!checked.ok) {
    return { ok: false, error: checked.error };
  }
  const configVersion =
    typeof json.config_version === 'string' && json.config_version.trim().length > 0
      ? json.config_version.trim()
      : undefined;
  return {
    ok: true,
    config: checked.config,
    configVersion,
    metrics: json.metrics,
  };
}

export function validatePeerSellersResponse(
  resOk: boolean,
  json: any
): { ok: true; sellers: any[] } | { ok: false; error: string } {
  if (!resOk || !json || json.success !== true || !Array.isArray(json.sellers)) {
    return { ok: false, error: String(json?.error || 'Failed to load eligible pilot sellers') };
  }
  return { ok: true, sellers: json.sellers };
}

export function validatePeerReportsResponse(
  resOk: boolean,
  json: any
): { ok: true; reports: any[] } | { ok: false; error: string } {
  if (!resOk || !json || json.success !== true || !Array.isArray(json.reports)) {
    return { ok: false, error: String(json?.error || 'Failed to load peer market incident reports') };
  }
  return { ok: true, reports: json.reports };
}

export function canEditPeerConfigFields(configSlice: PeerSliceState): boolean {
  return configSlice.status === 'ready';
}

export function canEditPeerPilotSellers(
  configSlice: PeerSliceState,
  sellersSlice: PeerSliceState
): boolean {
  return configSlice.status === 'ready' && sellersSlice.status === 'ready';
}

/**
 * Save is strictly blocked unless BOTH live server config AND eligible sellers list
 * have loaded with valid schemas (reports slice errors do NOT block saving config),
 * and no unverified/conflict reconciliation action is pending.
 */
export function canSavePeerConfig(
  configSlice: PeerSliceState,
  sellersSlice: PeerSliceState,
  saving: boolean,
  saveBlockedForRecovery = false
): boolean {
  return !saving && !saveBlockedForRecovery && configSlice.status === 'ready' && sellersSlice.status === 'ready';
}
