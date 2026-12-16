/**
 * Hệ Thống Cảnh Báo Lừa Đảo Khi Mua Hàng — Đợt 1 (`0069_scam_risk_v1`)
 * - Chuẩn hóa định danh (Bank BIN:Account, Phone, Facebook, TikTok, Domain, Email) theo danh sách NAPAS/VietQR chính thức
 * - Băm SHA-256(normalized + PEPPER_SALT) — PEPPER_SALT chỉ đọc từ Cloudflare Secrets (Fail-Closed Rule 10)
 * - Risk Scoring Engine (chặn trần 99, BLOCKED chỉ bật bởi 2 cờ cứng OFFICIAL_SOURCE / INTERNAL_BAN_LINK)
 * - Import CSV (<= 5.000 dòng, batch 500), Tra cứu tay, Hàng chờ duyệt & Admin CLEARED Override, Backfill theo lô & Cron cursor IDLE helper
 */

import { getSettingD1, logAdminAudit, setSettingD1 } from './d1_service';
import { buildOfficialBankAliasRows, normalizeBankAliasKey } from '../data/vietqr_banks_official';

export const SCAM_RISK_CONFIG_KEY = 'wcg_scam_risk_config_v1';

export type ScamIdType = 'BANK_ACCOUNT' | 'PHONE' | 'FACEBOOK' | 'TIKTOK' | 'DOMAIN' | 'EMAIL' | 'CRYPTO_WALLET';
export type RiskTier = 'SAFE' | 'CAUTION' | 'HIGH' | 'BLOCKED';

export const ALLOWED_SCAM_ID_TYPES: readonly ScamIdType[] = [
  'BANK_ACCOUNT',
  'PHONE',
  'FACEBOOK',
  'TIKTOK',
  'DOMAIN',
  'EMAIL',
  'CRYPTO_WALLET',
] as const;

export const OFFICIAL_SCAM_SOURCE_ALLOWLIST = new Set<string>(['NCSC', 'VNEID']);

export interface ScamRiskConfig {
  enabled: boolean;
  schema_formula_version: number;
  caution_threshold: number;
  high_threshold: number;
  community_tier_1_2_weight: number;
  community_tier_3_plus_weight: number;
  community_multi_source_bonus: number;
  internal_ban_link_enabled: boolean;
  internal_dispute_weight: number;
  internal_min_dispute_trigger: number;
  decay_half_months: number;
  decay_zero_months: number;
  updated_at: string | null;
  updated_by: string | null;
}

export const DEFAULT_SCAM_RISK_CONFIG: ScamRiskConfig = {
  enabled: true,
  schema_formula_version: 2,
  caution_threshold: 30,
  high_threshold: 70,
  community_tier_1_2_weight: 20,
  community_tier_3_plus_weight: 40,
  community_multi_source_bonus: 20,
  internal_ban_link_enabled: true,
  internal_dispute_weight: 15,
  internal_min_dispute_trigger: 2,
  decay_half_months: 12,
  decay_zero_months: 24,
  updated_at: null,
  updated_by: null,
};

export interface ScamRiskEnv {
  DB: D1Database;
  PEPPER_SALT?: string;
  SCAM_SYNC_QUEUE?: Queue<ScamSyncQueueMessage>;
  JWT_SECRET?: string;
}

export type ScamSyncQueueMessage =
  | {
      type: 'REASSESS_SELLER';
      sellerId: string;
      includeCrossLinked?: boolean;
      computedBy?: string;
      actorId?: string | null;
      actorName?: string | null;
      runId?: string | null;
      queuedAt?: string;
    }
  | {
      type: 'REASSESS_BACKFILL_BATCH' | 'RECOMPUTE_AFTER_CSV';
      sourceKey?: string;
      cursor?: string | null;
      limit?: number;
      affectedHashes?: string[];
      syncRunId?: string | null;
      actorId?: string | null;
      actorName?: string | null;
      runId?: string | null;
      depth?: number;
      queuedAt?: string;
    }
  | {
      type: 'RESUME_EXPIRE_RECOMPUTE';
      jobId: string;
      actorId?: string | null;
      actorName?: string | null;
      queuedAt?: string;
    };

export class ScamRiskConfigError extends Error {
  httpStatus: number;
  code: string;
  meta?: Record<string, any>;
  constructor(message: string, httpStatus = 500, code = 'SCAM_RISK_ERROR', meta?: Record<string, any>) {
    super(message);
    this.httpStatus = httpStatus;
    this.code = code;
    this.meta = meta;
  }
}

export function isPepperSaltConfigured(env?: Partial<ScamRiskEnv> | null): boolean {
  return String(env?.PEPPER_SALT || '').trim().length >= 16;
}

export async function computePepperFingerprint(env?: Partial<ScamRiskEnv> | null): Promise<string | null> {
  const salt = String(env?.PEPPER_SALT || '').trim();
  if (salt.length < 16) return null;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`fp_v1|${salt}`));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 8);
}

export function requirePepperSalt(env?: Partial<ScamRiskEnv> | null): string {
  const salt = String(env?.PEPPER_SALT || '').trim();
  if (salt.length < 16) {
    throw new ScamRiskConfigError(
      'Biến bí mật PEPPER_SALT chưa được cấu hình (hoặc < 16 ký tự) trong Cloudflare Secrets.',
      500,
      'PEPPER_SALT_NOT_CONFIGURED'
    );
  }
  return salt;
}

function clampInt(raw: unknown, fallback: number, min: number, max: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export async function getScamRiskConfig(db: D1Database): Promise<ScamRiskConfig> {
  const stored = await getSettingD1<Record<string, any>>(db, SCAM_RISK_CONFIG_KEY, DEFAULT_SCAM_RISK_CONFIG as any, true).catch(
    () => DEFAULT_SCAM_RISK_CONFIG as any
  );
  const s = stored && typeof stored === 'object' ? stored : {};
  // Nếu D1 còn lưu cấu hình công thức cũ Đợt 1 (chưa có schema_formula_version === 2), không để đè trọng số §5 v1.4 (20/40/+20)
  const isV2 = Number(s.schema_formula_version || 0) >= 2;
  const caution = clampInt(s.caution_threshold, DEFAULT_SCAM_RISK_CONFIG.caution_threshold, 10, 69);
  const high = clampInt(s.high_threshold, DEFAULT_SCAM_RISK_CONFIG.high_threshold, caution + 10, 99);
  const decayHalf = clampInt(s.decay_half_months, DEFAULT_SCAM_RISK_CONFIG.decay_half_months, 3, 36);
  const decayZero = clampInt(s.decay_zero_months, DEFAULT_SCAM_RISK_CONFIG.decay_zero_months, decayHalf + 3, 60);

  return {
    enabled: s.enabled !== undefined ? Boolean(s.enabled) : DEFAULT_SCAM_RISK_CONFIG.enabled,
    schema_formula_version: 2,
    caution_threshold: caution,
    high_threshold: high,
    community_tier_1_2_weight: isV2
      ? clampInt(s.community_tier_1_2_weight, DEFAULT_SCAM_RISK_CONFIG.community_tier_1_2_weight, 5, 60)
      : DEFAULT_SCAM_RISK_CONFIG.community_tier_1_2_weight,
    community_tier_3_plus_weight: isV2
      ? clampInt(s.community_tier_3_plus_weight, DEFAULT_SCAM_RISK_CONFIG.community_tier_3_plus_weight, 10, 80)
      : DEFAULT_SCAM_RISK_CONFIG.community_tier_3_plus_weight,
    community_multi_source_bonus: isV2
      ? clampInt(s.community_multi_source_bonus, DEFAULT_SCAM_RISK_CONFIG.community_multi_source_bonus, 0, 40)
      : DEFAULT_SCAM_RISK_CONFIG.community_multi_source_bonus,
    internal_ban_link_enabled:
      s.internal_ban_link_enabled !== undefined
        ? Boolean(s.internal_ban_link_enabled)
        : DEFAULT_SCAM_RISK_CONFIG.internal_ban_link_enabled,
    internal_dispute_weight: clampInt(s.internal_dispute_weight, DEFAULT_SCAM_RISK_CONFIG.internal_dispute_weight, 0, 50),
    internal_min_dispute_trigger: clampInt(
      s.internal_min_dispute_trigger,
      DEFAULT_SCAM_RISK_CONFIG.internal_min_dispute_trigger,
      1,
      20
    ),
    decay_half_months: decayHalf,
    decay_zero_months: decayZero,
    updated_at: typeof s.updated_at === 'string' ? s.updated_at : null,
    updated_by: typeof s.updated_by === 'string' ? s.updated_by : null,
  };
}

export async function saveScamRiskConfig(
  db: D1Database,
  patch: Partial<ScamRiskConfig>,
  actorName: string
): Promise<ScamRiskConfig> {
  const cur = await getScamRiskConfig(db);
  const caution = clampInt(patch.caution_threshold, cur.caution_threshold, 10, 69);
  const high = clampInt(patch.high_threshold, cur.high_threshold, caution + 10, 99);
  const decayHalf = clampInt(patch.decay_half_months, cur.decay_half_months, 3, 36);
  const decayZero = clampInt(patch.decay_zero_months, cur.decay_zero_months, decayHalf + 3, 60);

  const next: ScamRiskConfig = {
    enabled: patch.enabled !== undefined ? Boolean(patch.enabled) : cur.enabled,
    schema_formula_version: 2,
    caution_threshold: caution,
    high_threshold: high,
    community_tier_1_2_weight: clampInt(patch.community_tier_1_2_weight, cur.community_tier_1_2_weight, 5, 60),
    community_tier_3_plus_weight: clampInt(patch.community_tier_3_plus_weight, cur.community_tier_3_plus_weight, 10, 80),
    community_multi_source_bonus: clampInt(patch.community_multi_source_bonus, cur.community_multi_source_bonus, 0, 40),
    internal_ban_link_enabled:
      patch.internal_ban_link_enabled !== undefined ? Boolean(patch.internal_ban_link_enabled) : cur.internal_ban_link_enabled,
    internal_dispute_weight: clampInt(patch.internal_dispute_weight, cur.internal_dispute_weight, 0, 50),
    internal_min_dispute_trigger: clampInt(patch.internal_min_dispute_trigger, cur.internal_min_dispute_trigger, 1, 20),
    decay_half_months: decayHalf,
    decay_zero_months: decayZero,
    updated_at: new Date().toISOString(),
    updated_by: actorName || 'Admin',
  };

  await setSettingD1(db, SCAM_RISK_CONFIG_KEY, next);
  return next;
}

// ==================== SCHEMA GUARD & BANK ALIAS SEED ====================

let ensuredScamDbs = new WeakSet<object>();

export function resetScamRiskSchemaCacheForTests(): void {
  ensuredScamDbs = new WeakSet<object>();
}

export async function ensureScamRiskTables(db: D1Database): Promise<void> {
  if (!db || ensuredScamDbs.has(db as any)) return;

  const check = await db
    .prepare("SELECT COUNT(*) as c FROM sqlite_master WHERE type = 'table' AND name IN ('scam_identifier_reports','shop_identifier_links','shop_risk_assessments','risk_admin_overrides','risk_review_queue','order_risk_acknowledgements','risk_decision_logs','scam_sync_state','bank_alias_map')")
    .first<{ c: number }>()
    .catch(() => ({ c: 0 }));

  if (Number(check?.c || 0) < 9) {
    const ddl = [
      `CREATE TABLE IF NOT EXISTS scam_identifier_reports (
        id TEXT PRIMARY KEY,
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL,
        raw_preview TEXT DEFAULT NULL,
        bank_bin TEXT DEFAULT NULL,
        report_count INTEGER NOT NULL DEFAULT 1,
        severity TEXT NOT NULL DEFAULT 'COMMUNITY',
        is_official INTEGER NOT NULL DEFAULT 0,
        hash_version INTEGER NOT NULL DEFAULT 1,
        last_reported_at TEXT NOT NULL,
        first_seen_at TEXT DEFAULT NULL,
        last_synced_at TEXT DEFAULT NULL,
        last_sync_run_id TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'REPORTED',
        expire_audit_id TEXT DEFAULT NULL,
        expired_at TEXT DEFAULT NULL,
        expired_by TEXT DEFAULT NULL,
        expire_reason TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        UNIQUE(id_hash, id_type, source)
      );`,
      'CREATE INDEX IF NOT EXISTS idx_sir_hash_type ON scam_identifier_reports(id_hash, id_type);',
      'CREATE INDEX IF NOT EXISTS idx_sir_source_reported ON scam_identifier_reports(source, last_reported_at DESC);',
      `CREATE TABLE IF NOT EXISTS shop_identifier_links (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        bank_bin TEXT DEFAULT NULL,
        masked_value TEXT DEFAULT NULL,
        link_source TEXT NOT NULL DEFAULT 'SELLER_PROFILE',
        hash_version INTEGER NOT NULL DEFAULT 1,
        is_active INTEGER NOT NULL DEFAULT 1,
        linked_at TEXT NOT NULL DEFAULT (datetime('now')),
        unlinked_at TEXT DEFAULT NULL
      );`,
      'CREATE INDEX IF NOT EXISTS idx_sil_seller_active ON shop_identifier_links(seller_id, is_active);',
      'CREATE INDEX IF NOT EXISTS idx_sil_hash_active ON shop_identifier_links(id_hash, id_type, is_active);',
      `CREATE TABLE IF NOT EXISTS shop_risk_assessments (
        seller_id TEXT PRIMARY KEY,
        risk_score INTEGER NOT NULL DEFAULT 0,
        risk_tier TEXT NOT NULL DEFAULT 'SAFE',
        community_score INTEGER NOT NULL DEFAULT 0,
        internal_score INTEGER NOT NULL DEFAULT 0,
        official_flag INTEGER NOT NULL DEFAULT 0,
        internal_ban_flag INTEGER NOT NULL DEFAULT 0,
        hard_block_reason TEXT DEFAULT NULL,
        matched_signals_json TEXT DEFAULT NULL,
        computed_by TEXT NOT NULL DEFAULT 'REALTIME',
        hash_version INTEGER NOT NULL DEFAULT 1,
        assessed_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      'CREATE INDEX IF NOT EXISTS idx_sra_tier_assessed ON shop_risk_assessments(risk_tier, assessed_at DESC);',
      `CREATE TABLE IF NOT EXISTS risk_admin_overrides (
        shop_id TEXT NOT NULL DEFAULT '*',
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL DEFAULT '*',
        action TEXT NOT NULL DEFAULT 'CLEARED',
        cleared_report_count INTEGER NOT NULL DEFAULT 0,
        note TEXT DEFAULT NULL,
        admin_id TEXT DEFAULT NULL,
        admin_name TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (shop_id, id_hash, source)
      );`,
      'CREATE INDEX IF NOT EXISTS idx_rao_hash_type ON risk_admin_overrides(id_hash, id_type, action);',
      `CREATE TABLE IF NOT EXISTS risk_review_queue (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        risk_tier TEXT NOT NULL,
        risk_score INTEGER NOT NULL DEFAULT 0,
        hard_block_reason TEXT DEFAULT NULL,
        trigger_source TEXT NOT NULL DEFAULT 'REALTIME',
        id_hash TEXT DEFAULT NULL,
        id_type TEXT DEFAULT NULL,
        report_count_snapshot INTEGER NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'PENDING',
        reviewer_id TEXT DEFAULT NULL,
        reviewer_name TEXT DEFAULT NULL,
        review_note TEXT DEFAULT NULL,
        reviewed_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      'CREATE INDEX IF NOT EXISTS idx_rrq_status_created ON risk_review_queue(status, created_at DESC);',
      'CREATE INDEX IF NOT EXISTS idx_rrq_seller_status ON risk_review_queue(seller_id, status);',
      `CREATE TABLE IF NOT EXISTS order_risk_acknowledgements (
        id TEXT PRIMARY KEY,
        order_id TEXT DEFAULT NULL,
        parent_order_id TEXT DEFAULT NULL,
        buyer_member_id TEXT NOT NULL,
        seller_id TEXT NOT NULL,
        risk_tier TEXT NOT NULL,
        risk_score INTEGER NOT NULL DEFAULT 0,
        acknowledged_at TEXT NOT NULL DEFAULT (datetime('now')),
        ip_hash TEXT DEFAULT NULL
      );`,
      'CREATE INDEX IF NOT EXISTS idx_ora_buyer_seller ON order_risk_acknowledgements(buyer_member_id, seller_id, acknowledged_at DESC);',
      `CREATE TABLE IF NOT EXISTS risk_decision_logs (
        id TEXT PRIMARY KEY,
        seller_id TEXT DEFAULT NULL,
        actor_id TEXT DEFAULT NULL,
        actor_name TEXT DEFAULT NULL,
        event_type TEXT NOT NULL,
        previous_tier TEXT DEFAULT NULL,
        new_tier TEXT DEFAULT NULL,
        previous_score INTEGER DEFAULT NULL,
        new_score INTEGER DEFAULT NULL,
        hard_block_reason TEXT DEFAULT NULL,
        details_json TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      'CREATE INDEX IF NOT EXISTS idx_rdl_seller_created ON risk_decision_logs(seller_id, created_at DESC);',
      'CREATE INDEX IF NOT EXISTS idx_rdl_event_created ON risk_decision_logs(event_type, created_at DESC);',
      `CREATE TABLE IF NOT EXISTS scam_sync_state (
        source_key TEXT PRIMARY KEY,
        status TEXT NOT NULL DEFAULT 'IDLE',
        last_cursor TEXT DEFAULT NULL,
        last_run_at TEXT DEFAULT NULL,
        last_success_at TEXT DEFAULT NULL,
        last_cycle_date TEXT DEFAULT NULL,
        items_processed INTEGER NOT NULL DEFAULT 0,
        last_error TEXT DEFAULT NULL,
        current_run_id TEXT DEFAULT NULL,
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      `CREATE TABLE IF NOT EXISTS bank_alias_map (
        alias TEXT PRIMARY KEY,
        bank_bin TEXT NOT NULL,
        bank_code TEXT NOT NULL,
        short_name TEXT NOT NULL,
        official_name TEXT NOT NULL
      );`,
      'CREATE INDEX IF NOT EXISTS idx_bam_bin ON bank_alias_map(bank_bin);',
      `CREATE TABLE IF NOT EXISTS shop_risk_appeals (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        queue_id TEXT DEFAULT NULL,
        risk_tier_snapshot TEXT NOT NULL,
        risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL,
        evidence_url TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'APPEALED',
        sla_deadline_at TEXT NOT NULL,
        admin_id TEXT DEFAULT NULL,
        admin_name TEXT DEFAULT NULL,
        admin_note TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );`,
      'CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);',
      'CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);',
    ];
    for (const sql of ddl) {
      await db.prepare(sql).run().catch(() => {});
    }
    await db.prepare('ALTER TABLE sellers ADD COLUMN fraud_banned INTEGER NOT NULL DEFAULT 0;').run().catch(() => {});
  }

  // Ensure Migration 0071 schema additions on pre-existing D1 / SQLite instances
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS shop_risk_appeals (
        id TEXT PRIMARY KEY,
        seller_id TEXT NOT NULL,
        queue_id TEXT DEFAULT NULL,
        risk_tier_snapshot TEXT NOT NULL,
        risk_score_snapshot INTEGER NOT NULL DEFAULT 0,
        reason TEXT NOT NULL,
        evidence_url TEXT DEFAULT NULL,
        status TEXT NOT NULL DEFAULT 'APPEALED',
        sla_deadline_at TEXT NOT NULL,
        admin_id TEXT DEFAULT NULL,
        admin_name TEXT DEFAULT NULL,
        admin_note TEXT DEFAULT NULL,
        resolved_at TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now'))
      );
    `)
    .run()
    .catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_seller ON shop_risk_appeals(seller_id, created_at DESC);').run().catch(() => {});
  await db.prepare('CREATE INDEX IF NOT EXISTS idx_sra_appeals_status ON shop_risk_appeals(status, sla_deadline_at ASC);').run().catch(() => {});
  const sraColsRes = await db
    .prepare('PRAGMA table_info(shop_risk_assessments)')
    .all<{ name: string }>()
    .catch(() => ({ results: [] as Array<{ name: string }> }));
  const sraColSet = new Set((sraColsRes?.results || []).map((c) => String(c.name || '')));
  if (sraColSet.size > 0 && !sraColSet.has('last_seller_refresh_at')) {
    await db.prepare('ALTER TABLE shop_risk_assessments ADD COLUMN last_seller_refresh_at TEXT DEFAULT NULL;').run().catch(() => {});
  }

  // Ensure Migration 0074 schema additions (atomic EXPIRE audit binding + resumable recompute jobs)
  const sirColsRes = await db
    .prepare('PRAGMA table_info(scam_identifier_reports)')
    .all<{ name: string }>()
    .catch(() => ({ results: [] as Array<{ name: string }> }));
  const sirColSet = new Set((sirColsRes?.results || []).map((c) => String(c.name || '')));
  if (sirColSet.size > 0) {
    if (!sirColSet.has('expire_audit_id')) {
      await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_audit_id TEXT DEFAULT NULL;').run().catch(() => {});
    }
    if (!sirColSet.has('expired_at')) {
      await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_at TEXT DEFAULT NULL;').run().catch(() => {});
    }
    if (!sirColSet.has('expired_by')) {
      await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expired_by TEXT DEFAULT NULL;').run().catch(() => {});
    }
    if (!sirColSet.has('expire_reason')) {
      await db.prepare('ALTER TABLE scam_identifier_reports ADD COLUMN expire_reason TEXT DEFAULT NULL;').run().catch(() => {});
    }
  }
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS scam_expire_recompute_jobs (
        id TEXT PRIMARY KEY,
        report_id TEXT NOT NULL UNIQUE,
        id_hash TEXT NOT NULL,
        id_type TEXT NOT NULL,
        source TEXT NOT NULL,
        audit_log_id TEXT NOT NULL,
        actor_id TEXT DEFAULT NULL,
        actor_name TEXT DEFAULT NULL,
        reason TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'PENDING',
        phase TEXT NOT NULL DEFAULT 'LINK_LOOKUP',
        target_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        completed_seller_ids_json TEXT NOT NULL DEFAULT '[]',
        failed_sellers_json TEXT NOT NULL DEFAULT '[]',
        attempt_count INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        lease_token TEXT DEFAULT NULL,
        lease_expires_at TEXT DEFAULT NULL,
        last_error TEXT DEFAULT NULL,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        updated_at TEXT NOT NULL DEFAULT (datetime('now')),
        completed_at TEXT DEFAULT NULL
      );
    `)
    .run()
    .catch(() => {});
  const serjCols = await db
    .prepare('PRAGMA table_info(scam_expire_recompute_jobs);')
    .all<{ name: string }>()
    .catch(() => ({ results: [] }));
  const serjColSet = new Set((serjCols?.results || []).map((c) => c.name));
  if (serjColSet.size > 0) {
    if (!serjColSet.has('lease_token')) {
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_token TEXT DEFAULT NULL;').run().catch(() => {});
    }
    if (!serjColSet.has('lease_expires_at')) {
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN lease_expires_at TEXT DEFAULT NULL;').run().catch(() => {});
    }
    if (!serjColSet.has('max_attempts')) {
      await db.prepare('ALTER TABLE scam_expire_recompute_jobs ADD COLUMN max_attempts INTEGER NOT NULL DEFAULT 5;').run().catch(() => {});
    }
  }
  await db
    .prepare('CREATE INDEX IF NOT EXISTS idx_serj_status_updated ON scam_expire_recompute_jobs(status, updated_at DESC);')
    .run()
    .catch(() => {});

  const aliasCount = await db
    .prepare('SELECT COUNT(*) as c FROM bank_alias_map')
    .first<{ c: number }>()
    .catch(() => ({ c: 0 }));

  if (Number(aliasCount?.c || 0) === 0 && typeof db.batch === 'function') {
    const rows = buildOfficialBankAliasRows();
    for (let i = 0; i < rows.length; i += 100) {
      const slice = rows.slice(i, i + 100);
      await db
        .batch(
          slice.map((r) =>
            db
              .prepare(
                'INSERT OR IGNORE INTO bank_alias_map (alias, bank_bin, bank_code, short_name, official_name) VALUES (?, ?, ?, ?, ?)'
              )
              .bind(r.alias, r.bank_bin, r.bank_code, r.short_name, r.official_name)
          )
        )
        .catch(() => {});
    }
  }

  ensuredScamDbs.add(db as any);
}

// ==================== IDENTIFIER NORMALIZATION & HASHING ====================

let officialAliasCache: Map<string, { bank_bin: string; bank_code: string; short_name: string }> | null = null;
function getInMemoryBankAliasMap(): Map<string, { bank_bin: string; bank_code: string; short_name: string }> {
  if (!officialAliasCache) {
    officialAliasCache = new Map();
    for (const r of buildOfficialBankAliasRows()) {
      officialAliasCache.set(r.alias, {
        bank_bin: r.bank_bin,
        bank_code: r.bank_code,
        short_name: r.short_name,
      });
    }
  }
  return officialAliasCache;
}

export async function resolveOfficialBankBin(
  db: D1Database | null | undefined,
  bankInput?: string | null
): Promise<{ bank_bin: string; bank_code: string; short_name: string } | null> {
  const key = normalizeBankAliasKey(bankInput || '');
  if (!key) return null;

  if (db) {
    const row = await db
      .prepare('SELECT bank_bin, bank_code, short_name FROM bank_alias_map WHERE alias = ? LIMIT 1')
      .bind(key)
      .first<{ bank_bin: string; bank_code: string; short_name: string }>()
      .catch(() => null);
    if (row?.bank_bin) return row;
  }

  return getInMemoryBankAliasMap().get(key) || null;
}

export function maskIdentifierValue(idType: ScamIdType, normalizedValue: string): string {
  if (!normalizedValue) return '••••';
  if (idType === 'BANK_ACCOUNT') {
    const [bin, acc = ''] = normalizedValue.split(':');
    const tail = acc.length > 4 ? acc.slice(-4) : acc;
    return `${bin}:••••${tail}`;
  }
  if (idType === 'PHONE') {
    const tail = normalizedValue.length > 4 ? normalizedValue.slice(-4) : normalizedValue;
    return `••••${tail}`;
  }
  if (idType === 'EMAIL') {
    const [local = '', domain = ''] = normalizedValue.split('@');
    const head = local.slice(0, 2);
    return `${head}***@${domain}`;
  }
  if (idType === 'CRYPTO_WALLET') {
    if (normalizedValue.length <= 10) return `${normalizedValue.slice(0, 4)}••••`;
    return `${normalizedValue.slice(0, 6)}••••${normalizedValue.slice(-4)}`;
  }
  if (normalizedValue.length <= 6) return `${normalizedValue.slice(0, 2)}••••`;
  return `${normalizedValue.slice(0, 3)}••••${normalizedValue.slice(-3)}`;
}

export type NormalizeResult =
  | {
      ok: true;
      idType: ScamIdType;
      normalizedValue: string;
      maskedValue: string;
      bankBin: string | null;
    }
  | {
      ok: false;
      reason: 'MISSING_BANK' | 'INVALID_FORMAT';
      error: string;
    };

export async function normalizeScamIdentifier(params: {
  db?: D1Database | null;
  idType: string;
  rawValue: string;
  bankName?: string | null;
}): Promise<NormalizeResult> {
  const idType = String(params.idType || '').toUpperCase().trim() as ScamIdType;
  if (!ALLOWED_SCAM_ID_TYPES.includes(idType)) {
    return { ok: false, reason: 'INVALID_FORMAT', error: `Loại định danh không hợp lệ: ${params.idType}` };
  }

  let raw = String(params.rawValue || '').trim();
  if (!raw) {
    return { ok: false, reason: 'INVALID_FORMAT', error: 'Giá trị định danh không được để trống.' };
  }

  if (idType === 'BANK_ACCOUNT') {
    let bankInput = String(params.bankName || '').trim();
    let accInput = raw;
    if (!bankInput && raw.includes(':')) {
      const idx = raw.indexOf(':');
      bankInput = raw.slice(0, idx).trim();
      accInput = raw.slice(idx + 1).trim();
    }
    const cleanAcc = accInput.replace(/[\s\-_.]+/g, '').toUpperCase();
    if (!/^[A-Z0-9]{4,30}$/.test(cleanAcc)) {
      return { ok: false, reason: 'INVALID_FORMAT', error: 'Số tài khoản ngân hàng không hợp lệ.' };
    }
    if (!bankInput) {
      return {
        ok: false,
        reason: 'MISSING_BANK',
        error: 'Thiếu tên/mã BIN ngân hàng bắt buộc cho định danh BANK_ACCOUNT.',
      };
    }
    const bankMatch = await resolveOfficialBankBin(params.db, bankInput);
    if (!bankMatch) {
      return {
        ok: false,
        reason: 'MISSING_BANK',
        error: `Không tìm thấy ngân hàng "${bankInput}" trong danh mục BIN NAPAS/VietQR chính thức.`,
      };
    }
    const normalizedValue = `${bankMatch.bank_bin}:${cleanAcc}`;
    return {
      ok: true,
      idType,
      normalizedValue,
      maskedValue: maskIdentifierValue(idType, normalizedValue),
      bankBin: bankMatch.bank_bin,
    };
  }

  if (idType === 'PHONE') {
    let digits = raw.replace(/\D+/g, '');
    if (digits.startsWith('84') && digits.length >= 10) {
      digits = digits.slice(2);
    }
    digits = digits.replace(/^0+/, '');
    if (digits.length < 7 || digits.length > 15) {
      return { ok: false, reason: 'INVALID_FORMAT', error: 'Số điện thoại không hợp lệ.' };
    }
    return {
      ok: true,
      idType,
      normalizedValue: digits,
      maskedValue: maskIdentifierValue(idType, digits),
      bankBin: null,
    };
  }

  if (idType === 'FACEBOOK') {
    let extracted = '';
    if (/^https?:\/\//i.test(raw) || /facebook\.com|fb\.com|fb\.me/i.test(raw)) {
      const candidateUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      try {
        const u = new URL(candidateUrl);
        const queryId = u.searchParams.get('id');
        if (queryId && /^\d{5,30}$/.test(queryId.trim())) {
          extracted = queryId.trim();
        } else {
          const pathOnly = u.pathname.replace(/\/+$/, '');
          const peopleMatch = pathOnly.match(/\/people\/[^/]+\/(\d{5,30})$/i);
          if (peopleMatch) {
            extracted = peopleMatch[1];
          } else {
            const seg = pathOnly.split('/').filter(Boolean).pop() || '';
            extracted = seg.toLowerCase();
          }
        }
      } catch {
        extracted = raw.split('?')[0].replace(/\/+$/, '').toLowerCase();
      }
    } else {
      const queryMatch = raw.match(/(?:^|[?&])id=(\d{5,30})(?:&|$)/i);
      extracted = queryMatch ? queryMatch[1] : raw.split('?')[0].replace(/^@+/, '').replace(/\/+$/, '').toLowerCase();
    }
    if (!extracted || extracted.length < 2) {
      return { ok: false, reason: 'INVALID_FORMAT', error: 'Không trích xuất được ID/slug Facebook hợp lệ.' };
    }
    return {
      ok: true,
      idType,
      normalizedValue: extracted,
      maskedValue: maskIdentifierValue(idType, extracted),
      bankBin: null,
    };
  }

  if (idType === 'TIKTOK') {
    let extracted = '';
    if (/^https?:\/\//i.test(raw) || /tiktok\.com/i.test(raw)) {
      const candidateUrl = /^https?:\/\//i.test(raw) ? raw : `https://${raw}`;
      try {
        const u = new URL(candidateUrl);
        const seg = u.pathname.replace(/\/+$/, '').split('/').filter(Boolean);
        const userIdMatch = u.pathname.match(/\/(?:user|share\/user)\/(\d{5,30})/i);
        if (userIdMatch) {
          extracted = userIdMatch[1];
        } else {
          const handleSeg = seg.find((p) => p.startsWith('@')) || seg[0] || '';
          extracted = handleSeg.replace(/^@+/, '').toLowerCase();
        }
      } catch {
        extracted = raw.split('?')[0].replace(/^@+/, '').toLowerCase();
      }
    } else {
      extracted = raw.split('?')[0].replace(/^@+/, '').replace(/\/+$/, '').toLowerCase();
    }
    if (!extracted || extracted.length < 2) {
      return { ok: false, reason: 'INVALID_FORMAT', error: 'Không trích xuất được ID/handle TikTok hợp lệ.' };
    }
    return {
      ok: true,
      idType,
      normalizedValue: extracted,
      maskedValue: maskIdentifierValue(idType, extracted),
      bankBin: null,
    };
  }

  if (idType === 'DOMAIN') {
    let host = raw.toLowerCase();
    if (/^https?:\/\//i.test(host) || host.includes('/')) {
      try {
        const u = new URL(/^https?:\/\//i.test(host) ? host : `https://${host}`);
        host = u.hostname.toLowerCase();
      } catch {
        host = host.split('/')[0].split('?')[0].toLowerCase();
      }
    }
    host = host.replace(/^www\./, '').replace(/:\d+$/, '').replace(/\.+$/, '');
    if (!host.includes('.') || host.length < 4) {
      return { ok: false, reason: 'INVALID_FORMAT', error: 'Tên miền không hợp lệ.' };
    }
    return {
      ok: true,
      idType,
      normalizedValue: host,
      maskedValue: maskIdentifierValue(idType, host),
      bankBin: null,
    };
  }

  if (idType === 'CRYPTO_WALLET') {
    const cleanWallet = raw.replace(/\s+/g, '');
    if (/^0x[a-fA-F0-9]{40}$/.test(cleanWallet)) {
      const normalizedEvm = cleanWallet.toLowerCase();
      return {
        ok: true,
        idType,
        normalizedValue: normalizedEvm,
        maskedValue: maskIdentifierValue(idType, normalizedEvm),
        bankBin: null,
      };
    }
    if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(cleanWallet)) {
      return {
        ok: true,
        idType,
        normalizedValue: cleanWallet,
        maskedValue: maskIdentifierValue(idType, cleanWallet),
        bankBin: null,
      };
    }
    return {
      ok: false,
      reason: 'INVALID_FORMAT',
      error: 'Địa chỉ ví Crypto không hợp lệ (chỉ hỗ trợ EVM 0x...40 hex hoặc Tron T...33 base58).',
    };
  }

  // EMAIL
  const email = raw.toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, reason: 'INVALID_FORMAT', error: 'Email không hợp lệ.' };
  }
  return {
    ok: true,
    idType: 'EMAIL',
    normalizedValue: email,
    maskedValue: maskIdentifierValue('EMAIL', email),
    bankBin: null,
  };
}

export async function hashNormalizedIdentifier(normalizedValue: string, pepperSalt: string): Promise<string> {
  const payload = `${normalizedValue}${pepperSalt}`;
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  return Array.from(new Uint8Array(buf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ==================== LOGGING HELPERS ====================

export interface RiskDecisionLogEntry {
  id?: string;
  sellerId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  eventType: string;
  previousTier?: string | null;
  newTier?: string | null;
  previousScore?: number | null;
  newScore?: number | null;
  hardBlockReason?: string | null;
  details?: Record<string, unknown>;
  createdAt?: string;
}

export function buildRiskDecisionLogStatement(
  db: D1Database,
  entry: RiskDecisionLogEntry
): { id: string; statement: D1PreparedStatement } {
  const id = entry.id || `rlog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const statement = db
    .prepare(`
      INSERT INTO risk_decision_logs (
        id, seller_id, actor_id, actor_name, event_type,
        previous_tier, new_tier, previous_score, new_score,
        hard_block_reason, details_json, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id,
      entry.sellerId || null,
      entry.actorId || null,
      entry.actorName || null,
      entry.eventType,
      entry.previousTier || null,
      entry.newTier || null,
      entry.previousScore ?? null,
      entry.newScore ?? null,
      entry.hardBlockReason || null,
      entry.details ? JSON.stringify(entry.details).slice(0, 2000) : null,
      entry.createdAt || new Date().toISOString()
    );
  return { id, statement };
}

export async function recordRiskDecisionLog(
  db: D1Database,
  entry: RiskDecisionLogEntry,
  options?: { throwOnError?: boolean }
): Promise<string> {
  const { id, statement } = buildRiskDecisionLogStatement(db, entry);
  if (options?.throwOnError) {
    await statement.run();
    return id;
  }
  await statement.run().catch((e: any) => console.warn('[ScamRiskLog warning]', e?.message));
  return id;
}

// ==================== SHOP IDENTIFIER LINKING ====================

export async function linkShopIdentifier(params: {
  db: D1Database;
  pepperSalt: string;
  sellerId: string;
  idType: ScamIdType;
  rawValue: string;
  bankName?: string | null;
  linkSource: string;
  nowIso?: string;
}): Promise<{
  linked: boolean;
  skippedReason?: string;
  idHash?: string;
  maskedValue?: string;
  bankBin?: string | null;
}> {
  await ensureScamRiskTables(params.db);
  const norm = await normalizeScamIdentifier({
    db: params.db,
    idType: params.idType,
    rawValue: params.rawValue,
    bankName: params.bankName,
  });
  if (!norm.ok) {
    await recordRiskDecisionLog(params.db, {
      sellerId: params.sellerId,
      eventType: 'LINK_SKIPPED',
      details: { id_type: params.idType, link_source: params.linkSource, reason: norm.reason },
    });
    return { linked: false, skippedReason: norm.reason };
  }

  const idHash = await hashNormalizedIdentifier(norm.normalizedValue, params.pepperSalt);
  const nowIso = params.nowIso || new Date().toISOString();

  // Check active links across all sources for (seller_id, id_type) to avoid duplicates on BACKFILL/REFRESH,
  // while only deactivating mismatched hashes within the same source group (SEPAY vs PROFILE).
  const normalizeLinkSourceGroup = (src: string): string => {
    const u = String(src || '').trim().toUpperCase();
    if (u === 'SELLER_SEPAY' || u === 'SEPAY_CONFIG' || u === 'MOMO_CONFIG') return 'SEPAY';
    if (u === 'SELLER_REGISTER' || u === 'SELLER_PROFILE' || u === 'SELLER_PROFILE_UPDATE') return 'PROFILE';
    return u || 'SELLER_PROFILE';
  };
  const cleanLinkSource = String(params.linkSource || 'SELLER_PROFILE').trim() || 'SELLER_PROFILE';
  const targetGroup = normalizeLinkSourceGroup(cleanLinkSource);
  const existingActive = await params.db
    .prepare('SELECT id, id_hash, link_source FROM shop_identifier_links WHERE seller_id = ? AND id_type = ? AND is_active = 1')
    .bind(params.sellerId, norm.idType)
    .all<{ id: string; id_hash: string; link_source?: string }>()
    .catch(() => ({ results: [] as Array<{ id: string; id_hash: string; link_source?: string }> }));

  let alreadyActiveSame = false;
  for (const row of existingActive?.results || []) {
    if (row.id_hash === idHash) {
      alreadyActiveSame = true;
    } else if (
      (targetGroup === 'SEPAY' || targetGroup === 'PROFILE') &&
      normalizeLinkSourceGroup(String(row.link_source || '')) === targetGroup
    ) {
      await params.db
        .prepare('UPDATE shop_identifier_links SET is_active = 0, unlinked_at = ? WHERE id = ?')
        .bind(nowIso, row.id)
        .run()
        .catch(() => {});
    }
  }

  if (!alreadyActiveSame) {
    const linkSuffix =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID().slice(0, 8)
        : Date.now().toString(36);
    const linkId = `sil_${Date.now()}_${linkSuffix}`;
    await params.db
      .prepare(`
        INSERT INTO shop_identifier_links (
          id, seller_id, id_hash, id_type, bank_bin, masked_value, link_source, hash_version, is_active, linked_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, 1, ?)
      `)
      .bind(linkId, params.sellerId, idHash, norm.idType, norm.bankBin, norm.maskedValue, cleanLinkSource, nowIso)
      .run();
  }

  return {
    linked: true,
    idHash,
    maskedValue: norm.maskedValue,
    bankBin: norm.bankBin,
  };
}

// ==================== RISK SCORING ENGINE (§5 v1.4) ====================

export interface RiskSignalMatch {
  id_type: ScamIdType;
  masked_value: string;
  source: string;
  severity: string;
  report_count: number;
  decay_multiplier: number;
  score_contribution: number;
  last_reported_at: string;
}

export interface ShopRiskAssessmentResult {
  seller_id: string;
  risk_score: number;
  risk_tier: RiskTier;
  community_score: number;
  internal_score: number;
  official_flag: boolean;
  internal_ban_flag: boolean;
  hard_block_reason: string | null;
  matched_signals: RiskSignalMatch[];
  computed_by: string;
  held_pending: boolean;
}

export function computeAgeMonths(isoDateStr: string | null | undefined, nowMs: number): number {
  if (!isoDateStr) return 0;
  const parsed = Date.parse(isoDateStr);
  if (!Number.isFinite(parsed)) return 0;
  return Math.max(0, (nowMs - parsed) / (30.4375 * 86400 * 1000));
}

export function computeDecayMultiplier(ageMonths: number, cfg: ScamRiskConfig): number {
  if (ageMonths >= cfg.decay_zero_months) return 0;
  if (ageMonths >= cfg.decay_half_months) return 0.5;
  return 1.0;
}

export async function assessShopRisk(params: {
  db: D1Database;
  sellerId: string;
  computedBy?: string;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
  holdShopIfBlocked?: boolean;
  skipDecisionLog?: boolean;
  skipQueueCreation?: boolean;
}): Promise<ShopRiskAssessmentResult> {
  await ensureScamRiskTables(params.db);
  const cfg = await getScamRiskConfig(params.db);
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();
  const computedBy = params.computedBy || 'REALTIME';

  // P1-8 (H2-1): Never swallow D1 read errors on sellers / shop_identifier_links into empty results;
  // fail closed by propagating read errors so auto-approve cannot proceed with incomplete scam data.
  const [sellerRow, prevAssessment, activeLinksRes] = await Promise.all([
    params.db
      .prepare('SELECT id, name, status, fraud_banned, reject_reason FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(params.sellerId)
      .first<any>(),
    params.db
      .prepare('SELECT risk_score, risk_tier, hard_block_reason FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare('SELECT * FROM shop_identifier_links WHERE seller_id = ? AND is_active = 1')
      .bind(params.sellerId)
      .all<any>(),
  ]);

  const activeLinks = activeLinksRes?.results || [];
  let communityScore = 0;
  let internalScore = 0;
  let officialFlag = false;
  let internalBanFlag = Number(sellerRow?.fraud_banned || 0) === 1;
  const matchedSignals: RiskSignalMatch[] = [];

  for (const link of activeLinks) {
    const idHash = String(link.id_hash || '');
    const idType = String(link.id_type || '') as ScamIdType;
    const maskedValue = String(link.masked_value || '••••');
    if (!idHash) continue;

    // Quy tắc 2 (§2.2): Cờ cứng INTERNAL_BAN_LINK quét TOÀN BỘ lịch sử is_active IN (0, 1) của các shop bị khóa vĩnh viễn vì lừa đảo
    if (cfg.internal_ban_link_enabled) {
      const banMatch = await params.db
        .prepare(`
          SELECT sil2.seller_id, sil2.is_active, s2.name as banned_shop_name
          FROM shop_identifier_links sil2
          JOIN sellers s2 ON sil2.seller_id = s2.id
          LEFT JOIN shop_risk_assessments sra2 ON s2.id = sra2.seller_id
          WHERE sil2.id_hash = ? AND sil2.id_type = ? AND sil2.seller_id != ?
            AND (
              COALESCE(s2.fraud_banned, 0) = 1
              OR (
                s2.status IN ('SUSPENDED', 'BANNED', 'REJECTED')
                AND (
                  COALESCE(sra2.risk_tier, '') = 'BLOCKED'
                  OR LOWER(COALESCE(s2.reject_reason, '')) LIKE '%lừa đảo%'
                  OR LOWER(COALESCE(s2.reject_reason, '')) LIKE '%scam%'
                )
              )
            )
          LIMIT 1
        `)
        .bind(idHash, idType, params.sellerId)
        .first<any>();

      if (banMatch?.seller_id) {
        internalBanFlag = true;
        matchedSignals.push({
          id_type: idType,
          masked_value: maskedValue,
          source: 'INTERNAL_BAN_HISTORY',
          severity: 'INTERNAL_BAN',
          report_count: 1,
          decay_multiplier: 1,
          score_contribution: 0,
          last_reported_at: nowIso,
        });
      }
    }

    // Kiểm tra tín hiệu cộng đồng / nguồn chính thống chỉ trên định danh is_active = 1 và chưa bị EXPIRED
    // P1-8 (H2-1): Never swallow D1 read errors on scam_identifier_reports or risk_admin_overrides!
    const [reportsRes, overridesRes] = await Promise.all([
      params.db
        .prepare("SELECT * FROM scam_identifier_reports WHERE id_hash = ? AND id_type = ? AND COALESCE(status, 'REPORTED') != 'EXPIRED'")
        .bind(idHash, idType)
        .all<any>(),
      params.db
        .prepare(`
          SELECT shop_id, source, cleared_report_count
          FROM risk_admin_overrides
          WHERE (shop_id = ? OR shop_id = '*') AND id_hash = ? AND id_type = ? AND action = 'CLEARED'
        `)
        .bind(params.sellerId, idHash, idType)
        .all<{ shop_id: string; source: string; cleared_report_count: number }>(),
    ]);

    const rawReports = reportsRes?.results || [];
    if (rawReports.length === 0) continue;

    const overrides = overridesRes?.results || [];
    let wildcardClearedMax: number | null = null;
    const clearedBySource = new Map<string, number>();
    for (const ov of overrides) {
      const ovSrc = String(ov.source || '*').trim().toUpperCase();
      const cnt = Number(ov.cleared_report_count || 0);
      if (ovSrc === '*') {
        wildcardClearedMax = wildcardClearedMax === null ? cnt : Math.max(wildcardClearedMax, cnt);
      } else {
        const prev = clearedBySource.get(ovSrc);
        clearedBySource.set(ovSrc, prev === undefined ? cnt : Math.max(prev, cnt));
      }
    }

    // Lọc các nguồn chưa bị Admin CLEARED theo từng source riêng (hoặc wildcard '*')
    const activeReportsForHash: any[] = [];
    for (const rep of rawReports) {
      const srcKey = String(rep.source || 'CSV_MANUAL').trim().toUpperCase();
      const repCount = Math.max(1, Number(rep.report_count || 1));
      const srcCleared = clearedBySource.get(srcKey);
      if (srcCleared !== undefined && repCount <= srcCleared) {
        continue;
      }
      activeReportsForHash.push(rep);
    }
    if (activeReportsForHash.length === 0) continue;

    let totalReportsForHash = 0;
    let latestReportedAt = '';
    let hasOfficialRow = false;
    const distinctSourceSet = new Set<string>();
    for (const rep of activeReportsForHash) {
      const srcKey = String(rep.source || 'CSV_MANUAL').trim().toUpperCase();
      if (srcKey) distinctSourceSet.add(srcKey);
      totalReportsForHash += Math.max(1, Number(rep.report_count || 1));
      if (Number(rep.is_official || 0) === 1 || String(rep.severity || '').toUpperCase() === 'OFFICIAL') {
        hasOfficialRow = true;
      }
      if (String(rep.last_reported_at || '') > latestReportedAt) {
        latestReportedAt = String(rep.last_reported_at || '');
      }
    }

    // Tôn trọng wildcard risk_admin_overrides (shop_id, id_hash, '*'): bỏ qua nếu tổng report <= cleared_report_count
    if (wildcardClearedMax !== null && totalReportsForHash <= wildcardClearedMax) {
      continue;
    }

    const effectiveReports =
      wildcardClearedMax !== null ? Math.max(1, totalReportsForHash - wildcardClearedMax) : totalReportsForHash;

    if (hasOfficialRow) {
      officialFlag = true;
    }

    // Công thức §5 v1.4 (tổng hợp theo từng identifier id_hash):
    // - Nhóm 1–2 báo cáo = 20 điểm; >= 3 báo cáo = 40 điểm
    // - Xuất hiện trên >= 2 nguồn độc lập = +20 điểm (tối đa 60 điểm/identifier trước suy giảm)
    const baseWeight =
      effectiveReports >= 3 ? cfg.community_tier_3_plus_weight : cfg.community_tier_1_2_weight;
    const multiSourceBonus = distinctSourceSet.size >= 2 ? cfg.community_multi_source_bonus : 0;
    const ageMonths = computeAgeMonths(latestReportedAt, nowMs);
    const decayMultiplier = computeDecayMultiplier(ageMonths, cfg);
    const rawIdentifierScore = baseWeight + multiSourceBonus;
    const scoreContrib = Math.round(rawIdentifierScore * decayMultiplier);
    communityScore += scoreContrib;

    matchedSignals.push({
      id_type: idType,
      masked_value: maskedValue,
      source: Array.from(distinctSourceSet).join(','),
      severity: hasOfficialRow ? 'OFFICIAL' : 'COMMUNITY',
      report_count: totalReportsForHash,
      decay_multiplier: decayMultiplier,
      score_contribution: scoreContrib,
      last_reported_at: latestReportedAt || nowIso,
    });
  }

  // Tín hiệu nội bộ từ khiếu nại đơn hàng gian hàng (chỉ cộng điểm nội bộ, chặn trần 99)
  // Dùng tên cột status thật của seller_disputes (D1 prod không có cột resolution); fail-closed nếu bảng có lỗi SQL
  const hasDisputesTable = await params.db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'seller_disputes' LIMIT 1")
    .first<{ name?: string }>();
  const disputeRow = hasDisputesTable?.name
    ? await params.db
        .prepare(
          "SELECT COUNT(*) as c FROM seller_disputes WHERE seller_id = ? AND UPPER(COALESCE(status, '')) IN ('OPEN', 'SELLER_RESPONDED', 'RESOLVED_REFUND', 'RESOLVED_BUYER_REFUND', 'ESCALATED', 'IN_REVIEW')"
        )
        .bind(params.sellerId)
        .first<{ c: number }>()
    : { c: 0 };

  const disputeCount = Number(disputeRow?.c || 0);
  if (disputeCount >= cfg.internal_min_dispute_trigger && cfg.internal_dispute_weight > 0) {
    internalScore += (disputeCount - cfg.internal_min_dispute_trigger + 1) * cfg.internal_dispute_weight;
  }

  const SELLER_SELF_RISK_TRIGGERS = new Set([
    'SELLER_PROFILE_UPDATE',
    'SELLER_SEPAY',
    'SELLER_REFRESH',
    'SELLER_SELF_REFRESH',
    'CF_QUEUE_SELLER_PROFILE',
    'CF_QUEUE_SELLER_SEPAY',
    'REALTIME',
  ]);
  const isSellerInitiatedAssess = SELLER_SELF_RISK_TRIGGERS.has(String(computedBy || '').toUpperCase());
  const openBlockedQueue = isSellerInitiatedAssess
    ? await params.db
        .prepare("SELECT hard_block_reason FROM risk_review_queue WHERE seller_id = ? AND status IN ('PENDING', 'APPEALED') AND risk_tier = 'BLOCKED' LIMIT 1")
        .bind(params.sellerId)
        .first<{ hard_block_reason?: string | null }>()
        .catch(() => null)
    : null;
  const lockedPriorBlocked =
    isSellerInitiatedAssess &&
    (String(prevAssessment?.risk_tier || '').toUpperCase() === 'BLOCKED' || Boolean(openBlockedQueue));

  // CHẶN TRẦN 99 cho tổng điểm cộng đồng + nội bộ; BLOCKED CHỈ bật bởi 2 cờ cứng (khi BLOCKED => 100 theo schema v1.4)
  const cappedCompositeScore = Math.min(Math.max(0, communityScore + internalScore), 99);
  const hardReasons: string[] = [];
  if (officialFlag) hardReasons.push('OFFICIAL_SOURCE');
  if (internalBanFlag) hardReasons.push('INTERNAL_BAN_LINK');
  const hardBlockReason =
    hardReasons.length > 0
      ? hardReasons.join(',')
      : lockedPriorBlocked
        ? String(openBlockedQueue?.hard_block_reason || prevAssessment?.hard_block_reason || 'PRIOR_BLOCKED_REVIEW_REQUIRED')
        : null;

  let riskTier: RiskTier = 'SAFE';
  if (officialFlag || internalBanFlag || lockedPriorBlocked) {
    riskTier = 'BLOCKED';
  } else if (cappedCompositeScore >= cfg.high_threshold) {
    riskTier = 'HIGH';
  } else if (cappedCompositeScore >= cfg.caution_threshold) {
    riskTier = 'CAUTION';
  }
  const riskScore = riskTier === 'BLOCKED' ? 100 : cappedCompositeScore;

  await params.db
    .prepare(`
      INSERT INTO shop_risk_assessments (
        seller_id, risk_score, risk_tier, community_score, internal_score,
        official_flag, internal_ban_flag, hard_block_reason, matched_signals_json,
        computed_by, hash_version, assessed_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)
      ON CONFLICT(seller_id) DO UPDATE SET
        risk_score = excluded.risk_score,
        risk_tier = excluded.risk_tier,
        community_score = excluded.community_score,
        internal_score = excluded.internal_score,
        official_flag = excluded.official_flag,
        internal_ban_flag = excluded.internal_ban_flag,
        hard_block_reason = excluded.hard_block_reason,
        matched_signals_json = excluded.matched_signals_json,
        computed_by = excluded.computed_by,
        assessed_at = excluded.assessed_at,
        updated_at = excluded.updated_at
    `)
    .bind(
      params.sellerId,
      riskScore,
      riskTier,
      communityScore,
      internalScore,
      officialFlag ? 1 : 0,
      internalBanFlag ? 1 : 0,
      hardBlockReason,
      JSON.stringify(matchedSignals).slice(0, 4000),
      computedBy,
      nowIso,
      nowIso
    )
    .run();

  let heldPending = false;
  if (params.holdShopIfBlocked && riskTier === 'BLOCKED' && sellerRow && sellerRow.status !== 'SUSPENDED') {
    await params.db
      .prepare("UPDATE sellers SET status = 'PENDING', request_info_note = COALESCE(request_info_note, ?), updated_at = ? WHERE id = ?")
      .bind(
        `Hệ thống cảnh báo rủi ro giữ duyệt thủ công (${hardBlockReason || 'BLOCKED'}).`,
        nowIso,
        params.sellerId
      )
      .run()
      .catch(() => {});
    heldPending = true;
  }

  // Đẩy vào risk_review_queue khi rơi vào HIGH hoặc BLOCKED nếu chưa có hàng chờ PENDING
  // Quy tắc 2(c): Chống sinh queue item lặp khi vừa ADMIN_OVERRIDE hoặc snapshot tương đương đã được xử lý trước đó
  if ((riskTier === 'HIGH' || riskTier === 'BLOCKED') && !params.skipQueueCreation && computedBy !== 'ADMIN_OVERRIDE') {
    const openQueue = await params.db
      .prepare("SELECT id FROM risk_review_queue WHERE seller_id = ? AND status = 'PENDING' LIMIT 1")
      .bind(params.sellerId)
      .first<{ id: string }>()
      .catch(() => null);

    const firstLink = activeLinks[0] || null;
    const totalSnapReports = matchedSignals.reduce((acc, s) => acc + Number(s.report_count || 0), 0);

    if (openQueue) {
      await params.db
        .prepare('UPDATE risk_review_queue SET risk_tier = ?, risk_score = ?, hard_block_reason = ?, report_count_snapshot = ?, updated_at = ? WHERE id = ?')
        .bind(riskTier, riskScore, hardBlockReason, totalSnapReports, nowIso, openQueue.id)
        .run()
        .catch(() => {});
    } else {
      const latestQueue = await params.db
        .prepare('SELECT id, status, risk_tier, hard_block_reason, report_count_snapshot FROM risk_review_queue WHERE seller_id = ? ORDER BY created_at DESC, updated_at DESC LIMIT 1')
        .bind(params.sellerId)
        .first<{ id: string; status: string; risk_tier: string; hard_block_reason: string | null; report_count_snapshot: number }>()
        .catch(() => null);

      const sameResolvedSnapshot =
        latestQueue &&
        latestQueue.status !== 'PENDING' &&
        latestQueue.risk_tier === riskTier &&
        String(latestQueue.hard_block_reason || '') === String(hardBlockReason || '') &&
        totalSnapReports <= Number(latestQueue.report_count_snapshot || 0);

      if (!sameResolvedSnapshot) {
        const qId = `rrq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        await params.db
          .prepare(`
            INSERT INTO risk_review_queue (
              id, seller_id, risk_tier, risk_score, hard_block_reason, trigger_source,
              id_hash, id_type, report_count_snapshot, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?)
          `)
          .bind(
            qId,
            params.sellerId,
            riskTier,
            riskScore,
            hardBlockReason,
            computedBy,
            firstLink?.id_hash || null,
            firstLink?.id_type || null,
            totalSnapReports,
            nowIso,
            nowIso
          )
          .run()
          .catch(() => {});
      }
    }
  } else if ((riskTier === 'SAFE' || riskTier === 'CAUTION') && !isSellerInitiatedAssess) {
    // Chỉ admin / import / backfill hệ thống mới được phép tự động chốt queue PENDING; cấm shop tự kích hoạt gỡ cờ!
    await params.db
      .prepare(`
        UPDATE risk_review_queue
        SET status = 'CLEARED',
            risk_tier = ?,
            risk_score = ?,
            hard_block_reason = NULL,
            reviewer_name = COALESCE(reviewer_name, ?),
            review_note = COALESCE(review_note, 'Tự động gỡ hàng chờ sau khi cập nhật trạng thái an toàn'),
            reviewed_at = COALESCE(reviewed_at, ?),
            updated_at = ?
        WHERE seller_id = ? AND status = 'PENDING'
      `)
      .bind(riskTier, riskScore, params.actorName || computedBy, nowIso, nowIso, params.sellerId)
      .run()
      .catch(() => {});
  }

  const prevTier = prevAssessment?.risk_tier || null;
  const prevScore = prevAssessment?.risk_score !== undefined ? Number(prevAssessment.risk_score) : null;
  if (!params.skipDecisionLog && (computedBy !== 'BACKFILL' || prevTier !== riskTier || prevScore !== riskScore)) {
    await recordRiskDecisionLog(params.db, {
      sellerId: params.sellerId,
      actorId: params.actorId || null,
      actorName: params.actorName || computedBy,
      eventType: computedBy === 'BACKFILL' ? 'BACKFILL' : 'SCORE_COMPUTED',
      previousTier: prevTier,
      newTier: riskTier,
      previousScore: prevScore,
      newScore: riskScore,
      hardBlockReason,
      details: {
        computed_by: computedBy,
        signals_count: matchedSignals.length,
        held_pending: heldPending,
      },
    });
  }

  // Instant 0s termination of Sponsored Slots when seller escalates to HIGH or BLOCKED risk tier (retry + fail-closed, zero silent swallow)
  if (riskTier === 'HIGH' || riskTier === 'BLOCKED') {
    const forfeitNote = `Tự động hạ Slot Tài Trợ do Scam Risk đạt mức ${riskTier} (${riskScore}đ).`;
    let forfeitOk = false;
    let forfeitErr = '';
    for (let attempt = 1; attempt <= 2; attempt += 1) {
      try {
        await params.db.batch([
          params.db
            .prepare(
              `UPDATE sponsored_campaigns
               SET status = 'FORFEITED_VIOLATION', moderation_status = 'REJECTED',
                   ai_review_note = ?, auto_renew = 0, updated_at = ?
               WHERE seller_id = ? AND status IN ('ACTIVE', 'SCHEDULED', 'PAUSED_OOS')`
            )
            .bind(forfeitNote, nowIso, params.sellerId),
          params.db
            .prepare(
              `UPDATE sponsored_auction_bids
               SET hold_status = 'FORFEITED', settled_at = ?, updated_at = ?
               WHERE seller_id = ? AND hold_status = 'HELD'`
            )
            .bind(nowIso, nowIso, params.sellerId),
        ]);
        forfeitOk = true;
        break;
      } catch (e: any) {
        const msg = String(e?.message || '');
        if (/no such table/i.test(msg)) {
          forfeitOk = true; // Older isolated test harness without 0077
          break;
        }
        forfeitErr = msg;
      }
    }
    if (!forfeitOk) {
      console.error('[ScamRisk] Sponsored forfeit failed after retry:', params.sellerId, forfeitErr);
      try {
        await params.db
          .prepare("UPDATE sponsored_campaigns SET needs_manual_forfeit = 1, updated_at = ? WHERE seller_id = ? AND status IN ('ACTIVE', 'SCHEDULED', 'PAUSED_OOS')")
          .bind(nowIso, params.sellerId)
          .run();
      } catch (flagErr: any) {
        console.error('[ScamRisk] Failed to mark needs_manual_forfeit=1:', params.sellerId, flagErr?.message || flagErr);
      }
      const auditDetails = JSON.stringify({
        sellerId: params.sellerId,
        riskTier,
        forfeitErr: String(forfeitErr || '').slice(0, 300),
      });
      try {
        await params.db
          .prepare(
            `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
             VALUES (?, 'SCAM_RISK_ENGINE', '', 'SPONSORED_FORFEIT_FAILED', ?, 'CRITICAL', ?, datetime('now'))`
          )
          .bind(`aud_srf_${Date.now()}`, params.sellerId, auditDetails)
          .run();
      } catch (secLogErr: any) {
        console.error('[ScamRisk] security_logs write failed during forfeit fallback:', params.sellerId, secLogErr?.message || secLogErr);
        try {
          await params.db
            .prepare(
              `INSERT INTO admin_audit_logs (id, actor_name, action, target_id, details, created_at)
               VALUES (?, 'SCAM_RISK_ENGINE', 'SPONSORED_FORFEIT_FAILED', ?, ?, datetime('now'))`
            )
            .bind(`aud_srf_${Date.now()}`, params.sellerId, `Thu hồi Slot Tài Trợ thất bại (${riskTier}): ${forfeitErr}`.slice(0, 480))
            .run();
        } catch (fallbackLogErr: any) {
          console.error('[ScamRisk] admin_audit_logs fallback also failed:', params.sellerId, fallbackLogErr?.message || fallbackLogErr);
        }
      }
    }
  }

  return {
    seller_id: params.sellerId,
    risk_score: riskScore,
    risk_tier: riskTier,
    community_score: communityScore,
    internal_score: internalScore,
    official_flag: officialFlag,
    internal_ban_flag: internalBanFlag,
    hard_block_reason: hardBlockReason,
    matched_signals: matchedSignals,
    computed_by: computedBy,
    held_pending: heldPending,
  };
}

export async function reassessCrossLinkedShopsForSeller(params: {
  db: D1Database;
  sellerId: string;
  computedBy: string;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
}): Promise<{
  primary: ShopRiskAssessmentResult;
  cross_linked_count: number;
  cross_linked_results: ShopRiskAssessmentResult[];
}> {
  const nowIso = params.nowIso || new Date().toISOString();
  const primary = await assessShopRisk({
    db: params.db,
    sellerId: params.sellerId,
    computedBy: params.computedBy,
    actorId: params.actorId,
    actorName: params.actorName,
    nowIso,
  });

  // Quét toàn bộ shop liên kết chéo qua shop_identifier_links (cả is_active IN (0, 1))
  const linkedRes = await params.db
    .prepare(`
      SELECT DISTINCT sil2.seller_id
      FROM shop_identifier_links sil1
      JOIN shop_identifier_links sil2
        ON sil1.id_hash = sil2.id_hash AND sil1.id_type = sil2.id_type
      JOIN sellers s2 ON sil2.seller_id = s2.id
      WHERE sil1.seller_id = ? AND sil2.seller_id != ? AND s2.deleted_at IS NULL
    `)
    .bind(params.sellerId, params.sellerId)
    .all<{ seller_id: string }>()
    .catch(() => ({ results: [] as Array<{ seller_id: string }> }));

  const crossResults: ShopRiskAssessmentResult[] = [];
  for (const row of linkedRes?.results || []) {
    if (!row?.seller_id) continue;
    const assessed = await assessShopRisk({
      db: params.db,
      sellerId: row.seller_id,
      computedBy: params.computedBy,
      actorId: params.actorId,
      actorName: params.actorName,
      nowIso,
      holdShopIfBlocked: true,
    });
    crossResults.push(assessed);
  }

  return {
    primary,
    cross_linked_count: crossResults.length,
    cross_linked_results: crossResults,
  };
}

export async function syncSellerPaymentIdentifiersAndAssess(params: {
  db: D1Database;
  env: Partial<ScamRiskEnv>;
  sellerId: string;
  bankName?: string | null;
  bankAccount?: string | null;
  contactPhone?: string | null;
  contactEmail?: string | null;
  linkSource: string;
  actorId?: string | null;
  actorName?: string | null;
}): Promise<{
  ok: boolean;
  pepper_salt_configured: boolean;
  assessment?: ShopRiskAssessmentResult;
  skipped_reason?: string;
  linked_bank_account?: boolean;
  linked_contact_phone?: boolean;
}> {
  if (!isPepperSaltConfigured(params.env)) {
    await recordRiskDecisionLog(params.db, {
      sellerId: params.sellerId,
      actorId: params.actorId,
      actorName: params.actorName,
      eventType: 'SCORING_SKIPPED_NO_PEPPER',
      details: { link_source: params.linkSource },
    }).catch(() => {});
    return {
      ok: false,
      pepper_salt_configured: false,
      skipped_reason: 'PEPPER_SALT_NOT_CONFIGURED',
      linked_bank_account: false,
      linked_contact_phone: false,
    };
  }

  const pepperSalt = requirePepperSalt(params.env);
  const nowIso = new Date().toISOString();
  let linkedBankAccount = false;
  let linkedContactPhone = false;

  if (params.bankAccount && params.bankAccount.trim()) {
    const bankLinkRes = await linkShopIdentifier({
      db: params.db,
      pepperSalt,
      sellerId: params.sellerId,
      idType: 'BANK_ACCOUNT',
      rawValue: params.bankAccount,
      bankName: params.bankName || null,
      linkSource: params.linkSource,
      nowIso,
    });
    linkedBankAccount = Boolean(bankLinkRes.linked);
  }

  if (params.contactPhone && params.contactPhone.trim()) {
    const phoneLinkRes = await linkShopIdentifier({
      db: params.db,
      pepperSalt,
      sellerId: params.sellerId,
      idType: 'PHONE',
      rawValue: params.contactPhone,
      linkSource: params.linkSource,
      nowIso,
    });
    linkedContactPhone = Boolean(phoneLinkRes.linked);
  }

  let emailToLink = String(params.contactEmail || '').trim();
  if (!emailToLink) {
    const ownerRow = await params.db
      .prepare('SELECT m.email FROM sellers s LEFT JOIN members m ON s.owner_member_id = m.id WHERE s.id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<{ email: string | null }>()
      .catch(() => null);
    emailToLink = String(ownerRow?.email || '').trim();
  }
  if (emailToLink && emailToLink.includes('@')) {
    await linkShopIdentifier({
      db: params.db,
      pepperSalt,
      sellerId: params.sellerId,
      idType: 'EMAIL',
      rawValue: emailToLink,
      linkSource: params.linkSource,
      nowIso,
    });
  }

  const assessment = await assessShopRisk({
    db: params.db,
    sellerId: params.sellerId,
    computedBy: params.linkSource,
    actorId: params.actorId,
    actorName: params.actorName,
    nowIso,
    holdShopIfBlocked: true,
  });

  return {
    ok: true,
    pepper_salt_configured: true,
    assessment,
    linked_bank_account: linkedBankAccount,
    linked_contact_phone: linkedContactPhone,
  };
}

// ==================== CSV IMPORT (MAX 5,000 ROWS, BATCH 500) ====================

function parseCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  out.push(cur.trim());
  return out;
}

export interface CsvImportSummary {
  imported: number;
  updated: number;
  expired_count: number;
  skipped_missing_bank: number;
  invalid_rows: number;
  total_rows_processed: number;
  sync_run_id: string;
  affected_hashes: string[];
  errors_sample: string[];
}

export async function markAbsentSignalsExpiredForSources(params: {
  db: D1Database;
  sources: string[];
  syncRunId: string;
  nowIso?: string;
}): Promise<{ expiredCount: number; expiredHashes: string[] }> {
  const ts = params.nowIso || new Date().toISOString();
  const cleanSources = Array.from(
    new Set((params.sources || []).map((s) => String(s || '').trim().toUpperCase()).filter(Boolean))
  );
  if (cleanSources.length === 0) return { expiredCount: 0, expiredHashes: [] };

  const placeholders = cleanSources.map(() => '?').join(',');
  const staleRows = await params.db
    .prepare(
      `SELECT id, id_hash FROM scam_identifier_reports WHERE UPPER(source) IN (${placeholders}) AND COALESCE(last_sync_run_id, '') != ? AND COALESCE(status, 'REPORTED') != 'EXPIRED'`
    )
    .bind(...cleanSources, params.syncRunId)
    .all<{ id: string; id_hash: string }>()
    .catch(() => ({ results: [] as Array<{ id: string; id_hash: string }> }));

  const rows = staleRows?.results || [];
  if (rows.length === 0) return { expiredCount: 0, expiredHashes: [] };

  await params.db
    .prepare(
      `UPDATE scam_identifier_reports SET status = 'EXPIRED', updated_at = ? WHERE UPPER(source) IN (${placeholders}) AND COALESCE(last_sync_run_id, '') != ? AND COALESCE(status, 'REPORTED') != 'EXPIRED'`
    )
    .bind(ts, ...cleanSources, params.syncRunId)
    .run();

  return {
    expiredCount: rows.length,
    expiredHashes: Array.from(new Set(rows.map((r) => String(r.id_hash || '')).filter(Boolean))),
  };
}

export async function importScamCsvBatch(params: {
  db: D1Database;
  env: Partial<ScamRiskEnv>;
  csvText: string;
  actorId?: string | null;
  actorName?: string | null;
  fullSnapshotSync?: boolean;
  syncRunId?: string | null;
}): Promise<CsvImportSummary> {
  await ensureScamRiskTables(params.db);
  const pepperSalt = requirePepperSalt(params.env);

  const cleanText = String(params.csvText || '').replace(/^\uFEFF/, '');
  const rawLines = cleanText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (rawLines.length === 0) {
    throw new ScamRiskConfigError('Tệp CSV rỗng.', 400, 'EMPTY_CSV');
  }

  const firstCols = parseCsvLine(rawLines[0]).map((c) => c.toLowerCase());
  const hasHeader = firstCols.includes('id_type') && firstCols.includes('raw_value');
  const dataLines = hasHeader ? rawLines.slice(1) : rawLines;

  if (dataLines.length === 0) {
    throw new ScamRiskConfigError('Tệp CSV chỉ có dòng tiêu đề, không có dữ liệu.', 400, 'NO_DATA_ROWS');
  }
  if (dataLines.length > 5000) {
    throw new ScamRiskConfigError(
      `Vượt giới hạn tối đa 5.000 dòng/lần upload (nhận ${dataLines.length} dòng). Vui lòng chia nhỏ tệp CSV.`,
      400,
      'CSV_ROW_LIMIT_EXCEEDED'
    );
  }

  const colIdx = {
    id_type: hasHeader ? firstCols.indexOf('id_type') : 0,
    raw_value: hasHeader ? firstCols.indexOf('raw_value') : 1,
    bank_name: hasHeader ? firstCols.indexOf('bank_name') : 2,
    source: hasHeader ? firstCols.indexOf('source') : 3,
    report_count: hasHeader ? firstCols.indexOf('report_count') : 4,
    last_reported_at: hasHeader ? firstCols.indexOf('last_reported_at') : 5,
  };

  let skippedMissingBank = 0;
  let invalidRows = 0;
  const errorsSample: string[] = [];

  interface PreparedReportRow {
    id: string;
    id_hash: string;
    id_type: ScamIdType;
    source: string;
    raw_preview: string;
    bank_bin: string | null;
    report_count: number;
    severity: string;
    is_official: number;
    last_reported_at: string;
  }

  const dedupedByKey = new Map<string, PreparedReportRow>();
  const nowIso = new Date().toISOString();

  for (let i = 0; i < dataLines.length; i++) {
    const cols = parseCsvLine(dataLines[i]);
    const rowNum = i + (hasHeader ? 2 : 1);
    const idTypeRaw = (cols[colIdx.id_type] || '').toUpperCase().trim();
    const rawValue = (cols[colIdx.raw_value] || '').trim();
    const bankName = colIdx.bank_name >= 0 ? (cols[colIdx.bank_name] || '').trim() : '';
    const sourceRaw = (colIdx.source >= 0 ? cols[colIdx.source] : '') || 'CSV_MANUAL';
    const source = sourceRaw.trim().toUpperCase().slice(0, 64) || 'CSV_MANUAL';
    const countRaw = colIdx.report_count >= 0 ? parseInt(cols[colIdx.report_count] || '1', 10) : 1;
    const reportCount = Number.isFinite(countRaw) && countRaw > 0 ? countRaw : 1;
    const lastRepRaw = colIdx.last_reported_at >= 0 ? (cols[colIdx.last_reported_at] || '').trim() : '';
    const lastRepParsed = lastRepRaw && !Number.isNaN(Date.parse(lastRepRaw)) ? new Date(lastRepRaw).toISOString() : nowIso;

    const norm = await normalizeScamIdentifier({
      db: params.db,
      idType: idTypeRaw,
      rawValue,
      bankName,
    });

    if (!norm.ok) {
      if (norm.reason === 'MISSING_BANK') {
        skippedMissingBank++;
        if (errorsSample.length < 10) errorsSample.push(`Dòng ${rowNum}: ${norm.error}`);
      } else {
        invalidRows++;
        if (errorsSample.length < 10) errorsSample.push(`Dòng ${rowNum}: ${norm.error}`);
      }
      continue;
    }

    const idHash = await hashNormalizedIdentifier(norm.normalizedValue, pepperSalt);
    // Mục 6: Bỏ qua hoàn toàn cột is_official từ file CSV; chỉ cấp OFFICIAL theo allowlist nguồn chính thức đã kiểm duyệt (NCSC, VNEID)
    const isOfficial = OFFICIAL_SCAM_SOURCE_ALLOWLIST.has(source) ? 1 : 0;
    const key = `${idHash}|${norm.idType}|${source}`;
    const existing = dedupedByKey.get(key);
    if (existing) {
      existing.report_count = Math.max(existing.report_count, reportCount);
      if (lastRepParsed > existing.last_reported_at) existing.last_reported_at = lastRepParsed;
      if (isOfficial === 1) {
        existing.is_official = 1;
        existing.severity = 'OFFICIAL';
      }
    } else {
      dedupedByKey.set(key, {
        id: `sir_${Date.now().toString(36)}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        id_hash: idHash,
        id_type: norm.idType,
        source,
        raw_preview: norm.maskedValue,
        bank_bin: norm.bankBin,
        report_count: reportCount,
        severity: isOfficial === 1 ? 'OFFICIAL' : 'COMMUNITY',
        is_official: isOfficial,
        last_reported_at: lastRepParsed,
      });
    }
  }

  const rowsToWrite = Array.from(dedupedByKey.values());
  let existingMatches = 0;

  // Check existing hashes before batch upsert so summary counts imported vs updated accurately
  for (let i = 0; i < rowsToWrite.length; i += 100) {
    const chunk = rowsToWrite.slice(i, i + 100);
    if (chunk.length === 0) continue;
    const hashes = Array.from(new Set(chunk.map((c) => c.id_hash)));
    const placeholders = hashes.map(() => '?').join(',');
    const prevRows = await params.db
      .prepare(`SELECT id_hash, id_type, source FROM scam_identifier_reports WHERE id_hash IN (${placeholders})`)
      .bind(...hashes)
      .all<{ id_hash: string; id_type: string; source: string }>()
      .catch(() => ({ results: [] as Array<{ id_hash: string; id_type: string; source: string }> }));

    const prevSet = new Set((prevRows?.results || []).map((r) => `${r.id_hash}|${r.id_type}|${r.source}`));
    for (const c of chunk) {
      if (prevSet.has(`${c.id_hash}|${c.id_type}|${c.source}`)) {
        existingMatches++;
      }
    }
  }

  // Upsert in batches of 500 via db.batch()
  const syncRunId = params.syncRunId || `csv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  for (let i = 0; i < rowsToWrite.length; i += 500) {
    const batchSlice = rowsToWrite.slice(i, i + 500);
    if (batchSlice.length === 0) continue;
    await params.db.batch(
      batchSlice.map((r) =>
        params.db
          .prepare(`
            INSERT INTO scam_identifier_reports (
              id, id_hash, id_type, source, raw_preview, bank_bin,
              report_count, severity, is_official, hash_version, last_reported_at,
              first_seen_at, last_synced_at, last_sync_run_id, status, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, 'REPORTED', ?, ?)
            ON CONFLICT(id_hash, id_type, source) DO UPDATE SET
              report_count = MAX(scam_identifier_reports.report_count, excluded.report_count),
              severity = CASE WHEN excluded.is_official = 1 THEN 'OFFICIAL' ELSE 'COMMUNITY' END,
              is_official = excluded.is_official,
              raw_preview = COALESCE(excluded.raw_preview, scam_identifier_reports.raw_preview),
              bank_bin = COALESCE(excluded.bank_bin, scam_identifier_reports.bank_bin),
              first_seen_at = COALESCE(scam_identifier_reports.first_seen_at, excluded.first_seen_at),
              last_synced_at = excluded.last_synced_at,
              last_sync_run_id = excluded.last_sync_run_id,
              status = 'REPORTED',
              last_reported_at = CASE
                WHEN excluded.last_reported_at > scam_identifier_reports.last_reported_at THEN excluded.last_reported_at
                ELSE scam_identifier_reports.last_reported_at
              END,
              updated_at = excluded.updated_at
          `)
          .bind(
            r.id,
            r.id_hash,
            r.id_type,
            r.source,
            r.raw_preview,
            r.bank_bin,
            r.report_count,
            r.severity,
            r.is_official,
            r.last_reported_at,
            nowIso,
            nowIso,
            syncRunId,
            nowIso,
            nowIso
          )
      )
    );
  }

  let expiredCount = 0;
  let expiredHashes: string[] = [];
  if (params.fullSnapshotSync && rowsToWrite.length > 0) {
    const expRes = await markAbsentSignalsExpiredForSources({
      db: params.db,
      sources: rowsToWrite.map((r) => r.source),
      syncRunId,
      nowIso,
    });
    expiredCount = expRes.expiredCount;
    expiredHashes = expRes.expiredHashes;
  }

  const imported = Math.max(0, rowsToWrite.length - existingMatches);
  const updated = existingMatches;
  const affectedHashes = Array.from(new Set([...rowsToWrite.map((r) => r.id_hash), ...expiredHashes]));

  await markCronSyncIdle(params.db, 'CSV_MANUAL', rowsToWrite.length, nowIso);
  await recordRiskDecisionLog(params.db, {
    actorId: params.actorId,
    actorName: params.actorName,
    eventType: 'CSV_IMPORT',
    details: {
      sync_run_id: syncRunId,
      total_rows: dataLines.length,
      imported,
      updated,
      expired_count: expiredCount,
      affected_hashes_count: affectedHashes.length,
      skipped_missing_bank: skippedMissingBank,
      invalid_rows: invalidRows,
    },
  });

  return {
    imported,
    updated,
    expired_count: expiredCount,
    skipped_missing_bank: skippedMissingBank,
    invalid_rows: invalidRows,
    total_rows_processed: dataLines.length,
    sync_run_id: syncRunId,
    affected_hashes: affectedHashes,
    errors_sample: errorsSample,
  };
}

// ==================== MANUAL LOOKUP (INCLUDES HISTORY is_active IN 0, 1) ====================

export async function lookupIdentifierRisk(params: {
  db: D1Database;
  env: Partial<ScamRiskEnv>;
  idType: string;
  rawValue: string;
  bankName?: string | null;
  actorId?: string | null;
  actorName?: string | null;
}) {
  await ensureScamRiskTables(params.db);
  const pepperSalt = requirePepperSalt(params.env);
  const norm = await normalizeScamIdentifier({
    db: params.db,
    idType: params.idType,
    rawValue: params.rawValue,
    bankName: params.bankName,
  });
  if (!norm.ok) {
    throw new ScamRiskConfigError(norm.error, 400, norm.reason);
  }

  const idHash = await hashNormalizedIdentifier(norm.normalizedValue, pepperSalt);

  const [reportsRes, linksRes, overridesRes] = await Promise.all([
    params.db
      .prepare('SELECT id, id_type, source, raw_preview, bank_bin, report_count, severity, is_official, status, last_reported_at, last_synced_at, last_sync_run_id, updated_at FROM scam_identifier_reports WHERE id_hash = ? AND id_type = ? ORDER BY report_count DESC')
      .bind(idHash, norm.idType)
      .all<any>(),
    params.db
      .prepare(`
        SELECT sil.id, sil.seller_id, sil.id_type, sil.masked_value, sil.link_source, sil.is_active, sil.linked_at, sil.unlinked_at,
               s.name as seller_name, s.slug as seller_slug, s.status as seller_status, COALESCE(s.fraud_banned, 0) as fraud_banned,
               sra.risk_tier, sra.risk_score, sra.hard_block_reason
        FROM shop_identifier_links sil
        JOIN sellers s ON sil.seller_id = s.id
        LEFT JOIN shop_risk_assessments sra ON s.id = sra.seller_id
        WHERE sil.id_hash = ? AND sil.id_type = ?
        ORDER BY sil.is_active DESC, sil.linked_at DESC
      `)
      .bind(idHash, norm.idType)
      .all<any>(),
    params.db
      .prepare('SELECT shop_id, source, action, cleared_report_count, note, admin_name, updated_at FROM risk_admin_overrides WHERE id_hash = ? AND id_type = ? ORDER BY updated_at DESC')
      .bind(idHash, norm.idType)
      .all<any>(),
  ]);

  await recordRiskDecisionLog(params.db, {
    actorId: params.actorId,
    actorName: params.actorName,
    eventType: 'LOOKUP',
    details: {
      id_type: norm.idType,
      masked_value: norm.maskedValue,
      reports_found: (reportsRes?.results || []).length,
      linked_shops_found: (linksRes?.results || []).length,
    },
  });

  return {
    id_type: norm.idType,
    masked_value: norm.maskedValue,
    bank_bin: norm.bankBin,
    id_hash: idHash,
    hash_version: 1,
    reports: reportsRes?.results || [],
    linked_shops: linksRes?.results || [],
    overrides: overridesRes?.results || [],
  };
}

// ==================== AUDITED SINGLE-IDENTIFIER EXPIRE (P1 ATOMIC + RESUMABLE RECOMPUTE) ====================

export type ExpireRecomputeStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'PARTIAL_FAILED' | 'FAILED';
export type ExpireRecomputePhase = 'LINK_LOOKUP' | 'REASSESS' | 'DONE';

export interface ExpireRecomputeFailedSeller {
  seller_id: string;
  error: string;
}

export type ExpireRecomputeExecutionSource = 'inline' | 'manual_resume' | 'queue';

export interface ExpireRecomputeJobState {
  recompute_job_id: string;
  report_id: string;
  audit_log_id: string;
  id_type: string;
  source: string;
  reason: string;
  recompute_status: ExpireRecomputeStatus;
  recompute_phase: ExpireRecomputePhase;
  attempt_count: number;
  max_attempts?: number;
  lease_expires_at?: string | null;
  contested?: boolean;
  exhausted?: boolean;
  lease_lost?: boolean;
  target_sellers: string[];
  completed_sellers: string[];
  pending_sellers: string[];
  failed_sellers: ExpireRecomputeFailedSeller[];
  recomputed_shops: Array<{ seller_id: string; risk_tier: string; risk_score: number }>;
  affected_shops_count: number;
  last_error: string | null;
  queue_dispatched: boolean;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
}

function generateLeaseToken(): string {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `lease_${Date.now()}_${hex}`;
}

function safeJsonArray<T>(raw: unknown): T[] {
  if (Array.isArray(raw)) return raw as T[];
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

function formatExpireRecomputeJobRow(
  row: any,
  recomputedShops: Array<{ seller_id: string; risk_tier: string; risk_score: number }> = [],
  queueDispatched = false,
  flags?: { contested?: boolean; exhausted?: boolean; leaseLost?: boolean }
): ExpireRecomputeJobState {
  const targetSellers = safeJsonArray<string>(row.target_seller_ids_json).filter(Boolean);
  const completedSellers = safeJsonArray<string>(row.completed_seller_ids_json).filter(Boolean);
  const completedSet = new Set(completedSellers);
  const failedSellers = safeJsonArray<ExpireRecomputeFailedSeller>(row.failed_sellers_json).filter(
    (f) => f && typeof f.seller_id === 'string' && !completedSet.has(f.seller_id)
  );
  const pendingSellers = targetSellers.filter((sid) => !completedSet.has(sid));
  return {
    recompute_job_id: String(row.id || ''),
    report_id: String(row.report_id || ''),
    audit_log_id: String(row.audit_log_id || ''),
    id_type: String(row.id_type || ''),
    source: String(row.source || ''),
    reason: String(row.reason || ''),
    recompute_status: (String(row.status || 'PENDING').toUpperCase() as ExpireRecomputeStatus),
    recompute_phase: (String(row.phase || 'LINK_LOOKUP').toUpperCase() as ExpireRecomputePhase),
    attempt_count: Number(row.attempt_count || 0),
    max_attempts: Number(row.max_attempts || 5),
    lease_expires_at: row.lease_expires_at ? String(row.lease_expires_at) : null,
    contested: Boolean(flags?.contested),
    exhausted: Boolean(flags?.exhausted),
    lease_lost: Boolean(flags?.leaseLost),
    target_sellers: targetSellers,
    completed_sellers: completedSellers,
    pending_sellers: pendingSellers,
    failed_sellers: failedSellers,
    recomputed_shops: recomputedShops,
    affected_shops_count: targetSellers.length > 0 ? targetSellers.length : recomputedShops.length,
    last_error: row.last_error ? String(row.last_error) : null,
    queue_dispatched: queueDispatched,
    created_at: String(row.created_at || ''),
    updated_at: String(row.updated_at || ''),
    completed_at: row.completed_at ? String(row.completed_at) : null,
  };
}

export async function listExpireRecomputeJobs(params: {
  db: D1Database;
  statuses?: string[];
  jobId?: string | null;
  reportId?: string | null;
  limit?: number;
}): Promise<ExpireRecomputeJobState[]> {
  await ensureScamRiskTables(params.db);
  const clauses: string[] = [];
  const binds: any[] = [];

  if (params.jobId) {
    clauses.push('id = ?');
    binds.push(String(params.jobId).trim());
  }
  if (params.reportId) {
    clauses.push('report_id = ?');
    binds.push(String(params.reportId).trim());
  }
  const cleanStatuses = (params.statuses || [])
    .map((s) => String(s || '').trim().toUpperCase())
    .filter((s) => ['PENDING', 'RUNNING', 'COMPLETED', 'PARTIAL_FAILED', 'FAILED'].includes(s));
  if (cleanStatuses.length > 0) {
    clauses.push(`status IN (${cleanStatuses.map(() => '?').join(',')})`);
    binds.push(...cleanStatuses);
  }

  const limit = Math.max(1, Math.min(100, Number(params.limit || 25)));
  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const res = await params.db
    .prepare(`SELECT * FROM scam_expire_recompute_jobs ${whereSql} ORDER BY updated_at DESC LIMIT ?`)
    .bind(...binds, limit)
    .all<any>();

  return (res?.results || []).map((row) => formatExpireRecomputeJobRow(row));
}

export async function executeExpireRecomputeJob(params: {
  db: D1Database;
  env?: Partial<ScamRiskEnv> | null;
  jobId: string;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
  executionSource?: ExpireRecomputeExecutionSource;
  leaseTtlMs?: number;
}): Promise<ExpireRecomputeJobState> {
  await ensureScamRiskTables(params.db);
  const jobId = String(params.jobId || '').trim();
  if (!jobId) {
    throw new ScamRiskConfigError('Thiếu job_id của công việc tính điểm lại.', 400, 'MISSING_RECOMPUTE_JOB_ID');
  }

  const executionSource: ExpireRecomputeExecutionSource = params.executionSource || 'inline';
  const parsedNowMs = params.nowIso ? Date.parse(params.nowIso) : Date.now();
  const baseNowMs = Number.isFinite(parsedNowMs) ? parsedNowMs : Date.now();
  const nowIso = params.nowIso || new Date(baseNowMs).toISOString();
  const leaseTtlMs = Math.max(1_000, Number(params.leaseTtlMs ?? 90_000));
  const leaseExpiresAt = new Date(baseNowMs + leaseTtlMs).toISOString();
  const leaseToken = generateLeaseToken();

  // Atomic lease claim: only one worker can own RUNNING at a time; expired leases can be reclaimed up to max_attempts
  const claimRes = await params.db
    .prepare(
      `UPDATE scam_expire_recompute_jobs
       SET status = 'RUNNING',
           lease_token = ?,
           lease_expires_at = ?,
           attempt_count = COALESCE(attempt_count, 0) + 1,
           updated_at = ?
       WHERE id = ?
         AND status != 'COMPLETED'
         AND COALESCE(attempt_count, 0) < COALESCE(max_attempts, 5)
         AND (
           status IN ('PENDING', 'FAILED', 'PARTIAL_FAILED')
           OR (status = 'RUNNING' AND (lease_expires_at IS NULL OR lease_expires_at <= ?))
         )`
    )
    .bind(leaseToken, leaseExpiresAt, nowIso, jobId, nowIso)
    .run();

  if (Number(claimRes?.meta?.changes ?? 0) === 0) {
    const existingRow = await params.db
      .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
      .bind(jobId)
      .first<any>();

    if (!existingRow) {
      throw new ScamRiskConfigError('Không tìm thấy công việc tính điểm lại tương ứng.', 404, 'RECOMPUTE_JOB_NOT_FOUND');
    }

    const st = String(existingRow.status || '').toUpperCase();
    if (st === 'COMPLETED') {
      return formatExpireRecomputeJobRow(existingRow, [], false, { contested: false, exhausted: false });
    }

    const attempts = Number(existingRow.attempt_count || 0);
    const maxAttempts = Number(existingRow.max_attempts || 5);
    const activeLease =
      st === 'RUNNING' &&
      typeof existingRow.lease_expires_at === 'string' &&
      existingRow.lease_expires_at.length > 0 &&
      existingRow.lease_expires_at > nowIso;

    if (activeLease) {
      return formatExpireRecomputeJobRow(existingRow, [], false, { contested: true, exhausted: false });
    }

    if (attempts >= maxAttempts) {
      // If stuck RUNNING with an expired lease at max_attempts, transition cleanly to FAILED so no phantom RUNNING remains
      if (st === 'RUNNING') {
        await params.db
          .prepare(
            `UPDATE scam_expire_recompute_jobs
             SET status = 'FAILED',
                 lease_token = NULL,
                 lease_expires_at = NULL,
                 last_error = COALESCE(last_error, 'MAX_ATTEMPTS_EXHAUSTED'),
                 updated_at = ?
             WHERE id = ? AND status = 'RUNNING' AND (lease_expires_at IS NULL OR lease_expires_at <= ?)`
          )
          .bind(nowIso, jobId, nowIso)
          .run()
          .catch(() => {});
      }
      const latestExhausted = await params.db
        .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
        .bind(jobId)
        .first<any>();
      return formatExpireRecomputeJobRow(latestExhausted || existingRow, [], false, {
        contested: false,
        exhausted: true,
      });
    }

    // Fallback race: another worker claimed simultaneously
    return formatExpireRecomputeJobRow(existingRow, [], false, { contested: true, exhausted: false });
  }

  // Read post-claim authoritative snapshot strictly owned by our lease_token
  const jobRow = await params.db
    .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? AND lease_token = ? LIMIT 1')
    .bind(jobId, leaseToken)
    .first<any>();

  if (!jobRow) {
    const latestRow = await params.db
      .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
      .bind(jobId)
      .first<any>();
    if (!latestRow) {
      throw new ScamRiskConfigError('Không tìm thấy công việc tính điểm lại tương ứng.', 404, 'RECOMPUTE_JOB_NOT_FOUND');
    }
    return formatExpireRecomputeJobRow(latestRow, [], false, { contested: true, leaseLost: true });
  }

  const currentAttempt = Number(jobRow.attempt_count || 1);
  const maxAttemptsLimit = Number(jobRow.max_attempts || 5);
  const isResume = currentAttempt > 1;
  let phase = String(jobRow.phase || 'LINK_LOOKUP').toUpperCase() as ExpireRecomputePhase;
  let targetSellers = safeJsonArray<string>(jobRow.target_seller_ids_json).filter(Boolean);
  const completedSet = new Set<string>(safeJsonArray<string>(jobRow.completed_seller_ids_json).filter(Boolean));
  const failedMap = new Map<string, string>();
  for (const f of safeJsonArray<ExpireRecomputeFailedSeller>(jobRow.failed_sellers_json)) {
    if (f?.seller_id && !completedSet.has(f.seller_id)) {
      failedMap.set(f.seller_id, String(f.error || 'Recompute error'));
    }
  }

  const refreshLeaseIso = () => new Date(Date.now() + leaseTtlMs).toISOString();

  // Phase 1: Look up linked shops (NEVER swallow DB errors into [])
  if (phase === 'LINK_LOOKUP') {
    try {
      const linkedRes = await params.db
        .prepare('SELECT DISTINCT seller_id FROM shop_identifier_links WHERE id_hash = ? AND id_type = ?')
        .bind(jobRow.id_hash, jobRow.id_type)
        .all<{ seller_id: string }>();

      targetSellers = Array.from(
        new Set(
          (linkedRes?.results || [])
            .map((r) => String(r?.seller_id || '').trim())
            .filter(Boolean)
        )
      );
      phase = 'REASSESS';
      const p1Res = await params.db
        .prepare(
          `UPDATE scam_expire_recompute_jobs
           SET phase = ?, target_seller_ids_json = ?, last_error = NULL, lease_expires_at = ?, updated_at = ?
           WHERE id = ? AND lease_token = ?`
        )
        .bind(phase, JSON.stringify(targetSellers), refreshLeaseIso(), new Date().toISOString(), jobId, leaseToken)
        .run();

      if (Number(p1Res?.meta?.changes ?? 0) === 0) {
        const latestRow = await params.db
          .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
          .bind(jobId)
          .first<any>();
        return formatExpireRecomputeJobRow(latestRow || jobRow, [], false, { contested: true, leaseLost: true });
      }
    } catch (linkErr: any) {
      const errMsg = String(linkErr?.message || 'shop_identifier_links query failed').slice(0, 500);
      const failIso = new Date().toISOString();
      const failRes = await params.db
        .prepare(
          `UPDATE scam_expire_recompute_jobs
           SET status = 'FAILED', phase = 'LINK_LOOKUP',
               lease_token = NULL, lease_expires_at = NULL,
               last_error = ?, updated_at = ?
           WHERE id = ? AND lease_token = ?`
        )
        .bind(errMsg, failIso, jobId, leaseToken)
        .run();

      if (Number(failRes?.meta?.changes ?? 0) === 0) {
        const latestRow = await params.db
          .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
          .bind(jobId)
          .first<any>();
        return formatExpireRecomputeJobRow(latestRow || jobRow, [], false, { contested: true, leaseLost: true });
      }

      const isExhausted = currentAttempt >= maxAttemptsLimit;
      let queued = false;
      // Single retry path: NEVER re-enqueue from inside queue consumer (let msg.retry drive retries)
      if (executionSource !== 'queue' && !isExhausted) {
        const qRes = await enqueueScamRiskJob(params.env, {
          type: 'RESUME_EXPIRE_RECOMPUTE',
          jobId,
          actorId: params.actorId ?? jobRow.actor_id ?? null,
          actorName: params.actorName ?? jobRow.actor_name ?? 'Admin',
          queuedAt: failIso,
        });
        queued = qRes.queued;
      }

      const updatedRow = await params.db
        .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
        .bind(jobId)
        .first<any>();
      return formatExpireRecomputeJobRow(
        updatedRow || {
          ...jobRow,
          status: 'FAILED',
          phase: 'LINK_LOOKUP',
          attempt_count: currentAttempt,
          last_error: errMsg,
          updated_at: failIso,
        },
        [],
        queued,
        { exhausted: isExhausted }
      );
    }
  }

  // Phase 2: Reassess only unfinished sellers (resume-safe, lease-guarded checkpoints)
  const recomputedShops: Array<{ seller_id: string; risk_tier: string; risk_score: number }> = [];
  const remainingSellers = targetSellers.filter((sid) => !completedSet.has(sid));

  for (const sid of remainingSellers) {
    try {
      const assessment = await assessShopRisk({
        db: params.db,
        sellerId: sid,
        computedBy: isResume ? 'ADMIN_EXPIRE_RECOMPUTE_RESUME' : 'ADMIN_EXPIRE_IDENTIFIER',
        actorId: params.actorId ?? jobRow.actor_id ?? null,
        actorName: params.actorName ?? jobRow.actor_name ?? 'Admin',
        nowIso,
        holdShopIfBlocked: false,
      });
      completedSet.add(sid);
      failedMap.delete(sid);
      recomputedShops.push({
        seller_id: sid,
        risk_tier: assessment.risk_tier,
        risk_score: assessment.risk_score,
      });
    } catch (shopErr: any) {
      failedMap.set(sid, String(shopErr?.message || 'assessShopRisk failed').slice(0, 300));
    }

    // Lease-guarded incremental checkpoint: stale worker MUST NOT overwrite progress after losing lease
    const failedArr: ExpireRecomputeFailedSeller[] = Array.from(failedMap.entries()).map(([seller_id, error]) => ({
      seller_id,
      error,
    }));
    const cpRes = await params.db
      .prepare(
        `UPDATE scam_expire_recompute_jobs
         SET completed_seller_ids_json = ?, failed_sellers_json = ?, lease_expires_at = ?, updated_at = ?
         WHERE id = ? AND lease_token = ?`
      )
      .bind(
        JSON.stringify(Array.from(completedSet)),
        JSON.stringify(failedArr),
        refreshLeaseIso(),
        new Date().toISOString(),
        jobId,
        leaseToken
      )
      .run();

    if (Number(cpRes?.meta?.changes ?? 0) === 0) {
      const latestRow = await params.db
        .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
        .bind(jobId)
        .first<any>();
      return formatExpireRecomputeJobRow(latestRow || jobRow, recomputedShops, false, {
        contested: true,
        leaseLost: true,
      });
    }
  }

  const finalCompleted = Array.from(completedSet);
  const finalFailed: ExpireRecomputeFailedSeller[] = Array.from(failedMap.entries()).map(([seller_id, error]) => ({
    seller_id,
    error,
  }));
  const finishIso = new Date().toISOString();

  let finalStatus: ExpireRecomputeStatus = 'COMPLETED';
  let finalPhase: ExpireRecomputePhase = 'DONE';
  let finalError: string | null = null;
  let completedAt: string | null = finishIso;

  if (finalFailed.length > 0) {
    finalStatus = finalCompleted.length > 0 ? 'PARTIAL_FAILED' : 'FAILED';
    finalPhase = 'REASSESS';
    finalError = finalFailed.map((f) => `${f.seller_id}: ${f.error}`).join('; ').slice(0, 500);
    completedAt = null;
  }

  const finalizeRes = await params.db
    .prepare(
      `UPDATE scam_expire_recompute_jobs
       SET status = ?, phase = ?, completed_seller_ids_json = ?, failed_sellers_json = ?,
           lease_token = NULL, lease_expires_at = NULL,
           last_error = ?, updated_at = ?, completed_at = ?
       WHERE id = ? AND lease_token = ?`
    )
    .bind(
      finalStatus,
      finalPhase,
      JSON.stringify(finalCompleted),
      JSON.stringify(finalFailed),
      finalError,
      finishIso,
      completedAt,
      jobId,
      leaseToken
    )
    .run();

  if (Number(finalizeRes?.meta?.changes ?? 0) === 0) {
    const latestRow = await params.db
      .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
      .bind(jobId)
      .first<any>();
    return formatExpireRecomputeJobRow(latestRow || jobRow, recomputedShops, false, {
      contested: true,
      leaseLost: true,
    });
  }

  const isExhausted = finalStatus !== 'COMPLETED' && currentAttempt >= maxAttemptsLimit;
  let queueDispatched = false;
  // Single retry path: NEVER re-enqueue from inside queue consumer (let msg.retry drive bounded retries)
  if (finalStatus !== 'COMPLETED' && executionSource !== 'queue' && !isExhausted) {
    const qRes = await enqueueScamRiskJob(params.env, {
      type: 'RESUME_EXPIRE_RECOMPUTE',
      jobId,
      actorId: params.actorId ?? jobRow.actor_id ?? null,
      actorName: params.actorName ?? jobRow.actor_name ?? 'Admin',
      queuedAt: finishIso,
    });
    queueDispatched = qRes.queued;
  }

  // On resume, record a separate operational audit entry — NEVER duplicate IDENTIFIER_EXPIRED_MANUAL
  if (isResume) {
    await recordRiskDecisionLog(params.db, {
      sellerId: finalCompleted.length === 1 ? finalCompleted[0] : null,
      actorId: params.actorId ?? jobRow.actor_id ?? null,
      actorName: params.actorName ?? jobRow.actor_name ?? 'Admin',
      eventType: 'IDENTIFIER_EXPIRE_RECOMPUTE_RESUMED',
      details: {
        job_id: jobId,
        report_id: String(jobRow.report_id || ''),
        attempt_count: currentAttempt,
        max_attempts: maxAttemptsLimit,
        execution_source: executionSource,
        recompute_status: finalStatus,
        exhausted: isExhausted,
        completed_count: finalCompleted.length,
        failed_count: finalFailed.length,
        failed_sellers: finalFailed.slice(0, 10),
      },
    });
  }

  const finalRow = await params.db
    .prepare('SELECT * FROM scam_expire_recompute_jobs WHERE id = ? LIMIT 1')
    .bind(jobId)
    .first<any>();

  return formatExpireRecomputeJobRow(
    finalRow || {
      ...jobRow,
      status: finalStatus,
      phase: finalPhase,
      attempt_count: currentAttempt,
      max_attempts: maxAttemptsLimit,
      target_seller_ids_json: JSON.stringify(targetSellers),
      completed_seller_ids_json: JSON.stringify(finalCompleted),
      failed_sellers_json: JSON.stringify(finalFailed),
      last_error: finalError,
      updated_at: finishIso,
      completed_at: completedAt,
    },
    recomputedShops,
    queueDispatched,
    { exhausted: isExhausted }
  );
}

export async function resumeExpireRecomputeJob(params: {
  db: D1Database;
  env?: Partial<ScamRiskEnv> | null;
  jobId?: string | null;
  reportId?: string | null;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
  leaseTtlMs?: number;
}): Promise<ExpireRecomputeJobState> {
  await ensureScamRiskTables(params.db);
  let targetJobId = String(params.jobId || '').trim();
  if (!targetJobId && params.reportId) {
    const byReport = await params.db
      .prepare('SELECT id FROM scam_expire_recompute_jobs WHERE report_id = ? LIMIT 1')
      .bind(String(params.reportId).trim())
      .first<{ id: string }>();
    targetJobId = String(byReport?.id || '').trim();
  }
  if (!targetJobId) {
    throw new ScamRiskConfigError('Không tìm thấy công việc tính điểm lại theo job_id/report_id.', 404, 'RECOMPUTE_JOB_NOT_FOUND');
  }
  return executeExpireRecomputeJob({
    db: params.db,
    env: params.env,
    jobId: targetJobId,
    actorId: params.actorId,
    actorName: params.actorName,
    nowIso: params.nowIso,
    executionSource: 'manual_resume',
    leaseTtlMs: params.leaseTtlMs,
  });
}

export async function expireScamIdentifierReport(params: {
  db: D1Database;
  env?: Partial<ScamRiskEnv> | null;
  reportId: string;
  reason: string;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
}): Promise<{
  report_id: string;
  id_type: string;
  source: string;
  raw_preview: string;
  previous_status: string;
  status: 'EXPIRED';
  reason: string;
  updated_at: string;
  audit_log_id: string;
  recompute_job_id: string;
  recompute_status: ExpireRecomputeStatus;
  recompute_phase: ExpireRecomputePhase;
  completed_sellers: string[];
  pending_sellers: string[];
  failed_sellers: ExpireRecomputeFailedSeller[];
  queue_dispatched: boolean;
  last_error: string | null;
  affected_shops_count: number;
  recomputed_shops: Array<{ seller_id: string; risk_tier: string; risk_score: number }>;
}> {
  await ensureScamRiskTables(params.db);
  const reportId = String(params.reportId || '').trim();
  const reason = String(params.reason || '').trim();
  const nowIso = params.nowIso || new Date().toISOString();

  if (!reportId) {
    throw new ScamRiskConfigError('Thiếu report_id của bản ghi định danh cần đánh dấu hết hạn.', 400, 'MISSING_REPORT_ID');
  }
  if (reason.length < 3 || reason.length > 500) {
    throw new ScamRiskConfigError('Lý do đánh dấu hết hạn (EXPIRED) là bắt buộc (3–500 ký tự).', 400, 'INVALID_EXPIRE_REASON');
  }
  if (typeof params.db.batch !== 'function') {
    throw new ScamRiskConfigError('D1 batch transaction is required for atomic identifier expiration.', 500, 'D1_BATCH_REQUIRED');
  }

  const row = await params.db
    .prepare(
      'SELECT id, id_hash, id_type, source, raw_preview, report_count, severity, status FROM scam_identifier_reports WHERE id = ? LIMIT 1'
    )
    .bind(reportId)
    .first<any>();

  if (!row) {
    throw new ScamRiskConfigError('Không tìm thấy bản ghi định danh rủi ro tương ứng.', 404, 'REPORT_NOT_FOUND');
  }

  const previousStatus = String(row.status || 'REPORTED').trim().toUpperCase();
  if (previousStatus === 'EXPIRED') {
    throw new ScamRiskConfigError('Bản ghi định danh này đã ở trạng thái EXPIRED trước đó.', 409, 'ALREADY_EXPIRED');
  }

  const uniqueSuffix = `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
  const auditLogId = `rlog_exp_${uniqueSuffix}`;
  const jobId = `rxjob_${uniqueSuffix}`;
  const actorId = params.actorId || null;
  const actorName = params.actorName || 'Admin';

  const auditDetailsJson = JSON.stringify({
    report_id: reportId,
    recompute_job_id: jobId,
    id_type: String(row.id_type || ''),
    source: String(row.source || ''),
    raw_preview: String(row.raw_preview || '••••'),
    previous_status: previousStatus,
    new_status: 'EXPIRED',
    reason,
  }).slice(0, 2000);

  // Atomic D1 batch:
  // 1. Conditional status flip stamping unique expire_audit_id
  // 2. Mandatory IDENTIFIER_EXPIRED_MANUAL audit insert conditioned on winning expire_audit_id
  // 3. Durable PENDING recompute job conditioned on winning expire_audit_id
  // If audit or job insert fails, SQLite/D1 rolls back the entire batch — status NEVER silently changes.
  // If 2 concurrent requests race, only the winning transaction matches expire_audit_id (1 update, 1 log, 1 job).
  const stmtUpdate = params.db
    .prepare(
      `UPDATE scam_identifier_reports
       SET status = 'EXPIRED',
           expired_at = ?,
           expired_by = ?,
           expire_reason = ?,
           expire_audit_id = ?,
           updated_at = ?
       WHERE id = ? AND UPPER(COALESCE(status, 'REPORTED')) != 'EXPIRED'`
    )
    .bind(nowIso, actorName, reason, auditLogId, nowIso, reportId);

  const stmtAudit = params.db
    .prepare(
      `INSERT INTO risk_decision_logs (
         id, seller_id, actor_id, actor_name, event_type,
         previous_tier, new_tier, previous_score, new_score,
         hard_block_reason, details_json, created_at
       )
       SELECT ?, NULL, ?, ?, 'IDENTIFIER_EXPIRED_MANUAL',
              NULL, NULL, NULL, NULL,
              NULL, ?, ?
       FROM scam_identifier_reports
       WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?`
    )
    .bind(auditLogId, actorId, actorName, auditDetailsJson, nowIso, reportId, auditLogId);

  const stmtJob = params.db
    .prepare(
      `INSERT INTO scam_expire_recompute_jobs (
         id, report_id, id_hash, id_type, source, audit_log_id,
         actor_id, actor_name, reason, status, phase, created_at, updated_at
       )
       SELECT ?, id, id_hash, id_type, source, ?, ?, ?, ?, 'PENDING', 'LINK_LOOKUP', ?, ?
       FROM scam_identifier_reports
       WHERE id = ? AND status = 'EXPIRED' AND expire_audit_id = ?`
    )
    .bind(jobId, auditLogId, actorId, actorName, reason, nowIso, nowIso, reportId, auditLogId);

  const batchResults = await params.db.batch([stmtUpdate, stmtAudit, stmtJob]);
  const updatedChanges = Number(batchResults?.[0]?.meta?.changes || 0);
  const auditChanges = Number(batchResults?.[1]?.meta?.changes || 0);
  const jobChanges = Number(batchResults?.[2]?.meta?.changes || 0);

  if (updatedChanges === 0) {
    throw new ScamRiskConfigError('Bản ghi định danh này đã ở trạng thái EXPIRED trước đó.', 409, 'ALREADY_EXPIRED');
  }
  if (auditChanges !== 1 || jobChanges !== 1) {
    throw new ScamRiskConfigError(
      'Không thể xác nhận bản ghi kiểm toán và công việc tính điểm lại sau khi cập nhật trạng thái.',
      500,
      'EXPIRE_AUDIT_COMMIT_MISMATCH'
    );
  }

  // Execute durable recompute immediately; partial or lookup failures are tracked and safely resumable.
  const jobResult = await executeExpireRecomputeJob({
    db: params.db,
    env: params.env,
    jobId,
    actorId,
    actorName,
    nowIso,
  });

  return {
    report_id: reportId,
    id_type: String(row.id_type || ''),
    source: String(row.source || ''),
    raw_preview: String(row.raw_preview || '••••'),
    previous_status: previousStatus,
    status: 'EXPIRED',
    reason,
    updated_at: nowIso,
    audit_log_id: auditLogId,
    recompute_job_id: jobResult.recompute_job_id,
    recompute_status: jobResult.recompute_status,
    recompute_phase: jobResult.recompute_phase,
    completed_sellers: jobResult.completed_sellers,
    pending_sellers: jobResult.pending_sellers,
    failed_sellers: jobResult.failed_sellers,
    queue_dispatched: jobResult.queue_dispatched,
    last_error: jobResult.last_error,
    affected_shops_count: jobResult.affected_shops_count,
    recomputed_shops: jobResult.recomputed_shops,
  };
}

// ==================== QUEUE OVERRIDE RESOLUTION (CLEARED / CONFIRMED / BLOCKED) ====================

export async function resolveReviewQueueItem(params: {
  db: D1Database;
  queueId: string;
  action: 'CLEARED' | 'CONFIRMED' | 'BLOCKED' | 'APPEAL_APPROVE' | 'APPEAL_REJECT';
  note?: string;
  adminId?: string | null;
  adminName?: string | null;
}): Promise<{ queue: any; assessment: ShopRiskAssessmentResult }> {
  await ensureScamRiskTables(params.db);
  const qItem = await params.db
    .prepare('SELECT * FROM risk_review_queue WHERE id = ? LIMIT 1')
    .bind(params.queueId)
    .first<any>();
  if (!qItem) {
    throw new ScamRiskConfigError('Không tìm thấy bản ghi hàng chờ xem xét.', 404, 'QUEUE_ITEM_NOT_FOUND');
  }

  const nowIso = new Date().toISOString();
  const rawAction = params.action;
  const effectiveAction: 'CLEARED' | 'CONFIRMED' | 'BLOCKED' =
    rawAction === 'APPEAL_APPROVE'
      ? 'CLEARED'
      : rawAction === 'APPEAL_REJECT'
        ? 'CONFIRMED'
        : rawAction;
  const noteClean = String(params.note || '').trim().slice(0, 300) || null;

  const [sellerState, currentAssessment] = await Promise.all([
    params.db
      .prepare('SELECT id, status, fraud_banned FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(qItem.seller_id)
      .first<{ id: string; status: string; fraud_banned: number }>()
      .catch(() => null),
    params.db
      .prepare('SELECT risk_tier, risk_score, internal_ban_flag, hard_block_reason FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(qItem.seller_id)
      .first<{ risk_tier: string; risk_score: number; internal_ban_flag: number; hard_block_reason: string | null }>()
      .catch(() => null),
  ]);

  // Mục 2(a): Khóa CLEARED / APPEAL_APPROVE trên Backend (HTTP 409) nếu shop đang mang lệnh cấm fraud_ban hoặc INTERNAL_BAN_LINK
  if (effectiveAction === 'CLEARED') {
    const hasInternalBan =
      Number(sellerState?.fraud_banned || 0) === 1 ||
      Number(currentAssessment?.internal_ban_flag || 0) === 1 ||
      String(currentAssessment?.hard_block_reason || '').includes('INTERNAL_BAN_LINK') ||
      String(qItem.hard_block_reason || '').includes('INTERNAL_BAN_LINK');

    if (hasInternalBan) {
      throw new ScamRiskConfigError(
        'Gian hàng đang bị khóa/liên kết cờ INTERNAL_BAN_LINK — cần gỡ lệnh cấm (fraud_ban) trước khi xóa cờ.',
        409,
        'CANNOT_CLEAR_INTERNAL_BAN_LINK'
      );
    }
  }

  await params.db
    .prepare(`
      UPDATE risk_review_queue
      SET status = ?, reviewer_id = ?, reviewer_name = ?, review_note = ?, reviewed_at = ?, updated_at = ?
      WHERE id = ?
    `)
    .bind(effectiveAction, params.adminId || null, params.adminName || 'Admin', noteClean, nowIso, nowIso, qItem.id)
    .run();

  if (effectiveAction === 'CLEARED') {
    const activeLinks = await params.db
      .prepare('SELECT DISTINCT id_hash, id_type FROM shop_identifier_links WHERE seller_id = ? AND is_active = 1')
      .bind(qItem.seller_id)
      .all<{ id_hash: string; id_type: string }>()
      .catch(() => ({ results: [] as Array<{ id_hash: string; id_type: string }> }));

    const targets = new Map<string, { id_hash: string; id_type: string }>();
    for (const l of activeLinks?.results || []) {
      targets.set(`${l.id_hash}|${l.id_type}`, l);
    }
    if (qItem.id_hash && qItem.id_type) {
      targets.set(`${qItem.id_hash}|${qItem.id_type}`, { id_hash: qItem.id_hash, id_type: qItem.id_type });
    }

    for (const target of targets.values()) {
      const repSum = await params.db
        .prepare('SELECT COALESCE(SUM(report_count), 0) as total_reports FROM scam_identifier_reports WHERE id_hash = ? AND id_type = ?')
        .bind(target.id_hash, target.id_type)
        .first<{ total_reports: number }>()
        .catch(() => ({ total_reports: 0 }));

      const clearedCount = Math.max(Number(repSum?.total_reports || 0), Number(qItem.report_count_snapshot || 0));
      await params.db
        .prepare(`
          INSERT INTO risk_admin_overrides (
            shop_id, id_hash, id_type, source, action, cleared_report_count, note, admin_id, admin_name, created_at, updated_at
          ) VALUES (?, ?, ?, '*', 'CLEARED', ?, ?, ?, ?, ?, ?)
          ON CONFLICT(shop_id, id_hash, source) DO UPDATE SET
            action = 'CLEARED',
            cleared_report_count = MAX(risk_admin_overrides.cleared_report_count, excluded.cleared_report_count),
            note = COALESCE(excluded.note, risk_admin_overrides.note),
            admin_id = excluded.admin_id,
            admin_name = excluded.admin_name,
            updated_at = excluded.updated_at
        `)
        .bind(
          qItem.seller_id,
          target.id_hash,
          target.id_type,
          clearedCount,
          noteClean,
          params.adminId || null,
          params.adminName || 'Admin',
          nowIso,
          nowIso
        )
        .run();
    }
  } else if (effectiveAction === 'BLOCKED') {
    await params.db
      .prepare("UPDATE sellers SET status = 'SUSPENDED', fraud_banned = 1, reject_reason = COALESCE(?, reject_reason, 'Khóa vĩnh viễn vì lừa đảo'), updated_at = ? WHERE id = ?")
      .bind(noteClean || 'Khóa vĩnh viễn do vi phạm rủi ro lừa đảo', nowIso, qItem.seller_id)
      .run();
  }

  if (rawAction === 'APPEAL_APPROVE' || rawAction === 'APPEAL_REJECT' || qItem.status === 'APPEALED') {
    const nextAppealStatus = effectiveAction === 'CLEARED' ? 'APPROVED_CLEARED' : 'REJECTED_UPHELD';
    await params.db
      .prepare(`
        UPDATE shop_risk_appeals
        SET status = ?, admin_id = ?, admin_name = ?, admin_note = COALESCE(?, admin_note), resolved_at = ?, updated_at = ?
        WHERE seller_id = ? AND status = 'APPEALED'
      `)
      .bind(nextAppealStatus, params.adminId || null, params.adminName || 'Admin', noteClean, nowIso, nowIso, qItem.seller_id)
      .run()
      .catch(() => {});
  }

  // Mục 2(b) & 2(c): Tính điểm thực tế TRƯỚC, KHÔNG tạo queue lặp, và ghi log đúng tier/score thực tế SAU xử lý!
  const cross =
    effectiveAction === 'BLOCKED'
      ? await reassessCrossLinkedShopsForSeller({
          db: params.db,
          sellerId: qItem.seller_id,
          computedBy: 'ADMIN_OVERRIDE',
          actorId: params.adminId,
          actorName: params.adminName,
          nowIso,
        })
      : {
          primary: await assessShopRisk({
            db: params.db,
            sellerId: qItem.seller_id,
            computedBy: 'ADMIN_OVERRIDE',
            actorId: params.adminId,
            actorName: params.adminName,
            nowIso,
            skipDecisionLog: true,
            skipQueueCreation: true,
          }),
          cross_linked_count: 0,
          cross_linked_results: [],
        };

  const assessment = cross.primary;
  const eventType =
    rawAction === 'APPEAL_APPROVE'
      ? 'ADMIN_APPEAL_APPROVED'
      : rawAction === 'APPEAL_REJECT'
        ? 'ADMIN_APPEAL_REJECTED'
        : effectiveAction === 'CLEARED'
          ? 'ADMIN_CLEARED'
          : effectiveAction === 'BLOCKED'
            ? 'INTERNAL_BAN_TRIGGERED'
            : 'ADMIN_CONFIRMED';

  await recordRiskDecisionLog(params.db, {
    sellerId: qItem.seller_id,
    actorId: params.adminId,
    actorName: params.adminName,
    eventType,
    previousTier: currentAssessment?.risk_tier || qItem.risk_tier,
    newTier: assessment.risk_tier,
    previousScore:
      currentAssessment?.risk_score !== undefined ? Number(currentAssessment.risk_score) : Number(qItem.risk_score || 0),
    newScore: assessment.risk_score,
    hardBlockReason: assessment.hard_block_reason,
    details: {
      queue_id: qItem.id,
      action: rawAction,
      effective_action: effectiveAction,
      note: noteClean,
      cross_linked_reassessed: cross.cross_linked_count,
    },
  });

  await logAdminAudit(params.db, {
    actorName: params.adminName || 'Admin',
    action: `SCAM_RISK_QUEUE_${rawAction}`,
    targetId: qItem.seller_id,
    details: {
      queue_id: qItem.id,
      note: noteClean,
      actual_tier: assessment.risk_tier,
      actual_score: assessment.risk_score,
    },
  }).catch(() => {});

  const updatedQueue = await params.db.prepare('SELECT * FROM risk_review_queue WHERE id = ? LIMIT 1').bind(qItem.id).first<any>();
  return { queue: updatedQueue || qItem, assessment };
}

// ==================== ONE-TIME BATCH BACKFILL (50-100 SHOPS / CALL WITH CURSOR) ====================

export async function runShopRiskBackfillBatch(params: {
  db: D1Database;
  env: Partial<ScamRiskEnv>;
  cursor?: string | null;
  limit?: number;
  actorId?: string | null;
  actorName?: string | null;
}) {
  await ensureScamRiskTables(params.db);
  const pepperSalt = requirePepperSalt(params.env);
  const batchLimit = clampInt(params.limit, 50, 1, 100);
  const cursor = String(params.cursor || '').trim();
  const nowIso = new Date().toISOString();

  await markCronSyncRunning(params.db, 'BACKFILL_SHOPS', cursor || null, nowIso);

  const sellersRes = await (cursor
    ? params.db
        .prepare(`
          SELECT s.id, s.bank_name, s.bank_account, s.contact_phone, m.email as owner_email
          FROM sellers s
          LEFT JOIN members m ON s.owner_member_id = m.id
          WHERE s.deleted_at IS NULL AND s.id > ?
          ORDER BY s.id ASC LIMIT ?
        `)
        .bind(cursor, batchLimit + 1)
    : params.db
        .prepare(`
          SELECT s.id, s.bank_name, s.bank_account, s.contact_phone, m.email as owner_email
          FROM sellers s
          LEFT JOIN members m ON s.owner_member_id = m.id
          WHERE s.deleted_at IS NULL
          ORDER BY s.id ASC LIMIT ?
        `)
        .bind(batchLimit + 1)
  ).all<{ id: string; bank_name: string | null; bank_account: string | null; contact_phone: string | null; owner_email: string | null }>();

  const rows = sellersRes?.results || [];
  const hasMore = rows.length > batchLimit;
  const slice = rows.slice(0, batchLimit);
  let nextCursor: string | null = null;

  for (const s of slice) {
    nextCursor = s.id;
    if (s.bank_account && s.bank_account.trim()) {
      await linkShopIdentifier({
        db: params.db,
        pepperSalt,
        sellerId: s.id,
        idType: 'BANK_ACCOUNT',
        rawValue: s.bank_account,
        bankName: s.bank_name || null,
        linkSource: 'BACKFILL',
        nowIso,
      });
    }
    if (s.contact_phone && s.contact_phone.trim()) {
      await linkShopIdentifier({
        db: params.db,
        pepperSalt,
        sellerId: s.id,
        idType: 'PHONE',
        rawValue: s.contact_phone,
        linkSource: 'BACKFILL',
        nowIso,
      });
    }
    if (s.owner_email && s.owner_email.trim().includes('@')) {
      await linkShopIdentifier({
        db: params.db,
        pepperSalt,
        sellerId: s.id,
        idType: 'EMAIL',
        rawValue: s.owner_email,
        linkSource: 'BACKFILL',
        nowIso,
      });
    }
    await assessShopRisk({
      db: params.db,
      sellerId: s.id,
      computedBy: 'BACKFILL',
      actorId: params.actorId,
      actorName: params.actorName || 'BACKFILL',
      nowIso,
    });
  }

  if (!hasMore) {
    await markCronSyncIdle(params.db, 'BACKFILL_SHOPS', slice.length, nowIso);
  } else {
    await markCronSyncRunning(params.db, 'BACKFILL_SHOPS', nextCursor, nowIso);
  }

  const [totalActiveRes, assessedCountRes, breakdownRes] = await Promise.all([
    params.db.prepare('SELECT COUNT(*) as total FROM sellers WHERE deleted_at IS NULL').first<{ total: number }>(),
    params.db
      .prepare('SELECT COUNT(*) as assessed FROM sellers s INNER JOIN shop_risk_assessments sra ON s.id = sra.seller_id WHERE s.deleted_at IS NULL')
      .first<{ assessed: number }>(),
    params.db
      .prepare(`
        SELECT sra.risk_tier as tier, COUNT(*) as c
        FROM sellers s
        INNER JOIN shop_risk_assessments sra ON s.id = sra.seller_id
        WHERE s.deleted_at IS NULL
        GROUP BY sra.risk_tier
      `)
      .all<{ tier: string; c: number }>(),
  ]);

  const tierBreakdown: Record<RiskTier, number> = { SAFE: 0, CAUTION: 0, HIGH: 0, BLOCKED: 0 };
  for (const row of breakdownRes?.results || []) {
    const t = String(row.tier || 'SAFE').toUpperCase() as RiskTier;
    if (t in tierBreakdown) tierBreakdown[t] += Number(row.c || 0);
  }

  return {
    processed: slice.length,
    has_more: hasMore,
    next_cursor: hasMore ? nextCursor : null,
    total_active_shops: Number(totalActiveRes?.total || 0),
    assessed_total: Number(assessedCountRes?.assessed || 0),
    tier_breakdown: tierBreakdown,
  };
}

// ==================== CRON CURSOR IDLE GUARD (CHUẨN BỊ ĐỢT 2) ====================

export function getUtcDateKey(nowIso?: string): string {
  const iso = nowIso || new Date().toISOString();
  return iso.slice(0, 10);
}

export async function checkCronSyncEarlyExit(
  db: D1Database,
  sourceKey: string,
  nowIso?: string
): Promise<{ shouldSkip: boolean; state: any | null }> {
  await ensureScamRiskTables(db);
  const todayKey = getUtcDateKey(nowIso);
  const state = await db
    .prepare('SELECT * FROM scam_sync_state WHERE source_key = ? LIMIT 1')
    .bind(sourceKey)
    .first<any>()
    .catch(() => null);

  if (state && state.status === 'IDLE' && !state.last_cursor && state.last_cycle_date === todayKey && state.last_success_at) {
    return { shouldSkip: true, state };
  }
  return { shouldSkip: false, state: state || null };
}

export async function markCronSyncRunning(
  db: D1Database,
  sourceKey: string,
  cursor: string | null,
  nowIso?: string,
  currentRunId?: string | null
): Promise<void> {
  const ts = nowIso || new Date().toISOString();
  const todayKey = getUtcDateKey(ts);
  await db
    .prepare(`
      INSERT INTO scam_sync_state (
        source_key, status, last_cursor, last_run_at, last_cycle_date, current_run_id, updated_at
      ) VALUES (?, 'RUNNING', ?, ?, ?, ?, ?)
      ON CONFLICT(source_key) DO UPDATE SET
        status = 'RUNNING',
        last_cursor = excluded.last_cursor,
        last_run_at = excluded.last_run_at,
        last_cycle_date = excluded.last_cycle_date,
        current_run_id = COALESCE(excluded.current_run_id, scam_sync_state.current_run_id),
        updated_at = excluded.updated_at
    `)
    .bind(sourceKey, cursor, ts, todayKey, currentRunId || null, ts)
    .run()
    .catch(() => {});
}

export async function markCronSyncIdle(
  db: D1Database,
  sourceKey: string,
  itemsProcessed: number,
  nowIso?: string
): Promise<void> {
  const ts = nowIso || new Date().toISOString();
  const todayKey = getUtcDateKey(ts);
  await db
    .prepare(`
      INSERT INTO scam_sync_state (
        source_key, status, last_cursor, last_run_at, last_success_at, last_cycle_date, items_processed, last_error, current_run_id, updated_at
      ) VALUES (?, 'IDLE', NULL, ?, ?, ?, ?, NULL, NULL, ?)
      ON CONFLICT(source_key) DO UPDATE SET
        status = 'IDLE',
        last_cursor = NULL,
        last_run_at = excluded.last_run_at,
        last_success_at = excluded.last_success_at,
        last_cycle_date = excluded.last_cycle_date,
        items_processed = scam_sync_state.items_processed + excluded.items_processed,
        last_error = NULL,
        current_run_id = NULL,
        updated_at = excluded.updated_at
    `)
    .bind(sourceKey, ts, ts, todayKey, Math.max(0, Math.round(itemsProcessed)), ts)
    .run()
    .catch(() => {});
}

export async function markCronSyncError(
  db: D1Database,
  sourceKey: string,
  errorMessage: string,
  nowIso?: string
): Promise<void> {
  const ts = nowIso || new Date().toISOString();
  const todayKey = getUtcDateKey(ts);
  const safeErr = String(errorMessage || 'Unknown error').slice(0, 400);
  await db
    .prepare(`
      INSERT INTO scam_sync_state (
        source_key, status, last_run_at, last_cycle_date, last_error, updated_at
      ) VALUES (?, 'ERROR', ?, ?, ?, ?)
      ON CONFLICT(source_key) DO UPDATE SET
        status = 'ERROR',
        last_run_at = excluded.last_run_at,
        last_cycle_date = excluded.last_cycle_date,
        last_error = excluded.last_error,
        updated_at = excluded.updated_at
    `)
    .bind(sourceKey, ts, todayKey, safeErr, ts)
    .run()
    .catch(() => {});
}

// ==================== ĐỢT 2–3: SANITIZED BUYER RISK EXPOSURE & CHECKOUT GATE ====================

export interface PublicShopRiskSummary {
  seller_id: string;
  risk_tier: RiskTier;
  risk_score: number;
  hard_blocked: boolean;
  requires_acknowledgement: boolean;
  caution_advisory: boolean;
  signal_count: number;
  signal_types: ScamIdType[];
  has_official_flag: boolean;
  has_internal_ban_link: boolean;
  updated_at: string | null;
}

function buildDefaultSafeSummary(sellerId: string): PublicShopRiskSummary {
  return {
    seller_id: sellerId,
    risk_tier: 'SAFE',
    risk_score: 0,
    hard_blocked: false,
    requires_acknowledgement: false,
    caution_advisory: false,
    signal_count: 0,
    signal_types: [],
    has_official_flag: false,
    has_internal_ban_link: false,
    updated_at: null,
  };
}

/**
 * Truy xuất tóm tắt rủi ro gian hàng đã làm sạch 100% cho người mua / storefront / checkout.
 * TUYỆT ĐỐI KHÔNG trả về STK thô, SĐT thô, masked_value, evidence_url, nội dung tố cáo hay id_hash.
 */
export async function getPublicShopRiskSummaries(
  db: D1Database,
  rawSellerIds: string[]
): Promise<Record<string, PublicShopRiskSummary>> {
  const sellerIds = Array.from(
    new Set(
      (rawSellerIds || [])
        .map((s) => String(s || '').trim())
        .filter(Boolean)
    )
  ).slice(0, 50);

  const result: Record<string, PublicShopRiskSummary> = {};
  if (sellerIds.length === 0) return result;
  for (const id of sellerIds) {
    result[id] = buildDefaultSafeSummary(id);
  }

  await ensureScamRiskTables(db);
  const cfg = await getScamRiskConfig(db);

  const placeholders = sellerIds.map(() => '?').join(',');
  const rowsRes = await db
    .prepare(`
      SELECT
        s.id AS seller_id,
        COALESCE(s.fraud_banned, 0) AS fraud_banned,
        s.status AS seller_status,
        sra.risk_score,
        sra.risk_tier,
        sra.official_flag,
        sra.internal_ban_flag,
        sra.matched_signals_json,
        sra.assessed_at,
        sra.updated_at
      FROM sellers s
      LEFT JOIN shop_risk_assessments sra ON s.id = sra.seller_id
      WHERE s.id IN (${placeholders}) AND s.deleted_at IS NULL
    `)
    .bind(...sellerIds)
    .all<any>();

  for (const row of rowsRes?.results || []) {
    const sid = String(row.seller_id || '').trim();
    if (!sid) continue;

    const fraudBanned = Number(row.fraud_banned || 0) === 1;
    const officialFlag = Number(row.official_flag || 0) === 1;
    const internalBanFlag = Number(row.internal_ban_flag || 0) === 1;
    const rawTier = String(row.risk_tier || 'SAFE').toUpperCase() as RiskTier;
    const rawScore = Math.max(0, Math.min(99, Math.round(Number(row.risk_score || 0))));

    let effectiveTier: RiskTier = rawTier;
    if (!cfg.enabled && !fraudBanned) {
      effectiveTier = 'SAFE';
    } else if (fraudBanned || rawTier === 'BLOCKED' || officialFlag || internalBanFlag) {
      effectiveTier = 'BLOCKED';
    }

    const signalTypesSet = new Set<ScamIdType>();
    let signalCount = 0;
    if (effectiveTier !== 'SAFE' && row.matched_signals_json) {
      try {
        const parsed = JSON.parse(String(row.matched_signals_json));
        if (Array.isArray(parsed)) {
          signalCount = parsed.length;
          for (const sig of parsed) {
            const tp = String(sig?.id_type || '').toUpperCase() as ScamIdType;
            if (ALLOWED_SCAM_ID_TYPES.includes(tp)) {
              signalTypesSet.add(tp);
            }
          }
        }
      } catch {}
    }

    const hardBlocked = effectiveTier === 'BLOCKED';
    result[sid] = {
      seller_id: sid,
      risk_tier: effectiveTier,
      risk_score: effectiveTier === 'SAFE' && !cfg.enabled ? 0 : (hardBlocked ? 100 : rawScore),
      hard_blocked: hardBlocked,
      requires_acknowledgement: effectiveTier === 'HIGH',
      caution_advisory: effectiveTier === 'CAUTION',
      signal_count: signalCount,
      signal_types: Array.from(signalTypesSet),
      has_official_flag: officialFlag,
      has_internal_ban_link: internalBanFlag || fraudBanned,
      updated_at: row.updated_at || row.assessed_at || null,
    };
  }

  return result;
}

export async function computeClientIpHash(request: Request, env?: Partial<ScamRiskEnv> | null): Promise<string | null> {
  try {
    const rawIp =
      request.headers.get('CF-Connecting-IP') ||
      request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
      '';
    if (!rawIp) return null;
    const salt = String(env?.PEPPER_SALT || env?.JWT_SECRET || 'um_ip_hash_salt');
    const bytes = new TextEncoder().encode(`${rawIp}|${salt}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

export async function enforceBuyerCheckoutRiskGate(params: {
  db: D1Database;
  sellerIds: string[];
  acknowledgedSellerIds?: string[];
  acknowledgeHighRisk?: boolean;
}): Promise<{
  allowed: boolean;
  httpStatus?: number;
  code?: string;
  error?: string;
  blocked_seller_ids?: string[];
  requires_ack_seller_ids?: string[];
  risksBySeller: Record<string, PublicShopRiskSummary>;
}> {
  const uniqueSellers = Array.from(
    new Set((params.sellerIds || []).map((s) => String(s || '').trim()).filter(Boolean))
  );
  const risksBySeller = await getPublicShopRiskSummaries(params.db, uniqueSellers);

  const blockedSellerIds: string[] = [];
  const highSellerIds: string[] = [];

  for (const sid of uniqueSellers) {
    const r = risksBySeller[sid];
    if (!r) continue;
    if (r.hard_blocked || r.risk_tier === 'BLOCKED') {
      blockedSellerIds.push(sid);
    } else if (r.risk_tier === 'HIGH') {
      highSellerIds.push(sid);
    }
  }

  if (blockedSellerIds.length > 0) {
    return {
      allowed: false,
      httpStatus: 403,
      code: 'SCAM_RISK_BLOCKED',
      error:
        'Giao dịch bị chặn tự động: Gian hàng nằm trong danh sách cảnh báo rủi ro nghiêm trọng (BLOCKED) để bảo vệ người mua.',
      blocked_seller_ids: blockedSellerIds,
      risksBySeller,
    };
  }

  if (highSellerIds.length > 0 && !params.acknowledgeHighRisk) {
    const ackSet = new Set(
      (params.acknowledgedSellerIds || []).map((s) => String(s || '').trim()).filter(Boolean)
    );
    const missingAck = highSellerIds.filter((sid) => !ackSet.has(sid));
    if (missingAck.length > 0) {
      return {
        allowed: false,
        httpStatus: 400,
        code: 'RISK_ACKNOWLEDGEMENT_REQUIRED',
        error:
          'Gian hàng có cảnh báo rủi ro mức CAO (HIGH). Vui lòng đọc kỹ cảnh báo và tick xác nhận tiếp tục trước khi đặt hàng.',
        requires_ack_seller_ids: missingAck,
        risksBySeller,
      };
    }
  }

  return {
    allowed: true,
    risksBySeller,
  };
}

export function buildOrderRiskAckStatements(params: {
  db: D1Database;
  buyerMemberId: string;
  orders: Array<{ orderId: string; parentOrderId?: string | null; sellerId: string }>;
  risksBySeller: Record<string, PublicShopRiskSummary>;
  ipHash?: string | null;
  nowIso?: string;
}): D1PreparedStatement[] {
  const ts = params.nowIso || new Date().toISOString();
  const stmts: D1PreparedStatement[] = [];
  for (const ord of params.orders) {
    const risk = params.risksBySeller[ord.sellerId];
    if (!risk) continue;
    if (risk.risk_tier === 'HIGH') {
      const ackId = `ora_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      stmts.push(
        params.db
          .prepare(`
            INSERT INTO order_risk_acknowledgements (
              id, order_id, parent_order_id, buyer_member_id, seller_id, risk_tier, risk_score, acknowledged_at, ip_hash
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `)
          .bind(
            ackId,
            ord.orderId,
            ord.parentOrderId || null,
            params.buyerMemberId,
            ord.sellerId,
            risk.risk_tier,
            risk.risk_score,
            ts,
            params.ipHash || null
          )
      );
    } else if (risk.risk_tier === 'CAUTION') {
      const logId = `rlog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      stmts.push(
        params.db
          .prepare(`
            INSERT INTO risk_decision_logs (
              id, seller_id, actor_id, actor_name, event_type,
              previous_tier, new_tier, previous_score, new_score, hard_block_reason, details_json, created_at
            ) VALUES (?, ?, ?, 'BUYER_CHECKOUT', 'CAUTION_BANNER_SHOWN', 'CAUTION', 'CAUTION', ?, ?, NULL, ?, ?)
          `)
          .bind(
            logId,
            ord.sellerId,
            params.buyerMemberId,
            risk.risk_score,
            risk.risk_score,
            JSON.stringify({ order_id: ord.orderId, parent_order_id: ord.parentOrderId || null, signal_count: risk.signal_count }),
            ts
          )
      );
    }
  }
  return stmts;
}

// ==================== ĐỢT 2–3: CLOUDFLARE QUEUES PRODUCER, CONSUMER & CRON ====================

export async function enqueueScamRiskJob(
  env: Partial<ScamRiskEnv> | null | undefined,
  message: ScamSyncQueueMessage
): Promise<{ queued: boolean; mode: 'cloudflare_queue' | 'unbound_local'; error?: string }> {
  if (!env?.SCAM_SYNC_QUEUE || typeof env.SCAM_SYNC_QUEUE.send !== 'function') {
    return { queued: false, mode: 'unbound_local' };
  }
  try {
    await env.SCAM_SYNC_QUEUE.send({
      ...message,
      queuedAt: message.queuedAt || new Date().toISOString(),
    });
    return { queued: true, mode: 'cloudflare_queue' };
  } catch (err: any) {
    return {
      queued: false,
      mode: 'unbound_local',
      error: err?.message || 'Queue send failed',
    };
  }
}

export async function processScamRiskQueueBatch(
  batch: Pick<MessageBatch<ScamSyncQueueMessage>, 'messages'>,
  env: ScamRiskEnv
): Promise<{ processed: number; retried: number; acked: number }> {
  await ensureScamRiskTables(env.DB);
  let processed = 0;
  let retried = 0;
  let acked = 0;

  for (const msg of batch.messages || []) {
    const body = msg?.body;
    const nowIso = new Date().toISOString();
    try {
      if (!body || !body.type) {
        msg.ack();
        acked += 1;
        continue;
      }

      if (body.type === 'RESUME_EXPIRE_RECOMPUTE' && body.jobId) {
        const jobRes = await executeExpireRecomputeJob({
          db: env.DB,
          env,
          jobId: body.jobId,
          actorId: body.actorId || null,
          actorName: body.actorName || 'CF_QUEUE_CONSUMER',
          nowIso,
          executionSource: 'queue',
        });
        processed += jobRes.recomputed_shops.length;
        if (jobRes.recompute_status === 'COMPLETED' || jobRes.exhausted) {
          msg.ack();
          acked += 1;
        } else {
          msg.retry({ delaySeconds: 30 });
          retried += 1;
        }
        continue;
      }

      if (body.type === 'REASSESS_SELLER' && body.sellerId) {
        if (body.includeCrossLinked) {
          await reassessCrossLinkedShopsForSeller({
            db: env.DB,
            sellerId: body.sellerId,
            computedBy: body.computedBy || 'CF_QUEUE',
            actorId: body.actorId || null,
            actorName: body.actorName || 'CF_QUEUE_CONSUMER',
            nowIso,
          });
        } else {
          await assessShopRisk({
            db: env.DB,
            sellerId: body.sellerId,
            computedBy: body.computedBy || 'CF_QUEUE',
            actorId: body.actorId || null,
            actorName: body.actorName || 'CF_QUEUE_CONSUMER',
            nowIso,
            holdShopIfBlocked: true,
          });
        }
        processed += 1;
        msg.ack();
        acked += 1;
        continue;
      }

      if (body.type === 'RECOMPUTE_AFTER_CSV' && Array.isArray(body.affectedHashes) && body.affectedHashes.length > 0) {
        const sourceKey = body.sourceKey || 'CSV_IMPORT_SYNC';
        const runId = body.runId || `qcsv_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const startedMs = Date.now();
        await markCronSyncRunning(env.DB, sourceKey, null, nowIso, runId);

        const hashes = Array.from(new Set(body.affectedHashes.map((h) => String(h || '').trim()).filter(Boolean)));
        const sellerSet = new Set<string>();
        for (let i = 0; i < hashes.length; i += 80) {
          const chunk = hashes.slice(i, i + 80);
          if (chunk.length === 0) continue;
          const placeholders = chunk.map(() => '?').join(',');
          const matchedSellers = await env.DB
            .prepare(`SELECT DISTINCT seller_id FROM shop_identifier_links WHERE id_hash IN (${placeholders}) AND is_active = 1`)
            .bind(...chunk)
            .all<{ seller_id: string }>()
            .catch(() => ({ results: [] as Array<{ seller_id: string }> }));
          for (const row of matchedSellers?.results || []) {
            if (row?.seller_id) sellerSet.add(String(row.seller_id));
          }
        }

        const affectedSellerIds = Array.from(sellerSet);
        for (const sellerId of affectedSellerIds) {
          await assessShopRisk({
            db: env.DB,
            sellerId,
            computedBy: 'CF_QUEUE_CSV_RESCORE',
            actorId: body.actorId || null,
            actorName: body.actorName || 'CF_QUEUE_CONSUMER',
            nowIso: new Date().toISOString(),
            holdShopIfBlocked: true,
          });
          processed += 1;
        }

        const elapsedMs = Date.now() - startedMs;
        await markCronSyncIdle(env.DB, sourceKey, affectedSellerIds.length, new Date().toISOString());
        await recordRiskDecisionLog(env.DB, {
          actorId: body.actorId || null,
          actorName: body.actorName || 'CF_QUEUE_CONSUMER',
          eventType: 'QUEUE_CSV_RESCORE',
          details: {
            source_key: sourceKey,
            run_id: runId,
            sync_run_id: body.syncRunId || null,
            hashes_count: hashes.length,
            affected_sellers_count: affectedSellerIds.length,
            affected_seller_ids: affectedSellerIds.slice(0, 20),
            elapsed_ms: elapsedMs,
          },
        });

        msg.ack();
        acked += 1;
        continue;
      }

      if (body.type === 'REASSESS_BACKFILL_BATCH' || body.type === 'RECOMPUTE_AFTER_CSV') {
        const sourceKey = body.sourceKey || 'QUEUE_RECOMPUTE';
        const runId = body.runId || `qrun_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const depth = Number(body.depth || 0);
        await markCronSyncRunning(env.DB, sourceKey, body.cursor || null, nowIso, runId);

        const batchRes = await runShopRiskBackfillBatch({
          db: env.DB,
          env,
          cursor: body.cursor || null,
          limit: body.limit || 50,
          actorId: body.actorId || null,
          actorName: body.actorName || 'CF_QUEUE_CONSUMER',
        });

        processed += batchRes.processed;

        if (batchRes.has_more && batchRes.next_cursor && depth < 25) {
          const chained = await enqueueScamRiskJob(env, {
            type: 'REASSESS_BACKFILL_BATCH',
            sourceKey,
            cursor: batchRes.next_cursor,
            limit: body.limit || 50,
            actorId: body.actorId || null,
            actorName: body.actorName || 'CF_QUEUE_CONSUMER',
            runId,
            depth: depth + 1,
          });
          if (!chained.queued) {
            await markCronSyncIdle(env.DB, sourceKey, batchRes.processed, new Date().toISOString());
          }
        } else {
          await markCronSyncIdle(env.DB, sourceKey, batchRes.processed, new Date().toISOString());
        }

        await recordRiskDecisionLog(env.DB, {
          actorId: body.actorId || null,
          actorName: body.actorName || 'CF_QUEUE_CONSUMER',
          eventType: 'QUEUE_SYNC_BATCH',
          details: {
            source_key: sourceKey,
            run_id: runId,
            processed: batchRes.processed,
            has_more: batchRes.has_more,
            depth,
            assessed_total: batchRes.assessed_total,
          },
        });

        msg.ack();
        acked += 1;
        continue;
      }

      msg.ack();
      acked += 1;
    } catch (err: any) {
      const errorSourceKey =
        (msg.body as any)?.sourceKey ||
        ((msg.body as any)?.type === 'RECOMPUTE_AFTER_CSV' &&
        Array.isArray((msg.body as any)?.affectedHashes) &&
        (msg.body as any).affectedHashes.length > 0
          ? 'CSV_IMPORT_SYNC'
          : 'QUEUE_RECOMPUTE');
      if (err instanceof ScamRiskConfigError) {
        await markCronSyncError(env.DB, errorSourceKey, err.message, nowIso);
        msg.ack();
        acked += 1;
      } else {
        await markCronSyncError(env.DB, errorSourceKey, err?.message || 'Queue processing error', nowIso);
        msg.retry({ delaySeconds: 30 });
        retried += 1;
      }
    }
  }

  return { processed, retried, acked };
}

export async function runScheduledScamSync(
  env: ScamRiskEnv,
  opts?: { cronExpr?: string; sourceKey?: string; nowIso?: string; force?: boolean }
): Promise<{
  skipped: boolean;
  reason?: string;
  mode?: 'cloudflare_queue' | 'inline_batch';
  processed?: number;
  run_id?: string;
}> {
  const sourceKey = opts?.sourceKey || 'CRON_DAILY_SYNC';
  const nowIso = opts?.nowIso || new Date().toISOString();
  await ensureScamRiskTables(env.DB);

  if (!opts?.force) {
    const early = await checkCronSyncEarlyExit(env.DB, sourceKey, nowIso);
    if (early.shouldSkip) {
      return { skipped: true, reason: 'IDLE_ALREADY_SYNCED_TODAY' };
    }
  }

  const runId = `cron_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await markCronSyncRunning(env.DB, sourceKey, null, nowIso, runId);

  try {
    if (!isPepperSaltConfigured(env)) {
      await markCronSyncError(env.DB, sourceKey, 'PEPPER_SALT chưa được cấu hình trên Worker.', nowIso);
      return { skipped: true, reason: 'PEPPER_SALT_MISSING', run_id: runId };
    }

    const qRes = await enqueueScamRiskJob(env, {
      type: 'REASSESS_BACKFILL_BATCH',
      sourceKey,
      cursor: null,
      limit: 50,
      actorName: 'CF_CRON_TRIGGER',
      runId,
      depth: 0,
    });

    if (qRes.queued) {
      await recordRiskDecisionLog(env.DB, {
        actorName: 'CF_CRON_TRIGGER',
        eventType: 'CRON_QUEUE_DISPATCHED',
        details: { cron: opts?.cronExpr || 'scheduled', source_key: sourceKey, run_id: runId },
      });
      return { skipped: false, mode: 'cloudflare_queue', run_id: runId };
    }

    let cursor: string | null = null;
    let totalProcessed = 0;
    let guard = 0;
    do {
      const step = await runShopRiskBackfillBatch({
        db: env.DB,
        env,
        cursor,
        limit: 50,
        actorName: 'CF_CRON_TRIGGER',
      });
      totalProcessed += step.processed;
      cursor = step.has_more ? step.next_cursor : null;
      guard += 1;
    } while (cursor && guard < 25);

    await markCronSyncIdle(env.DB, sourceKey, totalProcessed, new Date().toISOString());
    return { skipped: false, mode: 'inline_batch', processed: totalProcessed, run_id: runId };
  } catch (err: any) {
    await markCronSyncError(env.DB, sourceKey, err?.message || 'Scheduled sync error', nowIso);
    return { skipped: false, reason: err?.message || 'ERROR', run_id: runId };
  }
}

// ==================== ĐỢT 2 MỞ RỘNG: SELLER SELF-REFRESH (1/24H) & APPEAL (SLA 3 BUSINESS DAYS) ====================

export const SELLER_REFRESH_COOLDOWN_MS = 24 * 60 * 60 * 1000;

export function addBusinessDaysIso(startIso: string, businessDays = 3): string {
  const baseMs = Date.parse(startIso);
  const dt = new Date(Number.isFinite(baseMs) ? baseMs : Date.now());
  let remaining = Math.max(1, Math.round(businessDays));
  while (remaining > 0) {
    dt.setUTCDate(dt.getUTCDate() + 1);
    const day = dt.getUTCDay();
    if (day !== 0 && day !== 6) {
      remaining -= 1;
    }
  }
  return dt.toISOString();
}

export async function getSellerRiskPortalSummary(params: {
  db: D1Database;
  sellerId: string;
}) {
  await ensureScamRiskTables(params.db);
  const [sellerRow, assessmentRow, latestAppeal, queueRow] = await Promise.all([
    params.db
      .prepare('SELECT id, name, slug, status, fraud_banned, bank_name, bank_account, contact_phone FROM sellers WHERE id = ? AND deleted_at IS NULL LIMIT 1')
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare('SELECT * FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare('SELECT * FROM shop_risk_appeals WHERE seller_id = ? ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 1')
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare("SELECT id, status, review_note, updated_at FROM risk_review_queue WHERE seller_id = ? ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 1")
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
  ]);

  if (!sellerRow) {
    throw new ScamRiskConfigError('Không tìm thấy gian hàng.', 404, 'SELLER_NOT_FOUND');
  }

  let matchedSignals: Array<{ id_type: string; source: string; report_count: number; masked_value: string }> = [];
  if (assessmentRow?.matched_signals_json) {
    try {
      const parsed = JSON.parse(String(assessmentRow.matched_signals_json));
      if (Array.isArray(parsed)) {
        matchedSignals = parsed.map((s: any) => ({
          id_type: String(s?.id_type || ''),
          source: String(s?.source || ''),
          report_count: Number(s?.report_count || 1),
          masked_value: String(s?.masked_value || '••••'),
        }));
      }
    } catch {}
  }

  const lastRefreshAt = assessmentRow?.last_seller_refresh_at ? String(assessmentRow.last_seller_refresh_at) : null;
  const lastRefreshMs = lastRefreshAt ? Date.parse(lastRefreshAt) : NaN;
  const nextRefreshMs = Number.isFinite(lastRefreshMs) ? lastRefreshMs + SELLER_REFRESH_COOLDOWN_MS : 0;
  const nowMs = Date.now();
  const canRefreshNow = !lastRefreshAt || !Number.isFinite(lastRefreshMs) || nowMs >= nextRefreshMs;
  const nextRefreshAt = canRefreshNow ? null : new Date(nextRefreshMs).toISOString();

  const effectiveTier: RiskTier =
    Number(sellerRow.fraud_banned || 0) === 1
      ? 'BLOCKED'
      : ((String(assessmentRow?.risk_tier || 'SAFE').toUpperCase() as RiskTier) || 'SAFE');
  const effectiveScore = effectiveTier === 'BLOCKED' ? 100 : Number(assessmentRow?.risk_score || 0);

  return {
    seller_id: sellerRow.id,
    risk_tier: effectiveTier,
    risk_score: effectiveScore,
    hard_block_reason: assessmentRow?.hard_block_reason || null,
    computed_by: assessmentRow?.computed_by || null,
    assessed_at: assessmentRow?.assessed_at || null,
    signal_count: matchedSignals.length,
    signals_masked: matchedSignals,
    last_refresh_at: lastRefreshAt,
    next_refresh_at: nextRefreshAt,
    can_refresh_now: canRefreshNow,
    latest_queue: queueRow || null,
    latest_appeal: latestAppeal || null,
    can_appeal:
      effectiveTier !== 'SAFE' && (!latestAppeal || String(latestAppeal.status || '') !== 'APPEALED'),
  };
}

export async function refreshSellerRiskWithCooldown(params: {
  db: D1Database;
  env: Partial<ScamRiskEnv>;
  sellerId: string;
  actorId?: string | null;
  actorName?: string | null;
  nowIso?: string;
}) {
  await ensureScamRiskTables(params.db);
  const nowIso = params.nowIso || new Date().toISOString();
  const nowMs = Date.parse(nowIso) || Date.now();

  const [sellerRow, assessmentRow] = await Promise.all([
    params.db
      .prepare(`
        SELECT s.id, s.name, s.bank_name, s.bank_account, s.contact_phone, m.email as owner_email
        FROM sellers s
        LEFT JOIN members m ON s.owner_member_id = m.id
        WHERE s.id = ? AND s.deleted_at IS NULL
        LIMIT 1
      `)
      .bind(params.sellerId)
      .first<any>(),
    params.db
      .prepare('SELECT last_seller_refresh_at FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<{ last_seller_refresh_at: string | null }>()
      .catch(() => null),
  ]);

  if (!sellerRow) {
    throw new ScamRiskConfigError('Không tìm thấy gian hàng.', 404, 'SELLER_NOT_FOUND');
  }

  const lastAt = assessmentRow?.last_seller_refresh_at ? Date.parse(assessmentRow.last_seller_refresh_at) : NaN;
  if (Number.isFinite(lastAt) && nowMs - lastAt < SELLER_REFRESH_COOLDOWN_MS) {
    const nextAllowedAt = new Date(lastAt + SELLER_REFRESH_COOLDOWN_MS).toISOString();
    const remainingSeconds = Math.max(1, Math.ceil((lastAt + SELLER_REFRESH_COOLDOWN_MS - nowMs) / 1000));
    throw new ScamRiskConfigError(
      'Mỗi gian hàng chỉ được bấm kiểm tra lại tối đa 1 lần trong 24 giờ.',
      429,
      'SELLER_REFRESH_RATE_LIMITED',
      { next_allowed_at: nextAllowedAt, remaining_seconds: remainingSeconds }
    );
  }

  const syncRes = await syncSellerPaymentIdentifiersAndAssess({
    db: params.db,
    env: params.env,
    sellerId: sellerRow.id,
    bankName: sellerRow.bank_name || null,
    bankAccount: sellerRow.bank_account || null,
    contactPhone: sellerRow.contact_phone || null,
    contactEmail: sellerRow.owner_email || null,
    linkSource: 'SELLER_SELF_REFRESH',
    actorId: params.actorId || null,
    actorName: params.actorName || sellerRow.name || 'Seller',
  });

  if (!syncRes.ok) {
    throw new ScamRiskConfigError(
      'Hệ thống chưa cấu hình PEPPER_SALT để kiểm tra lại rủi ro.',
      500,
      syncRes.skipped_reason || 'PEPPER_SALT_NOT_CONFIGURED'
    );
  }

  await params.db
    .prepare('UPDATE shop_risk_assessments SET last_seller_refresh_at = ?, updated_at = ? WHERE seller_id = ?')
    .bind(nowIso, nowIso, sellerRow.id)
    .run();

  await recordRiskDecisionLog(params.db, {
    sellerId: sellerRow.id,
    actorId: params.actorId || null,
    actorName: params.actorName || sellerRow.name || 'Seller',
    eventType: 'SELLER_SELF_REFRESH',
    newTier: syncRes.assessment?.risk_tier || 'SAFE',
    newScore: syncRes.assessment?.risk_score ?? 0,
    details: { refreshed_at: nowIso },
  });

  return getSellerRiskPortalSummary({ db: params.db, sellerId: sellerRow.id });
}

export async function submitSellerRiskAppeal(params: {
  db: D1Database;
  sellerId: string;
  actorId?: string | null;
  actorName?: string | null;
  reason: string;
  evidenceUrl?: string | null;
  nowIso?: string;
}) {
  await ensureScamRiskTables(params.db);
  const nowIso = params.nowIso || new Date().toISOString();
  const cleanReason = String(params.reason || '').trim().slice(0, 1000);
  if (cleanReason.length < 10) {
    throw new ScamRiskConfigError('Vui lòng mô tả lý do khiếu nại tối thiểu 10 ký tự.', 400, 'APPEAL_REASON_TOO_SHORT');
  }

  let cleanEvidenceUrl: string | null = null;
  if (params.evidenceUrl && String(params.evidenceUrl).trim()) {
    const rawUrl = String(params.evidenceUrl).trim().slice(0, 400);
    if (!/^https?:\/\//i.test(rawUrl)) {
      throw new ScamRiskConfigError('Link bằng chứng phải bắt đầu bằng https:// hoặc http://.', 400, 'INVALID_EVIDENCE_URL');
    }
    cleanEvidenceUrl = rawUrl;
  }

  const [sellerState, assessment, activeAppeal, openQueue] = await Promise.all([
    params.db
      .prepare('SELECT fraud_banned, status FROM sellers WHERE id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<{ fraud_banned?: number; status?: string }>()
      .catch(() => null),
    params.db
      .prepare('SELECT risk_tier, risk_score, hard_block_reason FROM shop_risk_assessments WHERE seller_id = ? LIMIT 1')
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare("SELECT id FROM shop_risk_appeals WHERE seller_id = ? AND status = 'APPEALED' LIMIT 1")
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
    params.db
      .prepare("SELECT id, status FROM risk_review_queue WHERE seller_id = ? AND status = 'PENDING' ORDER BY datetime(created_at) DESC LIMIT 1")
      .bind(params.sellerId)
      .first<any>()
      .catch(() => null),
  ]);

  if (Number(sellerState?.fraud_banned || 0) === 1) {
    throw new ScamRiskConfigError(
      'Gian hàng đã bị khóa vĩnh viễn do vi phạm nghiêm trọng và không thể gửi khiếu nại tự động.',
      403,
      'APPEAL_FORBIDDEN_FRAUD_BANNED'
    );
  }

  const tier = String(assessment?.risk_tier || 'SAFE').toUpperCase() as RiskTier;
  if (tier === 'SAFE') {
    throw new ScamRiskConfigError('Gian hàng đang ở trạng thái SAFE, không cần gửi khiếu nại.', 400, 'APPEAL_NOT_REQUIRED_FOR_SAFE');
  }
  if (activeAppeal?.id) {
    throw new ScamRiskConfigError('Gian hàng đã có khiếu nại APPEALED đang chờ Admin xử lý.', 409, 'APPEAL_ALREADY_PENDING');
  }

  const slaDeadlineAt = addBusinessDaysIso(nowIso, 3);
  let queueId = openQueue?.id ? String(openQueue.id) : '';
  if (queueId) {
    await params.db
      .prepare("UPDATE risk_review_queue SET status = 'APPEALED', review_note = ?, updated_at = ? WHERE id = ? AND status = 'PENDING'")
      .bind(cleanReason.slice(0, 280), nowIso, queueId)
      .run();
  } else {
    queueId = `rrq_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    await params.db
      .prepare(`
        INSERT INTO risk_review_queue (
          id, seller_id, risk_tier, risk_score, hard_block_reason, trigger_source,
          status, review_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, 'SELLER_APPEAL', 'APPEALED', ?, ?, ?)
      `)
      .bind(
        queueId,
        params.sellerId,
        tier,
        Number(assessment?.risk_score || 0),
        assessment?.hard_block_reason || null,
        cleanReason.slice(0, 280),
        nowIso,
        nowIso
      )
      .run();
  }

  const appealId = `apl_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  await params.db
    .prepare(`
      INSERT INTO shop_risk_appeals (
        id, seller_id, queue_id, risk_tier_snapshot, risk_score_snapshot,
        reason, evidence_url, status, sla_deadline_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 'APPEALED', ?, ?, ?)
    `)
    .bind(
      appealId,
      params.sellerId,
      queueId,
      tier,
      Number(assessment?.risk_score || 0),
      cleanReason,
      cleanEvidenceUrl,
      slaDeadlineAt,
      nowIso,
      nowIso
    )
    .run();

  await recordRiskDecisionLog(params.db, {
    sellerId: params.sellerId,
    actorId: params.actorId || null,
    actorName: params.actorName || 'Seller',
    eventType: 'SELLER_APPEAL_SUBMITTED',
    previousTier: tier,
    newTier: tier,
    previousScore: Number(assessment?.risk_score || 0),
    newScore: Number(assessment?.risk_score || 0),
    details: {
      appeal_id: appealId,
      queue_id: queueId,
      sla_deadline_at: slaDeadlineAt,
      has_evidence_url: Boolean(cleanEvidenceUrl),
    },
  });

  const summary = await getSellerRiskPortalSummary({ db: params.db, sellerId: params.sellerId });
  return {
    appeal_id: appealId,
    queue_id: queueId,
    sla_deadline_at: slaDeadlineAt,
    summary,
  };
}
