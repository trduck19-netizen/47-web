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

export function validatePeerConfigResponse(
  resOk: boolean,
  json: any
): { ok: true; config: PeerMarketConfigPayload; metrics?: any } | { ok: false; error: string } {
  if (!resOk || !json || json.success !== true || !json.config || typeof json.config !== 'object') {
    return { ok: false, error: String(json?.error || 'Failed to load peer market configuration') };
  }
  const c = json.config;
  if (
    typeof c.enabled !== 'boolean' ||
    typeof c.allow_create !== 'boolean' ||
    !Array.isArray(c.pilot_seller_ids)
  ) {
    return { ok: false, error: 'Invalid peer market configuration schema' };
  }
  return {
    ok: true,
    config: {
      enabled: c.enabled,
      allow_create: c.allow_create,
      pilot_open_all_sellers: Boolean(c.pilot_open_all_sellers),
      pilot_seller_ids: c.pilot_seller_ids.map((id: any) => String(id)).filter(Boolean),
      default_hold_hours: Number(c.default_hold_hours || 24),
      default_offer_ttl_hours: Number(c.default_offer_ttl_hours || 24),
    },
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
 * have loaded with valid schemas (reports slice errors do NOT block saving config).
 */
export function canSavePeerConfig(
  configSlice: PeerSliceState,
  sellersSlice: PeerSliceState,
  saving: boolean
): boolean {
  return !saving && configSlice.status === 'ready' && sellersSlice.status === 'ready';
}
