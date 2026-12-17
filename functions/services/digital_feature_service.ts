/**
 * Digital Commerce Feature Flag Control Center Service
 *
 * - Authoritative source: 7 rows in `system_settings` (`digital_feature.<key>`), ALL default OFF.
 * - Fail-closed: missing, corrupt, unsupported, or unreadable flags ALWAYS resolve to `enabled = false`.
 * - Optimistic concurrency: PATCH requires `expectedVersion`; concurrent edits get HTTP 409 `FEATURE_VERSION_CONFLICT` with latest state.
 * - Atomic update + audit: conditional UPDATE on `system_settings` and conditional INSERT into `security_logs` execute in ONE `db.batch()`.
 * - Phase 1 (`supported: true`): `offer_compare`, `digital_watch`, `pick_bundle`.
 * - Phase 2 (`supported: false`): `renewal_reminder`, `gift_choice`, `group_buy`, `denomination_mix` (locked at API & UI).
 */

export const DIGITAL_FEATURE_KEYS = [
  'offer_compare',
  'digital_watch',
  'pick_bundle',
  'renewal_reminder',
  'gift_choice',
  'group_buy',
  'denomination_mix',
] as const;

export type DigitalFeatureKey = (typeof DIGITAL_FEATURE_KEYS)[number];

export interface DigitalFeatureDefinition {
  key: DigitalFeatureKey;
  settingKey: string;
  phase: 1 | 2;
  supported: boolean;
  defaultConfig: Record<string, unknown>;
  name_vi: string;
  name_en: string;
  desc_vi: string;
  desc_en: string;
  when_off_vi: string;
  when_off_en: string;
}

export const DIGITAL_FEATURE_CATALOG: Record<DigitalFeatureKey, DigitalFeatureDefinition> = {
  offer_compare: {
    key: 'offer_compare',
    settingKey: 'digital_feature.offer_compare',
    phase: 1,
    supported: true,
    defaultConfig: { min_offers_to_display: 2, require_admin_approval: true },
    name_vi: 'Seller Offer Comparison',
    name_en: 'Seller Offer Comparison',
    desc_vi: 'Compare approved shops selling the exact same normalized digital code (region, platform, duration).',
    desc_en: 'Compare approved shops selling the exact same normalized digital code (region, platform, duration).',
    when_off_vi: 'Hides the comparison table; buying individual listings continues normally.',
    when_off_en: 'Hides the comparison table; buying individual listings continues normally.',
  },
  digital_watch: {
    key: 'digital_watch',
    settingKey: 'digital_feature.digital_watch',
    phase: 1,
    supported: true,
    defaultConfig: { max_rules_per_user: 30, batch_limit: 50, email_enabled: false },
    name_vi: 'Digital Stock & Price Watch',
    name_en: 'Digital Stock & Price Watch',
    desc_vi: 'Let buyers subscribe to restock and target-price alerts for specific digital variants.',
    desc_en: 'Let buyers subscribe to restock and target-price alerts for specific digital variants.',
    when_off_vi: 'Stops new rules and alerts; buyers can still view, pause, or delete existing rules.',
    when_off_en: 'Stops new rules and alerts; buyers can still view, pause, or delete existing rules.',
  },
  pick_bundle: {
    key: 'pick_bundle',
    settingKey: 'digital_feature.pick_bundle',
    phase: 1,
    supported: true,
    defaultConfig: { quote_ttl_minutes: 15, allow_voucher_stacking: false },
    name_vi: 'Pick-Your-Own Bundle',
    name_en: 'Pick-Your-Own Bundle',
    desc_vi: 'Shops publish pick-N digital bundles with server quotes and exact per-line price allocation.',
    desc_en: 'Shops publish pick-N digital bundles with server quotes and exact per-line price allocation.',
    when_off_vi: 'Stops new bundles and quotes; already-created bundle orders continue fulfillment normally.',
    when_off_en: 'Stops new bundles and quotes; already-created bundle orders continue fulfillment normally.',
  },
  renewal_reminder: {
    key: 'renewal_reminder',
    settingKey: 'digital_feature.renewal_reminder',
    phase: 2,
    supported: false,
    defaultConfig: {},
    name_vi: 'Renewal Reminder',
    name_en: 'Renewal Reminder',
    desc_vi: 'Phase-2 roadmap: voluntary renewal reminders for previously purchased subscription packages.',
    desc_en: 'Phase-2 roadmap: voluntary renewal reminders for previously purchased subscription packages.',
    when_off_vi: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
    when_off_en: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
  },
  gift_choice: {
    key: 'gift_choice',
    settingKey: 'digital_feature.gift_choice',
    phase: 2,
    supported: false,
    defaultConfig: {},
    name_vi: 'Digital Gift Choice',
    name_en: 'Digital Gift Choice',
    desc_vi: 'Phase-2 roadmap: gift entitlements letting recipients choose one code from a curated set.',
    desc_en: 'Phase-2 roadmap: gift entitlements letting recipients choose one code from a curated set.',
    when_off_vi: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
    when_off_en: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
  },
  group_buy: {
    key: 'group_buy',
    settingKey: 'digital_feature.group_buy',
    phase: 2,
    supported: false,
    defaultConfig: {},
    name_vi: 'Group Buy Tiers',
    name_en: 'Group Buy Tiers',
    desc_vi: 'Phase-2 roadmap: tiered group-buy campaigns unlocking discounted purchase windows.',
    desc_en: 'Phase-2 roadmap: tiered group-buy campaigns unlocking discounted purchase windows.',
    when_off_vi: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
    when_off_en: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
  },
  denomination_mix: {
    key: 'denomination_mix',
    settingKey: 'digital_feature.denomination_mix',
    phase: 2,
    supported: false,
    defaultConfig: {},
    name_vi: 'Denomination Mix',
    name_en: 'Denomination Mix',
    desc_vi: 'Phase-2 roadmap: suggest stackable voucher combinations minimizing code count or surplus.',
    desc_en: 'Phase-2 roadmap: suggest stackable voucher combinations minimizing code count or surplus.',
    when_off_vi: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
    when_off_en: 'Phase-2 roadmap feature; locked until server and UI support are shipped.',
  },
};

export interface StoredDigitalFeatureValue {
  enabled: boolean;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
  config: Record<string, unknown>;
}

export interface AdminDigitalFeatureItem {
  key: DigitalFeatureKey;
  setting_key: string;
  phase: 1 | 2;
  supported: boolean;
  enabled: boolean;
  effective_enabled: boolean;
  version: number;
  updated_at: string | null;
  updated_by: string | null;
  config: Record<string, unknown>;
  name_vi: string;
  name_en: string;
  desc_vi: string;
  desc_en: string;
  when_off_vi: string;
  when_off_en: string;
  corrupt_fallback?: boolean;
}

export interface PublicDigitalFeaturesPayload {
  features: Record<DigitalFeatureKey, boolean>;
  supported: Record<DigitalFeatureKey, boolean>;
}

export function isValidDigitalFeatureKey(raw: string): raw is DigitalFeatureKey {
  return (DIGITAL_FEATURE_KEYS as readonly string[]).includes(raw);
}

function genId(prefix: string): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return `${prefix}_${Date.now()}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

function sanitizePlainText(input: unknown, maxLen: number): string {
  return String(input ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function parseStoredValueStrict(
  raw: string | null | undefined,
  def: DigitalFeatureDefinition
): { parsed: StoredDigitalFeatureValue; corrupt: boolean } {
  const fallback: StoredDigitalFeatureValue = {
    enabled: false,
    version: 1,
    updated_at: null,
    updated_by: null,
    config: { ...def.defaultConfig },
  };
  if (!raw || typeof raw !== 'string') {
    return { parsed: fallback, corrupt: false };
  }
  try {
    const obj = JSON.parse(raw);
    if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
      return { parsed: fallback, corrupt: true };
    }
    if (typeof obj.enabled !== 'boolean') {
      return { parsed: fallback, corrupt: true };
    }
    const ver = Number(obj.version);
    if (!Number.isInteger(ver) || ver < 1) {
      return { parsed: fallback, corrupt: true };
    }
    const cfg =
      obj.config && typeof obj.config === 'object' && !Array.isArray(obj.config)
        ? { ...def.defaultConfig, ...obj.config }
        : { ...def.defaultConfig };
    return {
      parsed: {
        enabled: obj.enabled,
        version: ver,
        updated_at: typeof obj.updated_at === 'string' ? obj.updated_at : null,
        updated_by: typeof obj.updated_by === 'string' ? obj.updated_by : null,
        config: cfg,
      },
      corrupt: false,
    };
  } catch {
    return { parsed: fallback, corrupt: true };
  }
}

function sanitizeConfigForKey(
  key: DigitalFeatureKey,
  rawConfig: unknown,
  currentConfig: Record<string, unknown>
): Record<string, unknown> {
  if (!rawConfig || typeof rawConfig !== 'object' || Array.isArray(rawConfig)) {
    return { ...currentConfig };
  }
  const input = rawConfig as Record<string, unknown>;
  const next: Record<string, unknown> = { ...currentConfig };
  if (key === 'offer_compare') {
    if (input.min_offers_to_display !== undefined) {
      next.min_offers_to_display = Math.max(1, Math.min(10, Math.round(Number(input.min_offers_to_display) || 2)));
    }
    if (input.require_admin_approval !== undefined) {
      next.require_admin_approval = Boolean(input.require_admin_approval);
    }
  } else if (key === 'digital_watch') {
    if (input.max_rules_per_user !== undefined) {
      next.max_rules_per_user = Math.max(1, Math.min(100, Math.round(Number(input.max_rules_per_user) || 30)));
    }
    if (input.batch_limit !== undefined) {
      next.batch_limit = Math.max(5, Math.min(200, Math.round(Number(input.batch_limit) || 50)));
    }
    if (input.email_enabled !== undefined) {
      next.email_enabled = Boolean(input.email_enabled);
    }
  } else if (key === 'pick_bundle') {
    if (input.quote_ttl_minutes !== undefined) {
      next.quote_ttl_minutes = Math.max(5, Math.min(60, Math.round(Number(input.quote_ttl_minutes) || 15)));
    }
    if (input.allow_voucher_stacking !== undefined) {
      next.allow_voucher_stacking = Boolean(input.allow_voucher_stacking);
    }
  }
  return next;
}

const ALLOWED_ADMIN_ORIGINS = new Set<string>([
  'https://universal-mall-shop.pages.dev',
  'https://admin-universal-mall.pages.dev',
]);

export function getDigitalAdminCorsHeaders(
  request: Request,
  methods = 'GET, POST, PATCH, DELETE, OPTIONS'
): Record<string, string> {
  const origin = request.headers.get('Origin') || '';
  let allowOrigin = 'https://admin-universal-mall.pages.dev';
  if (origin) {
    if (
      ALLOWED_ADMIN_ORIGINS.has(origin) ||
      /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(origin) ||
      /^https:\/\/[a-z0-9-]+\.(universal-mall-shop|admin-universal-mall)\.pages\.dev$/i.test(origin)
    ) {
      allowOrigin = origin;
    } else {
      allowOrigin = '';
    }
  }
  const headers: Record<string, string> = {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    Vary: 'Origin',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  };
  if (allowOrigin) {
    headers['Access-Control-Allow-Origin'] = allowOrigin;
  }
  return headers;
}

export function getDigitalPublicCorsHeaders(methods = 'GET, POST, PATCH, DELETE, OPTIONS'): Record<string, string> {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': methods,
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key',
  };
}

/**
 * Ensures all 7 rows exist in `system_settings` (idempotent INSERT OR IGNORE, default OFF).
 */
export async function ensureDigitalFeatureSeeds(db: D1Database): Promise<void> {
  const stmts: D1PreparedStatement[] = [];
  for (const key of DIGITAL_FEATURE_KEYS) {
    const def = DIGITAL_FEATURE_CATALOG[key];
    const initialVal: StoredDigitalFeatureValue = {
      enabled: false,
      version: 1,
      updated_at: null,
      updated_by: null,
      config: { ...def.defaultConfig },
    };
    stmts.push(
      db
        .prepare(`INSERT OR IGNORE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))`)
        .bind(def.settingKey, JSON.stringify(initialVal))
    );
  }
  try {
    await db.batch(stmts);
  } catch (err: any) {
    console.warn('[DigitalFeatures] Seed ensure warning:', err?.message || err);
  }
}

/**
 * Authoritative fresh read from D1 (`system_settings`) with strict fail-closed semantics.
 */
export async function getAdminDigitalFeatures(db: D1Database): Promise<AdminDigitalFeatureItem[]> {
  const settingKeys = DIGITAL_FEATURE_KEYS.map((k) => DIGITAL_FEATURE_CATALOG[k].settingKey);
  const placeholders = settingKeys.map(() => '?').join(', ');
  const rowMap = new Map<string, string>();
  try {
    const res = await db
      .prepare(`SELECT key, value FROM system_settings WHERE key IN (${placeholders})`)
      .bind(...settingKeys)
      .all<{ key: string; value: string }>();
    for (const r of res?.results || []) {
      rowMap.set(String(r.key), String(r.value ?? ''));
    }
  } catch (err: any) {
    console.error('[DigitalFeatures] D1 read failed (fail-closed OFF):', err?.message || err);
  }

  return DIGITAL_FEATURE_KEYS.map((key) => {
    const def = DIGITAL_FEATURE_CATALOG[key];
    const raw = rowMap.get(def.settingKey);
    const { parsed, corrupt } = parseStoredValueStrict(raw, def);
    const effective = def.supported && !corrupt && parsed.enabled === true;
    return {
      key: def.key,
      setting_key: def.settingKey,
      phase: def.phase,
      supported: def.supported,
      enabled: parsed.enabled,
      effective_enabled: effective,
      version: parsed.version,
      updated_at: parsed.updated_at,
      updated_by: parsed.updated_by,
      config: parsed.config,
      name_vi: def.name_vi,
      name_en: def.name_en,
      desc_vi: def.desc_vi,
      desc_en: def.desc_en,
      when_off_vi: def.when_off_vi,
      when_off_en: def.when_off_en,
      ...(corrupt ? { corrupt_fallback: true } : {}),
    };
  });
}

/**
 * Public-safe feature flag map (booleans + supported map only, zero admin info).
 */
export async function getPublicDigitalFeatures(db: D1Database): Promise<PublicDigitalFeaturesPayload> {
  const items = await getAdminDigitalFeatures(db);
  const features = {} as Record<DigitalFeatureKey, boolean>;
  const supported = {} as Record<DigitalFeatureKey, boolean>;
  for (const item of items) {
    features[item.key] = item.effective_enabled;
    supported[item.key] = item.supported;
  }
  return { features, supported };
}

export interface FeatureGateResult {
  enabled: boolean;
  version: number;
  config: Record<string, unknown>;
  code?: 'FEATURE_DISABLED';
  error_vi?: string;
  error_en?: string;
}

/**
 * Server-side fail-closed guard for a single digital commerce feature.
 * Always reads fresh from D1 so an admin toggle takes effect immediately.
 */
export async function requireDigitalFeatureEnabled(
  db: D1Database,
  key: DigitalFeatureKey
): Promise<FeatureGateResult> {
  const def = DIGITAL_FEATURE_CATALOG[key];
  if (!def || !def.supported) {
    return {
      enabled: false,
      version: 0,
      config: {},
      code: 'FEATURE_DISABLED',
      error_vi: 'This feature is currently disabled.',
      error_en: 'This feature is currently disabled.',
    };
  }
  try {
    const row = await db
      .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
      .bind(def.settingKey)
      .first<{ value?: string }>();
    const { parsed, corrupt } = parseStoredValueStrict(row?.value, def);
    if (!row || corrupt || parsed.enabled !== true) {
      return {
        enabled: false,
        version: parsed.version,
        config: parsed.config,
        code: 'FEATURE_DISABLED',
        error_vi: `Feature "${def.name_en}" is currently disabled by Administrator.`, 
        error_en: `Feature "${def.name_en}" is currently disabled by Administrator.`,
      };
    }
    return {
      enabled: true,
      version: parsed.version,
      config: parsed.config,
    };
  } catch (err: any) {
    console.error(`[DigitalFeatures] Guard check failed for ${key} (fail-closed):`, err?.message || err);
    return {
      enabled: false,
      version: 0,
      config: {},
      code: 'FEATURE_DISABLED',
      error_vi: `Feature "${def.name_en}" is temporarily unavailable.`, 
      error_en: `Feature "${def.name_en}" is temporarily unavailable.`,
    };
  }
}

export interface UpdateDigitalFeatureResult {
  ok: boolean;
  status: number;
  code?: string;
  error?: string;
  feature?: AdminDigitalFeatureItem;
  latest?: AdminDigitalFeatureItem;
}

/**
 * Atomic feature toggle & config update with optimistic concurrency (`expectedVersion`)
 * and coupled `security_logs` audit insert in ONE `db.batch()` transaction.
 */
export async function updateDigitalFeatureFlag(
  db: D1Database,
  params: {
    key: string;
    enabled: unknown;
    expectedVersion: unknown;
    config?: unknown;
    actorName: string;
    actorEmail?: string;
    ipAddress?: string;
  }
): Promise<UpdateDigitalFeatureResult> {
  const rawKey = String(params.key || '').trim();
  if (!isValidDigitalFeatureKey(rawKey)) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_FEATURE_KEY',
      error: `Invalid feature key: "${rawKey}".`,
    };
  }
  const def = DIGITAL_FEATURE_CATALOG[rawKey];

  if (typeof params.enabled !== 'boolean') {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_ENABLED_VALUE',
      error: 'Field "enabled" must be a boolean (true/false).',
    };
  }

  const expectedVersion = Number(params.expectedVersion);
  if (!Number.isInteger(expectedVersion) || expectedVersion < 1) {
    return {
      ok: false,
      status: 400,
      code: 'INVALID_EXPECTED_VERSION',
      error: 'Field "expectedVersion" must be an integer >= 1 to prevent concurrent overwrites.',
    };
  }

  if (!def.supported && params.enabled === true) {
    return {
      ok: false,
      status: 409,
      code: 'FEATURE_NOT_IMPLEMENTED',
      error: `Feature "${def.name_en}" (${def.key}) belongs to the Phase-2 roadmap and cannot be enabled on this server yet.`, 
    };
  }

  // Ensure row exists in system_settings (idempotent for fresh DBs)
  await ensureDigitalFeatureSeeds(db);

  const currentRow = await db
    .prepare('SELECT value FROM system_settings WHERE key = ? LIMIT 1')
    .bind(def.settingKey)
    .first<{ value?: string }>();
  const { parsed: currentVal, corrupt } = parseStoredValueStrict(currentRow?.value, def);

  if (!corrupt && currentVal.version !== expectedVersion) {
    const latestList = await getAdminDigitalFeatures(db);
    const latest = latestList.find((i) => i.key === rawKey);
    return {
      ok: false,
      status: 409,
      code: 'FEATURE_VERSION_CONFLICT',
      error: `Configuration version conflict (expected v${expectedVersion}, current v${currentVal.version}). Please reload the latest state.`, 
      latest,
    };
  }

  const nextVersion = corrupt ? expectedVersion + 1 : currentVal.version + 1;
  const nowIso = new Date().toISOString();
  const actorLabel = sanitizePlainText(params.actorEmail || params.actorName || 'admin', 120);
  const nextConfig = sanitizeConfigForKey(rawKey, params.config, currentVal.config);
  const nextStored: StoredDigitalFeatureValue = {
    enabled: params.enabled,
    version: nextVersion,
    updated_at: nowIso,
    updated_by: actorLabel,
    config: nextConfig,
  };
  const nextJson = JSON.stringify(nextStored);
  const auditId = genId('aud_df');
  const auditDetails = JSON.stringify({
    feature_key: rawKey,
    setting_key: def.settingKey,
    before: { enabled: currentVal.enabled, version: currentVal.version, config: currentVal.config },
    after: { enabled: nextStored.enabled, version: nextStored.version, config: nextStored.config },
    corrupt_repaired: corrupt,
  });

  try {
    // Atomic CAS + coupled audit log in ONE db.batch():
    // Statement 1 only updates when stored JSON version still matches `expectedVersion` (or row was corrupt).
    // Statement 2 inserts audit ONLY if Statement 1 actually wrote our exact (nextVersion, nowIso) state!
    const updateStmt = corrupt
      ? db
          .prepare('UPDATE system_settings SET value = ?, updated_at = ? WHERE key = ?')
          .bind(nextJson, nowIso, def.settingKey)
      : db
          .prepare(
            `UPDATE system_settings
             SET value = ?, updated_at = ?
             WHERE key = ? AND CAST(json_extract(value, '$.version') AS INTEGER) = ?`
          )
          .bind(nextJson, nowIso, def.settingKey, expectedVersion);

    const auditStmt = db
      .prepare(
        `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at)
         SELECT ?, ?, ?, 'DIGITAL_FEATURE_FLAG_UPDATED', ?, ?, 'INFO', ?, ?
         WHERE EXISTS (
           SELECT 1 FROM system_settings
           WHERE key = ?
             AND CAST(json_extract(value, '$.version') AS INTEGER) = ?
             AND updated_at = ?
         )`
      )
      .bind(
        auditId,
        sanitizePlainText(params.actorName || 'Admin', 100),
        sanitizePlainText(params.actorEmail || '', 120),
        def.settingKey,
        sanitizePlainText(params.ipAddress || '', 64),
        auditDetails,
        nowIso,
        def.settingKey,
        nextVersion,
        nowIso
      );

    const batchRes: any[] = await db.batch([updateStmt, auditStmt]);
    const updatedChanges = Number(batchRes?.[0]?.meta?.changes || 0);
    if (updatedChanges !== 1) {
      const latestList = await getAdminDigitalFeatures(db);
      const latest = latestList.find((i) => i.key === rawKey);
      return {
        ok: false,
        status: 409,
        code: 'FEATURE_VERSION_CONFLICT',
        error: 'Feature flag was updated concurrently by another administrator. Please refresh to view the latest state.',
        latest,
      };
    }

    return {
      ok: true,
      status: 200,
      feature: {
        key: def.key,
        setting_key: def.settingKey,
        phase: def.phase,
        supported: def.supported,
        enabled: nextStored.enabled,
        effective_enabled: def.supported && nextStored.enabled,
        version: nextStored.version,
        updated_at: nextStored.updated_at,
        updated_by: nextStored.updated_by,
        config: nextStored.config,
        name_vi: def.name_vi,
        name_en: def.name_en,
        desc_vi: def.desc_vi,
        desc_en: def.desc_en,
        when_off_vi: def.when_off_vi,
        when_off_en: def.when_off_en,
      },
    };
  } catch (err: any) {
    console.error('[DigitalFeatures] Atomic flag update failed:', rawKey, err?.message || err);
    return {
      ok: false,
      status: 500,
      code: 'FEATURE_UPDATE_FAILED',
      error: `Failed to save feature flag update: ${err?.message || 'Database error.'}`,
    };
  }
}

export async function listDigitalFeatureAuditLogs(db: D1Database, limit = 40): Promise<any[]> {
  const safeLimit = Math.max(1, Math.min(100, Math.round(Number(limit) || 40)));
  try {
    const res = await db
      .prepare(
        `SELECT id, actor_name, actor_email, action, target_id, ip_address, severity, details, created_at
         FROM security_logs
         WHERE action IN (
           'DIGITAL_FEATURE_FLAG_UPDATED',
           'DIGITAL_CATALOG_UPSERTED',
           'DIGITAL_OFFER_LINK_MODERATED',
           'DIGITAL_OFFER_LINK_UPSERTED'
         )
         ORDER BY created_at DESC
         LIMIT ?`
      )
      .bind(safeLimit)
      .all<any>();
    return (res?.results || []).map((row) => {
      let parsedDetails: any = row.details;
      try {
        parsedDetails = JSON.parse(String(row.details || '{}'));
      } catch {
        // leave string
      }
      return { ...row, details_parsed: parsedDetails };
    });
  } catch (err: any) {
    console.warn('[DigitalFeatures] Audit list warning:', err?.message || err);
    return [];
  }
}
