import {
  CORS_HEADERS,
  Env,
  verifyAiKeyAuth,
  executeApproveReward,
  executeRejectSubmission,
  invalidateMissionEdgeCache,
} from '../../../services/mission_service';
import { secureRandomFloat } from '../../../services/secure_random';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const aiAuth = await verifyAiKeyAuth(request, env.DB);
    if (!aiAuth.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: aiAuth.error || 'AI API key access denied.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { submission_id, recommendation, reason = '' } = body;

    if (!submission_id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing submission_id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    if (!recommendation || !['APPROVE', 'REJECT', 'NEEDS_HUMAN'].includes(recommendation)) {
      return new Response(
        JSON.stringify({
          success: false,
          message: "recommendation must be one of: 'APPROVE', 'REJECT', 'NEEDS_HUMAN'.",
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const submission = await env.DB.prepare('SELECT * FROM mission_submissions WHERE id = ? LIMIT 1')
      .bind(submission_id)
      .first<any>();

    if (!submission) {
      return new Response(
        JSON.stringify({ success: false, message: 'Submission not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (submission.status !== 'PENDING') {
      return new Response(
        JSON.stringify({
          success: false,
          message: `This submission is no longer pending review (current status: ${submission.status}).`,
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const mission = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .bind(submission.mission_id)
      .first<any>();

    if (!mission) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mission does not exist.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const reviewModeUpper = String(mission.review_mode || 'AI_AUTO').toUpperCase().trim();
    if ((reviewModeUpper === 'MANUAL_ONLY' || reviewModeUpper === 'MANUAL') && recommendation !== 'NEEDS_HUMAN') {
      return new Response(
        JSON.stringify({
          success: false,
          code: 'MANUAL_REVIEW_REQUIRED',
          message: 'This mission is configured for manual review only (MANUAL_ONLY); AI is not permitted to auto-approve or auto-reject.',
        }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const aiActor = `AI:${aiAuth.keyRecord?.key_name || 'AI Reviewer'}`;
    const nowIso = new Date().toISOString();

    // 1. AI APPROVE: finalize approval and grant reward immediately
    if (recommendation === 'APPROVE') {
      const approveRes = await executeApproveReward(env.DB, submission.id, aiActor);
      if (!approveRes.success) {
        return new Response(
          JSON.stringify({
            success: false,
            code: approveRes.code,
            message: approveRes.error || 'Error executing AI approval and reward payout.',
          }),
          { status: approveRes.code === 'PLATFORM_WALLET_DISABLED' ? 503 : 400, headers: CORS_HEADERS }
        );
      }

      // Also record AI reasoning
      await env.DB.prepare(`
        UPDATE mission_submissions SET
          ai_recommendation = 'APPROVE',
          ai_reason = ?,
          ai_reviewed_at = ?
        WHERE id = ?
      `).bind(String(reason || '').trim(), nowIso, submission.id).run();

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({
          success: true,
          actionTaken: 'AUTO_APPROVED',
          message: 'AI approved and delivered the reward immediately!',
          rewardDelivered: approveRes.rewardDelivered,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 2. AI REJECT: finalize rejection immediately
    if (recommendation === 'REJECT') {
      const rejectRes = await executeRejectSubmission(env.DB, submission.id, aiActor, reason);
      if (!rejectRes.success) {
        return new Response(
          JSON.stringify({ success: false, message: rejectRes.error || 'Error executing AI rejection.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      // Also record AI reasoning
      await env.DB.prepare(`
        UPDATE mission_submissions SET
          ai_recommendation = 'REJECT',
          ai_reason = ?,
          ai_reviewed_at = ?
        WHERE id = ?
      `).bind(String(reason || '').trim(), nowIso, submission.id).run();

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({
          success: true,
          actionTaken: 'AUTO_REJECTED',
          message: 'AI rejected the submission successfully.',
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    // 3. AI NEEDS_HUMAN: flag submission for manual Admin review
    await env.DB.batch([
      env.DB.prepare(`
        UPDATE mission_submissions SET
          ai_recommendation = 'NEEDS_HUMAN',
          ai_reason = ?,
          ai_reviewed_at = ?,
          updated_at = ?
        WHERE id = ?
      `).bind(
        String(reason || '').trim(),
        nowIso,
        nowIso,
        submission.id
      ),
      env.DB.prepare(`
        INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
        VALUES (?, ?, ?, ?, ?, 'AI_RECOMMEND', ?, ?, ?)
      `).bind(
        `log_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
        mission.id,
        mission.title || '',
        submission.id,
        submission.user_id,
        aiActor,
        `AI flagged for human review (NEEDS_HUMAN): ${String(reason || '').trim()}`,
        nowIso
      ),
    ]);

    return new Response(
      JSON.stringify({
        success: true,
        actionTaken: 'RECOMMENDATION_RECORDED',
        message: 'Recorded AI manual review request in the approval queue.',
        recommendation: 'NEEDS_HUMAN',
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error submitting AI review result.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
