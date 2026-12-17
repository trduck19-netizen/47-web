import { ensureMarketplaceSchema, logAdminAudit } from '../../../services/d1_service';
import { verifyAdminAuth, verifyAiKeyAuth } from '../../../services/mission_service';
import { bumpCatalogEpoch } from '../../../services/cache_service';

interface Env {
  DB: D1Database;
  JWT_SECRET?: string;
  ADMIN_API_KEY?: string;
  ADMIN_SYNC_SECRET?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

async function requireAdmin(request: Request, env: Env): Promise<{ ok: boolean; actor: string }> {
  const adminCheck = await verifyAdminAuth(request, env, 'ADMIN_SELLER_VOUCHERS_MANAGE');
  if (adminCheck.authorized) {
    return {
      ok: true,
      actor: adminCheck.adminName || adminCheck.adminId || 'admin',
    };
  }
  const aiCheck = await verifyAiKeyAuth(request, env.DB, env, 'ADMIN_SELLER_VOUCHERS_MANAGE');
  if (aiCheck.authorized) {
    return {
      ok: true,
      actor: aiCheck.keyRecord?.key_name || 'api_key',
    };
  }
  return { ok: false, actor: '' };
}

/**
 * PATCH /api/admin/seller-vouchers/:id
 * Actions: APPROVE | APPROVE_AND_FEATURE | TOGGLE_FEATURE | REJECT | SUSPEND
 */
export const onRequestPatch: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await requireAdmin(request, env);
    if (!auth.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const voucherId = String(params.id || '').trim();
    const existing = await env.DB
      .prepare('SELECT * FROM seller_vouchers WHERE id = ? LIMIT 1')
      .bind(voucherId)
      .first<any>();

    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, error: 'Seller voucher not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const body: any = await request.json().catch(() => ({}));
    const action = String(body.action || '').toUpperCase().trim();
    const adminNote = body.admin_note !== undefined ? String(body.admin_note).trim().slice(0, 240) : existing.admin_note;
    const nowIso = new Date().toISOString();

    let nextAdminStatus = String(existing.admin_status || 'PENDING').toUpperCase();
    let nextFeatured = Number(existing.is_featured_on_mall || 0);
    let nextActive = Number(existing.is_active || 1);
    let msg = 'Updated seller voucher status.';

    if (action === 'APPROVE') {
      nextAdminStatus = 'APPROVED';
      nextActive = 1;
      msg = `Approved voucher "${existing.code}" for store use.`;
    } else if (action === 'APPROVE_AND_FEATURE') {
      nextAdminStatus = 'APPROVED';
      nextActive = 1;
      nextFeatured = 1;
      msg = `Approved & featured voucher "${existing.code}" in Platform Voucher Hub.`;
    } else if (action === 'TOGGLE_FEATURE') {
      if (nextAdminStatus !== 'APPROVED') {
        return new Response(
          JSON.stringify({ success: false, error: 'Only APPROVED vouchers can be featured on the Homepage.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextFeatured = nextFeatured ? 0 : 1;
      msg = nextFeatured ? `Featured voucher "${existing.code}".` : `Unfeatured voucher "${existing.code}".`;
    } else if (action === 'REJECT') {
      if (!adminNote || adminNote.length < 3) {
        return new Response(
          JSON.stringify({ success: false, error: 'Please enter a rejection reason (>= 3 characters) so the seller can revise.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAdminStatus = 'REJECTED';
      nextFeatured = 0;
      nextActive = 0;
      msg = `Rejected voucher "${existing.code}".`;
    } else if (action === 'SUSPEND') {
      if (!adminNote || adminNote.length < 3) {
        return new Response(
          JSON.stringify({ success: false, error: 'Please enter a reason for suspending the violating voucher.' }),
          { status: 400, headers: CORS_HEADERS }
        );
      }
      nextAdminStatus = 'SUSPENDED';
      nextFeatured = 0;
      nextActive = 0;
      msg = `Suspended violating voucher "${existing.code}".`;
    } else {
      return new Response(
        JSON.stringify({ success: false, error: 'Invalid moderation action.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    await env.DB
      .prepare(`
        UPDATE seller_vouchers
        SET admin_status = ?,
            admin_note = ?,
            is_featured_on_mall = ?,
            is_active = ?,
            reviewed_at = ?,
            reviewed_by = ?,
            updated_at = ?
        WHERE id = ?
      `)
      .bind(nextAdminStatus, adminNote || null, nextFeatured, nextActive, nowIso, auth.actor, nowIso, voucherId)
      .run();

    await bumpCatalogEpoch(env.DB).catch(() => {});
    await logAdminAudit(env.DB, {
      actorName: auth.actor,
      action: `ADMIN_SELLER_VOUCHER_${action}`,
      targetId: voucherId,
      details: {
        code: existing.code,
        seller_id: existing.seller_id,
        admin_status: nextAdminStatus,
        is_featured_on_mall: nextFeatured,
        admin_note: adminNote || null,
      },
    }).catch(() => {});

    const updated = await env.DB.prepare('SELECT * FROM seller_vouchers WHERE id = ? LIMIT 1').bind(voucherId).first<any>();

    return new Response(
      JSON.stringify({ success: true, message: msg, voucher: updated }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to moderate seller voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/**
 * DELETE /api/admin/seller-vouchers/:id
 */
export const onRequestDelete: PagesFunction<Env> = async (context) => {
  const { request, env, params } = context;
  try {
    await ensureMarketplaceSchema(env.DB);
    const auth = await requireAdmin(request, env);
    if (!auth.ok) {
      return new Response(
        JSON.stringify({ success: false, error: 'Access denied.' }),
        { status: 403, headers: CORS_HEADERS }
      );
    }

    const voucherId = String(params.id || '').trim();
    const existing = await env.DB.prepare('SELECT id, code, seller_id FROM seller_vouchers WHERE id = ? LIMIT 1')
      .bind(voucherId)
      .first<any>();
    if (!existing) {
      return new Response(
        JSON.stringify({ success: false, error: 'Seller voucher not found.' }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const redRef = await env.DB
      .prepare('SELECT COUNT(*) AS cnt FROM seller_voucher_redemptions WHERE voucher_id = ?')
      .bind(voucherId)
      .first<{ cnt?: number }>()
      .catch(() => ({ cnt: 0 }));

    let softDeleted = false;
    if (Number(redRef?.cnt || 0) > 0) {
      softDeleted = true;
      await env.DB
        .prepare("UPDATE seller_vouchers SET admin_status = 'SUSPENDED', is_active = 0, is_featured_on_mall = 0, updated_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), voucherId)
        .run();
    } else {
      await env.DB.prepare('DELETE FROM seller_vouchers WHERE id = ?').bind(voucherId).run();
    }

    await bumpCatalogEpoch(env.DB).catch(() => {});
    await logAdminAudit(env.DB, {
      actorName: auth.actor,
      action: 'ADMIN_SELLER_VOUCHER_DELETE',
      targetId: voucherId,
      details: { code: existing.code, seller_id: existing.seller_id, softDeleted },
    }).catch(() => {});

    return new Response(
      JSON.stringify({ success: true, softDeleted, message: softDeleted ? 'Permanently disabled voucher (history preserved).' : 'Deleted seller voucher.' }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'Failed to delete seller voucher.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
