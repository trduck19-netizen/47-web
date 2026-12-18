import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  verifyMemberAuth,
  invalidateMissionEdgeCache,
} from '../../services/mission_service';
import { recordSoftDelete } from '../../services/soft_delete_service';
import {
  assertPlatformWalletEnabled,
  readPlatformWalletEnabledStrict,
} from '../../services/marketplace_service';
import { secureRandomFloat } from '../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const missionId = String(params.id || '');

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const mission = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .bind(missionId)
      .first<any>();

    if (!mission) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mission not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const authHeader = request.headers.get('Authorization') || '';
    const hasAuth = Boolean(authHeader.trim());

    let isAdmin = false;
    let currentMember: any = null;

    if (hasAuth) {
      const adminCheck = await verifyAdminAuth(request, env);
      isAdmin = adminCheck.authorized;
      if (!isAdmin) {
        const memberCheck = await verifyMemberAuth(request, env);
        currentMember = memberCheck.authorized ? memberCheck.member : null;
      }
    }

    // Increment views for client requests asynchronously
    if (!isAdmin) {
      if (String(mission.reward_type || 'CODE').toUpperCase().trim() === 'WALLET_BALANCE') {
        const walletEnabled = (await readPlatformWalletEnabledStrict(env.DB)).enabled;
        if (!walletEnabled) {
          return new Response(
            JSON.stringify({ success: false, message: 'Mission not found.' }),
            { status: 404, headers: CORS_HEADERS }
          );
        }
      }
      env.DB.prepare('UPDATE missions SET views = COALESCE(views, 0) + 1 WHERE id = ?')
        .bind(mission.id)
        .run()
        .catch(() => {});
      mission.views = (Number(mission.views) || 0) + 1;
    }

    let guideSteps: string[] = [];
    try {
      guideSteps = typeof mission.guide_steps === 'string' ? JSON.parse(mission.guide_steps) : mission.guide_steps || [];
    } catch {
      guideSteps = [];
    }

    // Parallel aggregate queries
    const [statsRow, poolRow, userSubmission] = await Promise.all([
      env.DB.prepare(`
        SELECT 
          COUNT(*) as total_submissions,
          COUNT(DISTINCT user_id) as participants_count,
          SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pending_submissions,
          SUM(CASE WHEN status = 'APPROVED' THEN 1 ELSE 0 END) as approved_submissions,
          SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) as rejected_submissions
        FROM mission_submissions
        WHERE mission_id = ?
      `).bind(mission.id).first<any>(),
      env.DB.prepare(`
        SELECT 
          COUNT(*) as total_codes,
          SUM(CASE WHEN status = 'AVAILABLE' THEN 1 ELSE 0 END) as available_codes,
          SUM(CASE WHEN status = 'CLAIMED' THEN 1 ELSE 0 END) as claimed_codes
        FROM mission_reward_pools
        WHERE mission_id = ?
      `).bind(mission.id).first<any>(),
      currentMember?.id
        ? env.DB.prepare(
            'SELECT * FROM mission_submissions WHERE mission_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1'
          ).bind(mission.id, currentMember.id).first<any>()
        : Promise.resolve(null),
    ]);

    const availableCodesCount = mission.reward_type === 'CODE' ? (Number(poolRow?.available_codes) || 0) : 0;

    const detailedStats = {
      views: Number(mission.views) || 0,
      participants_count: Number(statsRow?.participants_count) || 0,
      submissions_count: Number(statsRow?.total_submissions) || 0,
      total_submissions: Number(statsRow?.total_submissions) || 0,
      pending_submissions: Number(statsRow?.pending_submissions) || 0,
      approved_count: Number(statsRow?.approved_submissions) || 0,
      approved_submissions: Number(statsRow?.approved_submissions) || 0,
      rejected_count: Number(statsRow?.rejected_submissions) || 0,
      rejected_submissions: Number(statsRow?.rejected_submissions) || 0,
      rewards_claimed: Number(mission.completed_count) || 0,
      quota_remaining: Math.max(0, (Number(mission.quota) || 0) - (Number(mission.completed_count) || 0)),
      total_codes: Number(poolRow?.total_codes) || 0,
      available_codes: Number(poolRow?.available_codes) || 0,
      claimed_codes: Number(poolRow?.claimed_codes) || 0,
    };

    const isGuest = !hasAuth && !isAdmin && !currentMember;
    const responseHeaders: Record<string, string> = isGuest
      ? {
          ...CORS_HEADERS,
          'Content-Type': 'application/json',
          'Cache-Control': 'public, max-age=30, s-maxage=60, stale-while-revalidate=300',
          'Vary': 'Authorization, Accept-Encoding',
        }
      : {
          ...CORS_HEADERS,
          'Content-Type': 'application/json',
          'Cache-Control': 'private, no-store, no-cache, must-revalidate',
          'Pragma': 'no-cache',
          'Vary': 'Authorization, Accept-Encoding',
        };

    const missionPayload = isAdmin
      ? mission
      : (() => {
          const { ai_prompt_guidelines: _stripped, ...rest } = mission;
          return rest;
        })();

    return new Response(
      JSON.stringify({
        success: true,
        mission: {
          ...missionPayload,
          views: detailedStats.views,
          participants_count: detailedStats.participants_count,
          guide_steps: guideSteps,
          available_codes_count: availableCodesCount,
          user_submission: userSubmission,
          stats: detailedStats,
        },
      }),
      { status: 200, headers: responseHeaders }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading mission details.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const missionId = String(params.id || '');

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env);
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const existing = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .bind(missionId)
      .first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mission not found for update.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const {
      title = existing.title,
      description = existing.description,
      task_type = existing.task_type,
      target_channel_name = existing.target_channel_name,
      target_channel_url = existing.target_channel_url,
      guide_steps = existing.guide_steps,
      content_requirements = existing.content_requirements,
      reward_type = existing.reward_type,
      reward_value = existing.reward_value,
      quota = existing.quota,
      min_account_age_days = existing.min_account_age_days,
      max_resubmissions = existing.max_resubmissions,
      resubmission_cooldown_seconds = existing.resubmission_cooldown_seconds,
      review_mode = existing.review_mode,
      ai_prompt_guidelines = existing.ai_prompt_guidelines,
      allowed_domains = existing.allowed_domains,
      recurrence_type = existing.recurrence_type,
      start_time = existing.start_time,
      end_time = existing.end_time,
      status = existing.status,
      sort_order = existing.sort_order,
    } = body;

    const guideStepsJson = typeof guide_steps === 'string' ? guide_steps : JSON.stringify(Array.isArray(guide_steps) ? guide_steps : []);
    if (String(reward_type || 'CODE').toUpperCase().trim() === 'WALLET_BALANCE') {
      const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
      if (walletGateRes) return walletGateRes;
    }
    const nowIso = new Date().toISOString();
    const effectiveRewardValue = reward_type === 'CODE' ? 0 : Number(reward_value) || 0;
    const effectiveCooldownSec = Math.max(0, Number(resubmission_cooldown_seconds ?? 60) || 60);

    await env.DB.prepare(`
      UPDATE missions SET
        title = ?,
        description = ?,
        task_type = ?,
        target_channel_name = ?,
        target_channel_url = ?,
        guide_steps = ?,
        content_requirements = ?,
        reward_type = ?,
        reward_value = ?,
        quota = ?,
        min_account_age_days = ?,
        max_resubmissions = ?,
        resubmission_cooldown_seconds = ?,
        review_mode = ?,
        ai_prompt_guidelines = ?,
        allowed_domains = ?,
        recurrence_type = ?,
        start_time = ?,
        end_time = ?,
        status = ?,
        sort_order = ?,
        updated_at = ?
      WHERE id = ?
    `).bind(
      title.trim(),
      description.trim(),
      task_type,
      target_channel_name.trim(),
      target_channel_url.trim(),
      guideStepsJson,
      content_requirements.trim(),
      reward_type,
      effectiveRewardValue,
      Math.max(1, Number(quota) || 1),
      Math.max(0, Number(min_account_age_days) || 0),
      Math.max(0, Number(max_resubmissions) || 2),
      effectiveCooldownSec,
      review_mode,
      ai_prompt_guidelines.trim(),
      allowed_domains.trim() || 'facebook.com,fb.com,fb.watch',
      recurrence_type,
      start_time || '',
      end_time || '',
      status,
      Number(sort_order) || 0,
      nowIso,
      missionId
    ).run();

    await invalidateMissionEdgeCache(request);

    return new Response(
      JSON.stringify({ success: true, message: 'Mission updated successfully!' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error updating mission.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const missionId = String(params.id || '');

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env);
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const existing = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .bind(missionId)
      .first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mission does not exist.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const isForce = url.searchParams.get('force') === 'true';

    // Rule: Only allow deletion when no submissions exist unless ?force=true is passed
    const subCountRow = await env.DB.prepare(
      'SELECT COUNT(*) as cnt FROM mission_submissions WHERE mission_id = ?'
    )
      .bind(missionId)
      .first<any>();

    const subCount = Number(subCountRow?.cnt) || 0;
    if (subCount > 0 && !isForce) {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MISSION_HAS_SUBMISSIONS',
          message: `Cannot delete this mission because it already has ${subCount} submissions. Switch its status to PAUSED / CLOSED, or pass ?force=true to force delete.`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowIso = new Date().toISOString();
    const adminActor = `ADMIN:${adminCheck.adminName || adminCheck.adminId || 'Admin'}`;

    // 1. Persist mission_title on all existing audit logs for this mission before deleting the missions row
    await env.DB.prepare(
      "UPDATE mission_audit_logs SET mission_title = ? WHERE mission_id = ? AND (mission_title IS NULL OR mission_title = '')"
    ).bind(existing.title || '', missionId).run().catch(() => {});

    // 2. Record deletion action in immutable audit log
    await env.DB.prepare(`
      INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
      VALUES (?, ?, ?, '', '', 'MISSION_DELETED', ?, ?, ?)
    `).bind(
      `log_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
      missionId,
      existing.title || '',
      adminActor,
      `Deleted mission (isForce=${isForce}, subCount=${subCount})`,
      nowIso
    ).run().catch(() => {});

    // 2.1 Record in Tombstone & Deleted Records History to prevent resurrection
    await recordSoftDelete(env.DB, {
      recordType: 'mission',
      recordId: missionId,
      recordSlug: existing.slug || missionId,
      title: existing.title || '',
      deletedBy: adminActor,
      reason: `Deleted mission (isForce=${isForce}, subCount=${subCount})`,
      originalPayload: existing,
    }).catch(() => {});

    // 3. Clean deletion removes only: reward pools, submissions, and mission record.
    // STRICTLY PRESERVE ALL IMMUTABLE AUDIT LOGS (mission_audit_logs)!
    await env.DB.batch([
      env.DB.prepare('DELETE FROM mission_reward_pools WHERE mission_id = ?').bind(missionId),
      env.DB.prepare('DELETE FROM mission_submissions WHERE mission_id = ?').bind(missionId),
      env.DB.prepare('DELETE FROM missions WHERE id = ?').bind(missionId),
    ]);

    await invalidateMissionEdgeCache(request);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Mission deleted successfully! All audit logs have been safely preserved.',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error deleting mission.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
