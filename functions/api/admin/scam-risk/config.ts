import { verifyAdminAuth } from '../../../services/mission_service';
import {
  computePepperFingerprint,
  ensureScamRiskTables,
  getScamRiskConfig,
  isPepperSaltConfigured,
  recordRiskDecisionLog,
  RiskTier,
  saveScamRiskConfig,
  ScamRiskConfigError,
} from '../../../services/scam_risk_service';

interface Env {
  DB: D1Database;
  PEPPER_SALT?: string;
  PASSWORD_PEPPER?: string;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    await ensureScamRiskTables(env.DB);
    const [config, bankAliasCount, activeSellersRes, assessedRes, queueRes, reportsRes, breakdownRes, syncStatesRes] =
      await Promise.all([
        getScamRiskConfig(env.DB),
        env.DB.prepare('SELECT COUNT(*) as c FROM bank_alias_map').first<{ c: number }>(),
        env.DB.prepare('SELECT COUNT(*) as c FROM sellers WHERE deleted_at IS NULL').first<{ c: number }>(),
        env.DB
          .prepare('SELECT COUNT(*) as c FROM sellers s INNER JOIN shop_risk_assessments sra ON s.id = sra.seller_id WHERE s.deleted_at IS NULL')
          .first<{ c: number }>(),
        env.DB.prepare("SELECT COUNT(*) as c FROM risk_review_queue WHERE status = 'PENDING'").first<{ c: number }>(),
        env.DB.prepare('SELECT COUNT(*) as c FROM scam_identifier_reports').first<{ c: number }>(),
        env.DB
          .prepare(`
            SELECT sra.risk_tier as tier, COUNT(*) as c
            FROM sellers s
            INNER JOIN shop_risk_assessments sra ON s.id = sra.seller_id
            WHERE s.deleted_at IS NULL
            GROUP BY sra.risk_tier
          `)
          .all<{ tier: string; c: number }>(),
        env.DB.prepare('SELECT source_key, last_cursor, last_run_at, last_success_at, last_cycle_date, status, items_processed, updated_at FROM scam_sync_state ORDER BY source_key ASC').all<any>(),
      ]);

    const tierBreakdown: Record<RiskTier, number> = { SAFE: 0, CAUTION: 0, HIGH: 0, BLOCKED: 0 };
    for (const r of breakdownRes?.results || []) {
      const k = String(r.tier || 'SAFE').toUpperCase() as RiskTier;
      if (k in tierBreakdown) tierBreakdown[k] += Number(r.c || 0);
    }
    const totalActiveShops = Number(activeSellersRes?.c || 0);
    const assessedShops = Number(assessedRes?.c || 0);
    const pepperFingerprint = await computePepperFingerprint(env);
    const rawPwPepper = String(env.PASSWORD_PEPPER || '').trim();
    const authPepperFingerprint =
      rawPwPepper.length >= 8
        ? Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`pw_fp|${rawPwPepper}`))))
            .map((b) => b.toString(16).padStart(2, '0'))
            .join('')
            .slice(0, 8)
        : null;

    return new Response(
      JSON.stringify({
        success: true,
        config,
        pepper_salt_configured: isPepperSaltConfigured(env),
        pepper_fingerprint: pepperFingerprint,
        auth_pepper_fingerprint: authPepperFingerprint,
        bank_aliases_count: Number(bankAliasCount?.c || 0),
        sync_states: syncStatesRes?.results || [],
        stats: {
          total_active_shops: totalActiveShops,
          assessed_shops: assessedShops,
          unassessed_shops: Math.max(0, totalActiveShops - assessedShops),
          open_queue_count: Number(queueRes?.c || 0),
          reports_count: Number(reportsRes?.c || 0),
          tier_breakdown: tierBreakdown,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi tải cấu hình cảnh báo lừa đảo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    const auth = await verifyAdminAuth(request, env as any, 'SCAM_RISK_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Yêu cầu quyền Quản trị viên (SCAM_RISK_MANAGE).' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = (await request.json().catch(() => ({}))) as any;
    const config = await saveScamRiskConfig(env.DB, body, auth.adminName || 'Admin');

    await recordRiskDecisionLog(env.DB, {
      actorId: auth.adminId || null,
      actorName: auth.adminName || 'Admin',
      eventType: 'CONFIG_UPDATED',
      details: {
        caution_threshold: config.caution_threshold,
        high_threshold: config.high_threshold,
        community_tier_1_2_weight: config.community_tier_1_2_weight,
        community_tier_3_plus_weight: config.community_tier_3_plus_weight,
        community_multi_source_bonus: config.community_multi_source_bonus,
        enabled: config.enabled,
      },
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        config,
        pepper_salt_configured: isPepperSaltConfigured(env),
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    if (err instanceof ScamRiskConfigError) {
      return new Response(
        JSON.stringify({ success: false, error: err.message, code: err.code }),
        { status: err.httpStatus, headers: CORS_HEADERS }
      );
    }
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Lỗi lưu cấu hình cảnh báo lừa đảo.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
