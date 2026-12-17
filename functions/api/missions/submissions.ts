import {
  CORS_HEADERS,
  Env,
  verifyAdminAuth,
  executeApproveReward,
  executeRejectSubmission,
  invalidateMissionEdgeCache,
} from '../../services/mission_service';

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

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

    const url = new URL(request.url);
    const missionId = url.searchParams.get('mission_id');
    const statusFilter = url.searchParams.get('status');

    let query = `
      SELECT s.*, m.title as mission_title, m.reward_type, m.reward_value, m.review_mode
      FROM mission_submissions s
      LEFT JOIN missions m ON s.mission_id = m.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (missionId && missionId !== 'all') {
      query += ' AND s.mission_id = ?';
      params.push(missionId);
    }

    if (statusFilter && statusFilter !== 'all') {
      if (statusFilter === 'NEEDS_HUMAN') {
        query += " AND s.status = 'PENDING' AND s.ai_recommendation = 'NEEDS_HUMAN'";
      } else {
        query += ' AND s.status = ?';
        params.push(statusFilter);
      }
    }

    query += ' ORDER BY s.created_at DESC LIMIT 200';

    const result = await env.DB.prepare(query).bind(...params).all<any>();

    return new Response(
      JSON.stringify({
        success: true,
        submissions: result?.results || [],
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading review queue.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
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

    const adminCheck = await verifyAdminAuth(request, env);
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({ success: false, message: adminCheck.error || 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const { action, submission_id, rejection_reason = '', mission_id } = body;
    const adminActor = `ADMIN:${adminCheck.adminName || adminCheck.adminId || 'Admin'}`;

    if (action === 'APPROVE') {
      if (!submission_id) {
        return new Response(
          JSON.stringify({ success: false, message: 'Missing submission_id.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const res = await executeApproveReward(env.DB, submission_id, adminActor);
      if (!res.success) {
        return new Response(
          JSON.stringify({
            success: false,
            code: res.code,
            message: res.error || 'Unable to approve submission.',
          }),
          { status: res.code === 'PLATFORM_WALLET_DISABLED' ? 503 : 400, headers: CORS_HEADERS }
        );
      }

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({
          success: true,
          message: 'Submission approved! Reward delivered immediately.',
          rewardDelivered: res.rewardDelivered,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'REJECT') {
      if (!submission_id) {
        return new Response(
          JSON.stringify({ success: false, message: 'Missing submission_id.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      const res = await executeRejectSubmission(env.DB, submission_id, adminActor, rejection_reason);
      if (!res.success) {
        return new Response(
          JSON.stringify({ success: false, message: res.error || 'Unable to reject submission.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({ success: true, message: 'Submission rejected.' }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'BATCH_APPROVE' || action === 'BATCH_APPROVE_AI') {
      const { submission_ids } = body;
      let targetIds: string[] = [];

      if (Array.isArray(submission_ids) && submission_ids.length > 0) {
        targetIds = submission_ids;
      } else {
        let query = "SELECT id FROM mission_submissions WHERE status = 'PENDING'";
        const params: any[] = [];
        if (mission_id && mission_id !== 'all') {
          query += ' AND mission_id = ?';
          params.push(mission_id);
        }
        query += ' ORDER BY created_at ASC LIMIT 50';
        const candidateRows = await env.DB.prepare(query).bind(...params).all<any>();
        targetIds = (candidateRows?.results || []).map((r: any) => r.id);
      }

      if (targetIds.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: 'No pending submissions to process.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      let successCount = 0;
      const errors: string[] = [];

      for (const id of targetIds) {
        const res = await executeApproveReward(env.DB, id, `${adminActor} (Batch Admin)`);
        if (res.success) {
          successCount++;
        } else if (res.error) {
          errors.push(`ID ${id}: ${res.error}`);
        }
      }

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({
          success: true,
          message: `Approved ${successCount}/${targetIds.length} submission(s) successfully.`,
          successCount,
          total: targetIds.length,
          errors: errors.length > 0 ? errors : undefined,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    if (action === 'BATCH_REJECT') {
      const { submission_ids, rejection_reason = 'Did not meet automated verification criteria.' } = body;
      if (!Array.isArray(submission_ids) || submission_ids.length === 0) {
        return new Response(
          JSON.stringify({ success: false, message: 'Requires submission_ids array (list of submission IDs to reject).' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }

      let successCount = 0;
      const errors: string[] = [];

      for (const id of submission_ids) {
        const res = await executeRejectSubmission(env.DB, id, `${adminActor} (Batch API)`, rejection_reason);
        if (res.success) {
          successCount++;
        } else if (res.error) {
          errors.push(`ID ${id}: ${res.error}`);
        }
      }

      await invalidateMissionEdgeCache(request);

      return new Response(
        JSON.stringify({
          success: true,
          message: `Rejected ${successCount}/${submission_ids.length} submission(s).`,
          successCount,
          total: submission_ids.length,
          errors: errors.length > 0 ? errors : undefined,
        }),
        { status: 200, headers: CORS_HEADERS }
      );
    }

    return new Response(
      JSON.stringify({ success: false, message: 'Invalid action (supported: APPROVE, REJECT, BATCH_APPROVE, BATCH_REJECT, BATCH_APPROVE_AI).' }),
      { status: 400, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error processing submission review.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
