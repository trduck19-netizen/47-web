import { ensureSchemaUpgrades } from './d1_service';

export type TrustEntityType = 'SELLER' | 'MEMBER';
export type TrustTier = 'DIAMOND' | 'TRUSTED' | 'STANDARD' | 'WARNING' | 'HIGH_RISK';

export const SELLER_INITIAL_REPUTATION = 75;
export const MEMBER_INITIAL_TRUST = 70;
export const POSTPAID_MIN_TRUST_SCORE = 60;
export const MIN_ORDER_CORE_FOR_POSITIVE_TRUST = 10000;
export const PAIR_POSITIVE_CAP_30D = 3;

export interface TrustTierInfo {
  tier: TrustTier;
  score: number;
}

export interface TrustScoreLogRow {
  id: string;
  entity_type: TrustEntityType;
  entity_id: string;
  delta: number;
  score_before: number;
  score_after: number;
  reason_code: string;
  reason_text: string;
  counterparty_id: string;
  ref_type: string | null;
  ref_id: string | null;
  actor_id: string | null;
  idempotency_key: string | null;
  created_at: string;
}

export interface PartnerTrustSummary {
  entityType: TrustEntityType;
  score: number;
  tier: TrustTier;
  completedOrders: number;
  overdueCuts: number;
}

let ensuredTrustDbs = new WeakSet<object>();
const inflightTrustEnsures = new WeakMap<object, Promise<void>>();

export function resetTrustSchemaReadyForTests(): void {
  ensuredTrustDbs = new WeakSet<object>();
}

export async function ensureTrustSchemaReady(db: D1Database): Promise<void> {
  if (!db) return;
  if (ensuredTrustDbs.has(db as any)) return;
  const inflight = inflightTrustEnsures.get(db as any);
  if (inflight) return inflight;

  const p = (async () => {
    try {
      const quickCheck = await db
        .prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'trust_score_logs' LIMIT 1")
        .first<any>()
        .catch(() => null);
      if (quickCheck) {
        const colCheck = await db
          .prepare("SELECT 1 FROM pragma_table_info('members') WHERE name = 'trust_score' LIMIT 1")
          .first<any>()
          .catch(() => null);
        if (colCheck) {
          ensuredTrustDbs.add(db as any);
          return;
        }
      }
      await ensureSchemaUpgrades(db);
      ensuredTrustDbs.add(db as any);
    } finally {
      inflightTrustEnsures.delete(db as any);
    }
  })();

  inflightTrustEnsures.set(db as any, p);
  return p;
}

export function clampTrustScore(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function getTrustTierInfo(rawScore: unknown, fallback = MEMBER_INITIAL_TRUST): TrustTierInfo {
  const score = clampTrustScore(rawScore, fallback);
  if (score >= 90) return { tier: 'DIAMOND', score };
  if (score >= 70) return { tier: 'TRUSTED', score };
  if (score >= 50) return { tier: 'STANDARD', score };
  if (score >= 30) return { tier: 'WARNING', score };
  return { tier: 'HIGH_RISK', score };
}

function makeLogId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `tsl_${crypto.randomUUID().replace(/-/g, '').slice(0, 16)}`;
  }
  return `tsl_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

async function readCurrentEntityScore(
  db: D1Database,
  entityType: TrustEntityType,
  entityId: string
): Promise<{ exists: boolean; score: number }> {
  if (entityType === 'SELLER') {
    const row = await db
      .prepare('SELECT reputation_score FROM sellers WHERE id = ? LIMIT 1')
      .bind(entityId)
      .first<{ reputation_score?: number | null }>();
    if (!row) return { exists: false, score: SELLER_INITIAL_REPUTATION };
    return {
      exists: true,
      score: clampTrustScore(row.reputation_score, SELLER_INITIAL_REPUTATION),
    };
  }
  const row = await db
    .prepare('SELECT trust_score FROM members WHERE id = ? LIMIT 1')
    .bind(entityId)
    .first<{ trust_score?: number | null }>();
  if (!row) return { exists: false, score: MEMBER_INITIAL_TRUST };
  return {
    exists: true,
    score: clampTrustScore(row.trust_score, MEMBER_INITIAL_TRUST),
  };
}

export async function applyTrustScoreChange(
  db: D1Database,
  params: {
    entityType: TrustEntityType;
    entityId: string;
    delta: number;
    reasonCode: string;
    reasonText: string;
    counterpartyId?: string;
    refType?: string;
    refId?: string;
    actorId?: string;
    idempotencyKey?: string;
  }
): Promise<{
  applied: boolean;
  duplicate?: boolean;
  notFound?: boolean;
  scoreBefore: number;
  scoreAfter: number;
  tier: TrustTier;
}> {
  await ensureTrustSchemaReady(db);

  const entityId = String(params.entityId || '').trim();
  const fallback = params.entityType === 'SELLER' ? SELLER_INITIAL_REPUTATION : MEMBER_INITIAL_TRUST;
  if (!entityId) {
    return { applied: false, notFound: true, scoreBefore: fallback, scoreAfter: fallback, tier: getTrustTierInfo(fallback).tier };
  }

  const current = await readCurrentEntityScore(db, params.entityType, entityId);
  if (!current.exists) {
    return { applied: false, notFound: true, scoreBefore: fallback, scoreAfter: fallback, tier: getTrustTierInfo(fallback).tier };
  }

  const delta = Math.trunc(Number(params.delta || 0));
  const scoreBefore = current.score;
  const scoreAfter = Math.max(0, Math.min(100, scoreBefore + delta));
  const idempKey = params.idempotencyKey ? String(params.idempotencyKey).trim() : null;
  const nowIso = new Date().toISOString();

  // Insert log FIRST with idempotency_key UNIQUE so concurrent/repeated triggers never double-apply.
  try {
    const ins: any = await db
      .prepare(`
        INSERT OR IGNORE INTO trust_score_logs (
          id, entity_type, entity_id, delta, score_before, score_after,
          reason_code, reason_text, counterparty_id, ref_type, ref_id, actor_id, idempotency_key, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .bind(
        makeLogId(),
        params.entityType,
        entityId,
        delta,
        scoreBefore,
        scoreAfter,
        String(params.reasonCode || 'MANUAL_ADJUST').slice(0, 64),
        String(params.reasonText || '').slice(0, 400),
        String(params.counterpartyId || '').trim(),
        params.refType || null,
        params.refId || null,
        params.actorId || null,
        idempKey,
        nowIso
      )
      .run();

    const inserted = Number(ins?.meta?.changes ?? ins?.changes ?? 0);
    if (inserted === 0) {
      return {
        applied: false,
        duplicate: true,
        scoreBefore,
        scoreAfter: scoreBefore,
        tier: getTrustTierInfo(scoreBefore, fallback).tier,
      };
    }
  } catch (err: any) {
    if (String(err?.message || '').toUpperCase().includes('UNIQUE')) {
      return {
        applied: false,
        duplicate: true,
        scoreBefore,
        scoreAfter: scoreBefore,
        tier: getTrustTierInfo(scoreBefore, fallback).tier,
      };
    }
    throw err;
  }

  if (delta !== 0 || scoreAfter !== scoreBefore) {
    if (params.entityType === 'SELLER') {
      await db
        .prepare('UPDATE sellers SET reputation_score = ?, reputation_updated_at = ?, updated_at = ? WHERE id = ?')
        .bind(scoreAfter, nowIso, nowIso, entityId)
        .run();
    } else {
      await db
        .prepare('UPDATE members SET trust_score = ?, trust_updated_at = ?, updated_at = ? WHERE id = ?')
        .bind(scoreAfter, nowIso, nowIso, entityId)
        .run();
    }
  }

  return {
    applied: true,
    scoreBefore,
    scoreAfter,
    tier: getTrustTierInfo(scoreAfter, fallback).tier,
  };
}

/**
 * Positive trust boost with anti-gaming protections:
 * - Minimum order amount guard (>= 10,000 Core when amountCore is provided)
 * - Monthly cap per (entity, counterparty, reasonCode) pair
 */
export async function applyPairCappedPositiveTrust(
  db: D1Database,
  params: {
    entityType: TrustEntityType;
    entityId: string;
    counterpartyId: string;
    delta: number;
    reasonCode: string;
    reasonText: string;
    amountCore?: number;
    refType?: string;
    refId?: string;
    idempotencyKey: string;
  }
): Promise<{ applied: boolean; skippedReason?: string }> {
  await ensureTrustSchemaReady(db);

  if (params.delta <= 0) {
    return { applied: false, skippedReason: 'NON_POSITIVE_DELTA' };
  }
  if (typeof params.amountCore === 'number' && params.amountCore < MIN_ORDER_CORE_FOR_POSITIVE_TRUST) {
    return { applied: false, skippedReason: 'BELOW_MIN_ORDER_CORE' };
  }
  if (!params.entityId || !params.counterpartyId || params.entityId === params.counterpartyId) {
    return { applied: false, skippedReason: 'INVALID_PAIR' };
  }

  const since30d = new Date(Date.now() - 30 * 24 * 3600 * 1000).toISOString();
  const capRow = await db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM trust_score_logs
      WHERE entity_type = ?
        AND entity_id = ?
        AND counterparty_id = ?
        AND reason_code = ?
        AND created_at >= ?
    `)
    .bind(params.entityType, params.entityId, params.counterpartyId, params.reasonCode, since30d)
    .first<{ cnt?: number }>();

  if (Number(capRow?.cnt || 0) >= PAIR_POSITIVE_CAP_30D) {
    return { applied: false, skippedReason: 'PAIR_MONTHLY_CAP_REACHED' };
  }

  const res = await applyTrustScoreChange(db, params);
  return { applied: res.applied, skippedReason: res.duplicate ? 'DUPLICATE_IDEMPOTENCY' : undefined };
}

export async function evaluatePostpaidTrustEligibility(
  db: D1Database,
  buyerMemberId: string
): Promise<{
  allowed: boolean;
  trustScore: number;
  tier: TrustTier;
  activeOverdueCount: number;
  code?: string;
  error?: string;
}> {
  await ensureTrustSchemaReady(db);
  const member = await db
    .prepare('SELECT id, trust_score FROM members WHERE id = ? LIMIT 1')
    .bind(buyerMemberId)
    .first<{ id: string; trust_score?: number | null }>();

  const trustScore = clampTrustScore(member?.trust_score, MEMBER_INITIAL_TRUST);
  const { tier } = getTrustTierInfo(trustScore, MEMBER_INITIAL_TRUST);

  const overdueRow = await db
    .prepare(`
      SELECT COUNT(*) AS cnt
      FROM seller_billing_subscriptions
      WHERE buyer_member_id = ? AND status IN ('OVERDUE_CUT_REQUIRED', 'SHOP_CONFIRMED_CUT')
    `)
    .bind(buyerMemberId)
    .first<{ cnt?: number }>()
    .catch(() => ({ cnt: 0 }));

  const activeOverdueCount = Number(overdueRow?.cnt || 0);
  if (activeOverdueCount > 0) {
    return {
      allowed: false,
      trustScore,
      tier,
      activeOverdueCount,
      code: 'POSTPAID_TRUST_THRESHOLD_REQUIRED',
      error: `Tài khoản đang có ${activeOverdueCount} gói thu tiền theo ngày quá hạn chưa thanh toán, tạm khóa mua mới chế độ Dùng trước - Trả sau (vui lòng thanh toán kỳ nợ hoặc chọn Trả trước).`,
    };
  }

  if (trustScore < POSTPAID_MIN_TRUST_SCORE) {
    return {
      allowed: false,
      trustScore,
      tier,
      activeOverdueCount: 0,
      code: 'POSTPAID_TRUST_THRESHOLD_REQUIRED',
      error: `Điểm uy tín hiện tại (${trustScore}/100) chưa đạt ngưỡng tối thiểu ${POSTPAID_MIN_TRUST_SCORE}/100 cho chế độ Dùng trước - Trả sau. Vui lòng dùng chế độ Trả trước hoặc hoàn tất thêm đơn sạch.`,
    };
  }

  return { allowed: true, trustScore, tier, activeOverdueCount: 0 };
}

export async function getPartnerTrustSummary(
  db: D1Database,
  params: { entityType: TrustEntityType; entityId: string }
): Promise<PartnerTrustSummary | null> {
  await ensureTrustSchemaReady(db);
  const id = String(params.entityId || '').trim();
  if (!id) return null;

  if (params.entityType === 'MEMBER') {
    const [memberRow, ordersRow, overdueRow] = await Promise.all([
      db.prepare('SELECT trust_score FROM members WHERE id = ? LIMIT 1').bind(id).first<{ trust_score?: number | null }>(),
      db
        .prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE buyer_member_id = ? AND UPPER(status) IN ('PAID', 'COMPLETED')")
        .bind(id)
        .first<{ cnt?: number }>()
        .catch(() => ({ cnt: 0 })),
      db
        .prepare("SELECT COUNT(*) AS cnt FROM seller_billing_subscriptions WHERE buyer_member_id = ? AND status IN ('OVERDUE_CUT_REQUIRED', 'SHOP_CONFIRMED_CUT')")
        .bind(id)
        .first<{ cnt?: number }>()
        .catch(() => ({ cnt: 0 })),
    ]);
    if (!memberRow) return null;
    const { score, tier } = getTrustTierInfo(memberRow.trust_score, MEMBER_INITIAL_TRUST);
    return {
      entityType: 'MEMBER',
      score,
      tier,
      completedOrders: Number(ordersRow?.cnt || 0),
      overdueCuts: Number(overdueRow?.cnt || 0),
    };
  }

  const [sellerRow, ordersRow] = await Promise.all([
    db.prepare('SELECT reputation_score FROM sellers WHERE id = ? LIMIT 1').bind(id).first<{ reputation_score?: number | null }>(),
    db
      .prepare("SELECT COUNT(*) AS cnt FROM seller_orders WHERE seller_id = ? AND UPPER(status) IN ('PAID', 'COMPLETED')")
      .bind(id)
      .first<{ cnt?: number }>()
      .catch(() => ({ cnt: 0 })),
  ]);
  if (!sellerRow) return null;
  const { score, tier } = getTrustTierInfo(sellerRow.reputation_score, SELLER_INITIAL_REPUTATION);
  return {
    entityType: 'SELLER',
    score,
    tier,
    completedOrders: Number(ordersRow?.cnt || 0),
    overdueCuts: 0,
  };
}

export async function getAdminTrustOverview(
  db: D1Database,
  params: { entityType?: string; entityId?: string; limit?: number }
): Promise<{
  entitySummary?: { entityType: TrustEntityType; entityId: string; name: string; score: number; tier: TrustTier } | null;
  logs: TrustScoreLogRow[];
}> {
  await ensureTrustSchemaReady(db);
  const entityTypeUpper = String(params.entityType || '').toUpperCase().trim();
  const entityId = String(params.entityId || '').trim();
  const limit = Math.min(100, Math.max(1, Number(params.limit || 50)));

  let entitySummary: { entityType: TrustEntityType; entityId: string; name: string; score: number; tier: TrustTier } | null = null;
  if ((entityTypeUpper === 'SELLER' || entityTypeUpper === 'MEMBER') && entityId) {
    if (entityTypeUpper === 'SELLER') {
      const s = await db
        .prepare('SELECT id, name, reputation_score FROM sellers WHERE id = ? LIMIT 1')
        .bind(entityId)
        .first<any>();
      if (s) {
        const info = getTrustTierInfo(s.reputation_score, SELLER_INITIAL_REPUTATION);
        entitySummary = { entityType: 'SELLER', entityId: s.id, name: s.name || s.id, score: info.score, tier: info.tier };
      }
    } else {
      const m = await db
        .prepare('SELECT id, display_name, username, trust_score FROM members WHERE id = ? LIMIT 1')
        .bind(entityId)
        .first<any>();
      if (m) {
        const info = getTrustTierInfo(m.trust_score, MEMBER_INITIAL_TRUST);
        entitySummary = {
          entityType: 'MEMBER',
          entityId: m.id,
          name: m.display_name || m.username || m.id,
          score: info.score,
          tier: info.tier,
        };
      }
    }
  }

  const whereParts: string[] = [];
  const binds: any[] = [];
  if (entityTypeUpper === 'SELLER' || entityTypeUpper === 'MEMBER') {
    whereParts.push('entity_type = ?');
    binds.push(entityTypeUpper);
  }
  if (entityId) {
    whereParts.push('entity_id = ?');
    binds.push(entityId);
  }

  const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
  const rowsRes = await db
    .prepare(`SELECT * FROM trust_score_logs ${whereSql} ORDER BY created_at DESC LIMIT ?`)
    .bind(...binds, limit)
    .all<TrustScoreLogRow>();

  return {
    entitySummary,
    logs: rowsRes?.results || [],
  };
}

export async function adminAdjustTrustScore(
  db: D1Database,
  params: {
    entityType: TrustEntityType;
    entityId: string;
    delta: number;
    reason: string;
    actorId: string;
  }
): Promise<{
  ok: boolean;
  httpStatus?: number;
  error?: string;
  scoreBefore?: number;
  scoreAfter?: number;
  tier?: TrustTier;
}> {
  const cleanReason = String(params.reason || '').trim();
  const delta = Math.trunc(Number(params.delta));
  if (!Number.isFinite(delta) || delta === 0 || delta < -50 || delta > 50) {
    return { ok: false, httpStatus: 400, error: 'Mức điều chỉnh điểm phải nằm trong [-50, 50] và khác 0.' };
  }
  if (cleanReason.length < 3) {
    return { ok: false, httpStatus: 400, error: 'Vui lòng nhập lý do điều chỉnh uy tín tối thiểu 3 ký tự.' };
  }

  const res = await applyTrustScoreChange(db, {
    entityType: params.entityType,
    entityId: params.entityId,
    delta,
    reasonCode: 'ADMIN_MANUAL_ADJUST',
    reasonText: cleanReason,
    refType: 'admin_manual',
    refId: params.actorId,
    actorId: params.actorId,
  });

  if (res.notFound) {
    return { ok: false, httpStatus: 404, error: 'Không tìm thấy đối tượng cần điều chỉnh điểm uy tín.' };
  }

  return {
    ok: true,
    scoreBefore: res.scoreBefore,
    scoreAfter: res.scoreAfter,
    tier: res.tier,
  };
}
