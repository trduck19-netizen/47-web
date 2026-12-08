import { CORS_HEADERS, Env, verifyAdminAuth, verifyAiKeyAuth } from '../../services/mission_service';

export const PLATFORM_LEAD_ID_ALLOW_METHODS = 'PATCH, PUT, DELETE, OPTIONS';
export const PLATFORM_LEAD_STATUSES = ['NEW', 'CONTACTED', 'QUALIFIED', 'CLOSED_WON', 'CANCELLED'] as const;
const PLATFORM_LEAD_NOTE_MAX = 2000;

function json(status: number, payload: Record<string, unknown>): Response {
  return new Response(JSON.stringify(payload), { status, headers: CORS_HEADERS });
}

/** Returns the actor label when authorized (admin session or PLATFORM_LEADS_FULL AI key), otherwise null. */
async function authorizeLeadAdmin(request: Request, env: Env): Promise<string | null> {
  const adminCheck = await verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL');
  if (adminCheck.authorized) return String(adminCheck.adminName || adminCheck.adminId || 'Admin');
  const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'PLATFORM_LEADS_FULL');
  return aiCheck.authorized
    ? `AI_KEY:${String(aiCheck.keyRecord?.key_prefix || aiCheck.keyRecord?.key_name || 'unknown').slice(0, 40)}`
    : null;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, Allow: PLATFORM_LEAD_ID_ALLOW_METHODS } });
};

/** Method dispatcher: supports PATCH, PUT, DELETE, OPTIONS; returns 405 + Allow for all other methods. */
export const onRequest: PagesFunction<Env> = async (context) => {
  const m = String(context.request?.method || '').toUpperCase();
  if (m === 'OPTIONS') return onRequestOptions(context as any);
  if (m === 'PATCH' || m === 'PUT') return onRequestPatch(context);
  if (m === 'DELETE') return onRequestDelete(context);
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }),
    { status: 405, headers: { ...CORS_HEADERS, Allow: PLATFORM_LEAD_ID_ALLOW_METHODS } }
  );
};

/**
 * PATCH /api/platform-leads/:id
 * Cập nhật trạng thái xử lý khách hàng tiềm năng
 * - status whitelist NEW / CONTACTED / QUALIFIED / CLOSED_WON / CANCELLED (else 400 INVALID_STATUS)
 * - 404 LEAD_NOT_FOUND when no row matches id / lead_code
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = String(params.id || '').trim();

  try {
    if (!env.DB) {
      return json(500, { success: false, message: 'D1 Database chưa được cấu hình.' });
    }

    if (!(await authorizeLeadAdmin(request, env))) {
      return json(403, { success: false, code: 'FORBIDDEN', message: 'Quyền truy cập bị từ chối.' });
    }

    const parsed: any = await request.json().catch(() => null);
    const body: any = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const { status, note } = body;

    const updates: string[] = [];
    const bindParams: any[] = [];

    if (status !== undefined && status !== null && status !== '') {
      const normalizedStatus = String(status).trim().toUpperCase();
      if (!(PLATFORM_LEAD_STATUSES as readonly string[]).includes(normalizedStatus)) {
        return json(400, {
          success: false,
          code: 'INVALID_STATUS',
          message: 'Trạng thái khách hàng không hợp lệ.',
          allowed: PLATFORM_LEAD_STATUSES,
        });
      }
      updates.push('status = ?');
      bindParams.push(normalizedStatus);
    }

    if (note !== undefined) {
      if (note !== null && typeof note !== 'string') {
        return json(400, { success: false, code: 'INVALID_FIELD_TYPE', message: 'Trường note phải là chuỗi văn bản.', field: 'note' });
      }
      if (typeof note === 'string' && note.length > PLATFORM_LEAD_NOTE_MAX) {
        return json(400, {
          success: false,
          code: 'FIELD_TOO_LONG',
          message: `Trường note vượt quá ${PLATFORM_LEAD_NOTE_MAX} ký tự.`,
          field: 'note',
          max: PLATFORM_LEAD_NOTE_MAX,
        });
      }
      updates.push('note = ?');
      bindParams.push(note);
    }

    if (updates.length === 0) {
      return json(400, { success: false, code: 'NO_UPDATES', message: 'Không có dữ liệu cập nhật.' });
    }

    bindParams.push(id, id);
    const result = await env.DB.prepare(`
      UPDATE platform_leads
      SET ${updates.join(', ')}
      WHERE id = ? OR lead_code = ?
    `).bind(...bindParams).run();

    if (Number(result?.meta?.changes ?? 0) === 0) {
      return json(404, { success: false, code: 'LEAD_NOT_FOUND', message: 'Không tìm thấy khách hàng tiềm năng.' });
    }

    return json(200, { success: true, message: 'Cập nhật trạng thái khách hàng thành công!' });
  } catch (error: any) {
    return json(500, { success: false, message: error?.message || 'Lỗi cập nhật khách hàng.' });
  }
};

/**
 * DELETE /api/platform-leads/:id (PLATFORM_LEADS_FULL admin session or AI key)
 * 200 { success: true } | 403 FORBIDDEN | 404 LEAD_NOT_FOUND
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, params, env } = context;
  const id = String(params.id || '').trim();

  try {
    if (!env.DB) {
      return json(500, { success: false, message: 'D1 Database chưa được cấu hình.' });
    }

    const actorName = await authorizeLeadAdmin(request, env);
    if (!actorName) {
      return json(403, { success: false, code: 'FORBIDDEN', message: 'Quyền truy cập bị từ chối.' });
    }

    if (!id) {
      return json(404, { success: false, code: 'LEAD_NOT_FOUND', message: 'Không tìm thấy khách hàng tiềm năng.' });
    }

    const existing = await env.DB.prepare(
      'SELECT id, lead_code, status FROM platform_leads WHERE id = ? OR lead_code = ? LIMIT 1'
    )
      .bind(id, id)
      .first<{ id: string; lead_code: string; status: string }>();
    if (!existing) {
      return json(404, { success: false, code: 'LEAD_NOT_FOUND', message: 'Không tìm thấy khách hàng tiềm năng.' });
    }

    const auditId = `sec_${Date.now()}_${crypto.randomUUID().slice(0, 8)}`;
    try {
      // Guard (row exists) -> DELETE -> audit row -> post-guard (row gone), all in one atomic D1 batch
      await env.DB.batch([
        env.DB.prepare(
          `SELECT CASE WHEN EXISTS (SELECT 1 FROM platform_leads WHERE id = ?) THEN 1 ELSE json('{"bad_invariant') END`
        ).bind(existing.id),
        env.DB.prepare('DELETE FROM platform_leads WHERE id = ?').bind(existing.id),
        env.DB.prepare(
          `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
           VALUES (?, ?, '', 'PLATFORM_LEAD_DELETE', ?, 'WARN', ?, datetime('now'))`
        ).bind(
          auditId,
          actorName.slice(0, 120),
          existing.id,
          JSON.stringify({ lead_code: existing.lead_code, status_before: existing.status })
        ),
        env.DB.prepare(
          `SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM platform_leads WHERE id = ?) THEN 1 ELSE json('{"bad_invariant') END`
        ).bind(existing.id),
      ]);
    } catch (batchErr: any) {
      const msg = String(batchErr?.message || batchErr || '');
      if (/json|malformed|bad_invariant/i.test(msg)) {
        return json(404, { success: false, code: 'LEAD_NOT_FOUND', message: 'Không tìm thấy khách hàng tiềm năng.' });
      }
      throw batchErr;
    }

    return json(200, { success: true, message: 'Đã xóa khách hàng tiềm năng.' });
  } catch (error: any) {
    return json(500, { success: false, message: error?.message || 'Lỗi xóa khách hàng.' });
  }
};
