import {
  CORS_HEADERS,
  Env,
  verifyMemberAuth,
  validateProofLink,
  invalidateMissionEdgeCache,
} from '../../services/mission_service';
import { assertPlatformWalletEnabled } from '../../services/marketplace_service';
import { secureRandomFloat } from '../../services/secure_random';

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

    // 1. Authenticate Member
    const memberCheck = await verifyMemberAuth(request, env);
    if (!memberCheck.authorized || !memberCheck.member) {
      return new Response(
        JSON.stringify({ success: false, message: memberCheck.error || 'Please sign in to submit proof.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const member = memberCheck.member;

    const body: any = await request.json().catch(() => ({}));
    const { mission_id, proof_link, proof_note = '' } = body;

    if (!mission_id) {
      return new Response(
        JSON.stringify({ success: false, message: 'Missing mission_id.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 2. Fetch Mission
    const mission = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1')
      .bind(mission_id)
      .first<any>();

    if (!mission) {
      return new Response(
        JSON.stringify({ success: false, message: 'Mission does not exist.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    if (String(mission.reward_type || 'CODE').toUpperCase().trim() === 'WALLET_BALANCE') {
      const walletGateRes = await assertPlatformWalletEnabled(env.DB, CORS_HEADERS);
      if (walletGateRes) return walletGateRes;
    }

    if (mission.status !== 'ACTIVE') {
      return new Response(
        JSON.stringify({
          success: false,
          message: mission.status === 'PAUSED' ? 'Mission is currently paused.' : 'Mission has ended.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const nowMs = Date.now();

    // 2.1. Check start_time: not open before scheduled start
    if (mission.start_time) {
      const startMs = new Date(mission.start_time).getTime();
      if (!isNaN(startMs) && nowMs < startMs) {
        return new Response(
          JSON.stringify({
            success: false,
            message: `Mission has not started yet (Opens: ${mission.start_time}). Please check back later!`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 2.2. Check end_time: auto-closed past deadline
    if (mission.end_time) {
      const endMs = new Date(mission.end_time).getTime();
      if (!isNaN(endMs) && nowMs > endMs) {
        return new Response(
          JSON.stringify({
            success: false,
            message: `Mission submission window has closed (Deadline: ${mission.end_time}).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 3. Quota check: close to new submissions once quota is exhausted
    if (mission.completed_count >= mission.quota) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'Mission has reached its maximum completion quota. No further submissions are accepted.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    // 4. Validate Account Age
    if (mission.min_account_age_days > 0 && member.created_at) {
      const createdAtMs = new Date(member.created_at).getTime();
      const ageDays = (Date.now() - createdAtMs) / (1000 * 60 * 60 * 24);
      if (ageDays < mission.min_account_age_days) {
        return new Response(
          JSON.stringify({
            success: false,
            message: `This mission requires an account at least ${mission.min_account_age_days} day(s) old (your account is ${Math.floor(ageDays)} day(s) old).`,
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
    }

    // 5. Global Pending Limit (Max 5 pending submissions per user across platform)
    const pendingCountRow = await env.DB.prepare(
      "SELECT COUNT(*) as cnt FROM mission_submissions WHERE user_id = ? AND status = 'PENDING'"
    )
      .bind(member.id)
      .first<any>();

    const currentPendingCount = Number(pendingCountRow?.cnt) || 0;
    if (currentPendingCount >= 5) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'You already have 5 pending submissions across the platform. Please wait for review before submitting more.',
        }),
        { status: 429, headers: CORS_HEADERS }
      );
    }

    // 6. Validate Proof Link & Allowed Domains
    const linkValidation = validateProofLink(proof_link, mission.allowed_domains);
    if (!linkValidation.valid || !linkValidation.normalizedUrl) {
      return new Response(
        JSON.stringify({ success: false, message: linkValidation.reason || 'Invalid proof link.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }
    const cleanUrl = linkValidation.normalizedUrl;

    // Query existing submission by this user for this mission
    const existingUserSub = await env.DB.prepare(
      'SELECT * FROM mission_submissions WHERE mission_id = ? AND user_id = ? ORDER BY created_at DESC LIMIT 1'
    )
      .bind(mission.id, member.id)
      .first<any>();

    // 7. Anti-Cheat: each proof URL can only be used once per mission platform-wide
    const duplicateLinkRow = await env.DB.prepare(
      "SELECT id, user_id, status FROM mission_submissions WHERE mission_id = ? AND proof_link = ? AND id != ? AND status != 'REJECTED' LIMIT 1"
    )
      .bind(mission.id, cleanUrl, existingUserSub?.id || '')
      .first<any>();

    if (duplicateLinkRow) {
      return new Response(
        JSON.stringify({
          success: false,
          message: 'This proof URL has already been used for this mission. Please submit your own unique proof link.',
        }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const recUpper = String(mission.recurrence_type || 'ONCE').toUpperCase().trim();
    const recurrenceCutoffIso =
      recUpper === 'DAILY'
        ? new Date(nowMs - 86400 * 1000).toISOString()
        : recUpper === 'WEEKLY'
          ? new Date(nowMs - 7 * 86400 * 1000).toISOString()
          : '1970-01-01T00:00:00.000Z';

    // 8. Check Existing User Submission for this Mission (ONCE / DAILY / WEEKLY)
    if (existingUserSub) {
      if (existingUserSub.status === 'APPROVED') {
        if (recUpper === 'ONCE') {
          return new Response(
            JSON.stringify({
              success: false,
              message: 'You have already completed this mission and received its reward!',
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }
        if (recUpper === 'DAILY' || recUpper === 'WEEKLY') {
          const lastDoneIso = String(existingUserSub.reviewed_at || existingUserSub.updated_at || existingUserSub.created_at || '');
          const lastDoneMs = new Date(lastDoneIso).getTime();
          const windowMs = recUpper === 'DAILY' ? 86400 * 1000 : 7 * 86400 * 1000;
          if (Number.isFinite(lastDoneMs) && nowMs - lastDoneMs < windowMs) {
            return new Response(
              JSON.stringify({
                success: false,
                code: 'MISSION_RECURRENCE_COOLDOWN',
                message:
                  recUpper === 'DAILY'
                    ? 'You already completed this daily mission within the past 24 hours. Please return in the next cycle!'
                    : 'You already completed this weekly mission within the past 7 days. Please return next week!',
              }),
              { status: 429, headers: CORS_HEADERS }
            );
          }
        }
      }

      if (existingUserSub.status === 'PENDING') {
        return new Response(
          JSON.stringify({
            success: false,
            message: 'You already have a pending submission for this mission. Please wait for review!',
          }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      if (existingUserSub.status === 'REJECTED') {
        const currentResubmissionCount = Number(existingUserSub.resubmission_count) || 0;
        const maxResubmissions = Number(mission.max_resubmissions) || 2;
        if (currentResubmissionCount >= maxResubmissions) {
          return new Response(
            JSON.stringify({
              success: false,
              message: `You have reached the maximum number of resubmissions for this mission (max ${maxResubmissions}).`,
            }),
            { status: 400, headers: CORS_HEADERS }
          );
        }

        // Cooldown check: minimum delay between resubmissions
        const lastActionTime = existingUserSub.reviewed_at || existingUserSub.updated_at || existingUserSub.created_at;
        const lastActionMs = new Date(lastActionTime).getTime();
        const cooldownSec = Number(mission.resubmission_cooldown_seconds) || 60;
        const elapsedSec = Math.floor((nowMs - lastActionMs) / 1000);
        if (elapsedSec < cooldownSec) {
          const waitSec = cooldownSec - elapsedSec;
          return new Response(
            JSON.stringify({
              success: false,
              message: `Please wait ${waitSec} more second(s) before resubmitting proof (cooldown: ${cooldownSec}s).`,
            }),
            { status: 429, headers: CORS_HEADERS }
          );
        }

        // Allow re-submission atomically with AND status = 'REJECTED' guard & single resubmission_count increment
        const nowIso = new Date().toISOString();
        const resubRes: any = await env.DB.prepare(`
          UPDATE mission_submissions SET
            proof_link = ?,
            proof_note = ?,
            status = 'PENDING',
            resubmission_count = resubmission_count + 1,
            rejection_reason = '',
            ai_recommendation = '',
            ai_reason = '',
            ai_reviewed_at = '',
            reviewed_by = '',
            reviewed_at = '',
            updated_at = ?
          WHERE id = ? AND status = 'REJECTED'
        `).bind(
          cleanUrl,
          String(proof_note || '').trim(),
          nowIso,
          existingUserSub.id
        ).run();

        const resubChanges = resubRes?.meta?.changes ?? resubRes?.changes ?? 0;
        if (resubChanges === 0) {
          return new Response(
            JSON.stringify({
              success: false,
              message: 'Submission status changed concurrently. Please reload the page and try again.',
            }),
            { status: 409, headers: CORS_HEADERS }
          );
        }

        // Audit log
        await env.DB.prepare(`
          INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
          VALUES (?, ?, ?, ?, ?, 'SUBMIT', ?, ?, ?)
        `).bind(
          `log_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
          mission.id,
          mission.title || '',
          existingUserSub.id,
          member.id,
          member.display_name || member.username || member.id,
          `Resubmitted proof (Attempt #${currentResubmissionCount + 1}): ${cleanUrl}`,
          nowIso
        ).run();

        return new Response(
          JSON.stringify({
            success: true,
            message: 'Proof resubmitted successfully! Your submission has been placed in the review queue.',
            submission_id: existingUserSub.id,
          }),
          { status: 200, headers: CORS_HEADERS }
        );
      }
    }

    // 9. Create brand new submission atomically with race-guard invariant
    const submissionId = `sub_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`;
    const nowIso = new Date().toISOString();

    try {
      await env.DB.batch([
        env.DB.prepare(`
          SELECT CASE
            WHEN NOT EXISTS (
              SELECT 1 FROM mission_submissions
              WHERE mission_id = ? AND proof_link = ? AND status != 'REJECTED'
            )
             AND NOT EXISTS (
              SELECT 1 FROM mission_submissions
              WHERE mission_id = ? AND user_id = ? AND status = 'PENDING'
            )
             AND NOT EXISTS (
              SELECT 1 FROM mission_submissions
              WHERE mission_id = ? AND user_id = ? AND status = 'APPROVED'
                AND (
                  ? = 'ONCE'
                  OR ((? = 'DAILY' OR ? = 'WEEKLY') AND COALESCE(NULLIF(reviewed_at, ''), NULLIF(updated_at, ''), created_at) > ?)
                )
            )
            THEN 1
            ELSE json('{"bad_mission_submit_invariant')
          END
        `).bind(
          mission.id,
          cleanUrl,
          mission.id,
          member.id,
          mission.id,
          member.id,
          recUpper,
          recUpper,
          recUpper,
          recurrenceCutoffIso
        ),
        env.DB.prepare(`
          INSERT INTO mission_submissions (
            id, mission_id, user_id, user_name, user_email, proof_link, proof_note,
            status, rejection_reason, resubmission_count, reward_delivered,
            reviewed_by, reviewed_at, ai_recommendation, ai_reason, ai_reviewed_at,
            created_at, updated_at
          ) VALUES (
            ?, ?, ?, ?, ?, ?, ?,
            'PENDING', '', 0, '',
            '', '', '', '', '',
            ?, ?
          )
        `).bind(
          submissionId,
          mission.id,
          member.id,
          member.display_name || member.username || 'Member',
          member.email || '',
          cleanUrl,
          String(proof_note || '').trim(),
          nowIso,
          nowIso
        ),
        env.DB.prepare(`
          INSERT INTO mission_audit_logs (id, mission_id, mission_title, submission_id, user_id, action, actor, details, created_at)
          VALUES (?, ?, ?, ?, ?, 'SUBMIT', ?, ?, ?)
        `).bind(
          `log_${Date.now()}_${secureRandomFloat().toString(36).substring(2, 6)}`,
          mission.id,
          mission.title || '',
          submissionId,
          member.id,
          member.display_name || member.username || member.id,
          `Submitted new proof: ${cleanUrl}`,
          nowIso
        ),
      ]);
    } catch (subErr: any) {
      if (/bad_mission_submit_invariant|malformed JSON/i.test(String(subErr?.message || ''))) {
        return new Response(
          JSON.stringify({
            success: false,
            code: 'MISSION_SUBMIT_CONFLICT',
            message: 'Duplicate submission or mission repeat cycle has not elapsed yet.',
          }),
          { status: 409, headers: CORS_HEADERS }
        );
      }
      throw subErr;
    }

    await invalidateMissionEdgeCache(request);

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Proof submitted successfully! Your submission is pending review.',
        submission_id: submissionId,
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing proof submission.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
