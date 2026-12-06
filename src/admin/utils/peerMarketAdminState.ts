export type PeerSliceStatus = 'loading' | 'ready' | 'error';

export interface PeerSliceState {
  status: PeerSliceStatus;
  error?: string;
  missingVersion?: boolean;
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

export function hasValidPeerConfigVersion(raw: unknown): raw is string {
  return typeof raw === 'string' && raw.trim().length > 0;
}

export function clonePeerConfigPayload(c: PeerMarketConfigPayload): PeerMarketConfigPayload {
  return {
    enabled: c.enabled,
    allow_create: c.allow_create,
    pilot_open_all_sellers: c.pilot_open_all_sellers,
    pilot_seller_ids: [...c.pilot_seller_ids],
    default_hold_hours: c.default_hold_hours,
    default_offer_ttl_hours: c.default_offer_ttl_hours,
  };
}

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
  missingVersion?: boolean;
  conflictServerConfig?: PeerMarketConfigPayload;
}

export interface PendingPeerSaveAttempt {
  submittedConfig: PeerMarketConfigPayload;
  baseVersion: string;
  submittedAtMs: number;
}

export type PeerRecheckReconcileDecision =
  | 'confirmed_saved'
  | 'not_persisted_retryable'
  | 'conflict_changed_elsewhere';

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

/**
 * Pure reconciliation decision comparing the freshly read D1 config/version strictly
 * against the frozen submitted attempt (never against a live mutable form draft).
 */
export function reconcilePeerSaveAfterGet(
  attempt: PendingPeerSaveAttempt,
  latestConfig: PeerMarketConfigPayload,
  latestVersion: string
): PeerRecheckReconcileDecision {
  if (arePeerConfigsEqual(latestConfig, attempt.submittedConfig)) {
    return 'confirmed_saved';
  }
  if (latestVersion === attempt.baseVersion) {
    return 'not_persisted_retryable';
  }
  return 'conflict_changed_elsewhere';
}

/**
 * Classifies a non-verified POST /api/admin/peer-market/config outcome:
 * - Unverifiable 2xx (corrupt body / missing config_version) -> 'unverified'
 * - 503 / recheck_required -> 'unverified'
 * - 409 / conflict -> 'conflict'
 * - 401 / 403 -> 'forbidden'
 * - 400 / INVALID_* -> 'validation'
 * - 5xx with explicit trusted pre-write error code -> 'write_failed'
 * - Opaque 5xx (HTML / null / `{ success: false }` without trusted pre-write error code) -> 'unverified'
 */
export function classifyPeerSaveFailure(status: number, json: any): PeerSaveOutcomeKind {
  const outcome = typeof json?.outcome === 'string' ? json.outcome : '';
  const code = typeof json?.error_code === 'string' ? json.error_code : '';

  // 2xx whose body could not be verified (e.g. broken JSON or missing config_version) must reconcile via GET
  if (status >= 200 && status < 300) {
    return 'unverified';
  }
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
  // Only trust 5xx as confirmed non-persisted write failure when server emitted a trusted pre-write error code
  const hasTrustedWriteFailureCode =
    json &&
    json.success === false &&
    (outcome === 'write_failed' ||
      code === 'PEER_CONFIG_WRITE_FAILED' ||
      code === 'DB_UNAVAILABLE');
  if (hasTrustedWriteFailureCode) {
    return 'write_failed';
  }
  return 'unverified';
}

export function validatePeerConfigResponse(
  resOk: boolean,
  json: any,
  options?: { requireVersion?: boolean }
):
  | { ok: true; config: PeerMarketConfigPayload; configVersion?: string; metrics?: any }
  | { ok: false; error: string; missingVersion?: boolean } {
  if (!resOk || !json || json.success !== true || !json.config || typeof json.config !== 'object') {
    return { ok: false, error: String(json?.error || 'Failed to load peer market configuration') };
  }
  const checked = validatePeerConfigPayloadStrict(json.config);
  if (!checked.ok) {
    return { ok: false, error: checked.error };
  }
  const configVersion = hasValidPeerConfigVersion(json.config_version)
    ? json.config_version.trim()
    : undefined;
  if (options?.requireVersion && !configVersion) {
    return {
      ok: false,
      error: 'Missing config_version in peer market configuration response',
      missingVersion: true,
    };
  }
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

export function canEditPeerConfigFields(configSlice: PeerSliceState, lockedForInFlightOrReconcile = false): boolean {
  return configSlice.status === 'ready' && !lockedForInFlightOrReconcile;
}

export function canEditPeerPilotSellers(
  configSlice: PeerSliceState,
  sellersSlice: PeerSliceState,
  lockedForInFlightOrReconcile = false
): boolean {
  return configSlice.status === 'ready' && sellersSlice.status === 'ready' && !lockedForInFlightOrReconcile;
}

/**
 * Save is strictly blocked unless BOTH live server config AND eligible sellers list
 * have loaded with valid schemas (reports slice errors do NOT block saving config),
 * and no unverified/conflict/missing-version reconciliation action is pending.
 */
export function canSavePeerConfig(
  configSlice: PeerSliceState,
  sellersSlice: PeerSliceState,
  saving: boolean,
  saveBlockedForRecovery = false
): boolean {
  return !saving && !saveBlockedForRecovery && configSlice.status === 'ready' && sellersSlice.status === 'ready';
}
