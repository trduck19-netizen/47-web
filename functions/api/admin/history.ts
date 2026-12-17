/**
 * Admin Soft-Delete History & Recovery API
 * Route: /api/admin/history
 */

import { listDeletedRecords, restoreSoftDeletedRecord, recordSoftDelete, getActiveTombstonesMap, SoftDeleteRecordType } from '../../services/soft_delete_service';
import { verifyToken, authenticateAdmin } from '../../services/auth_service';
import { computeSha256, hasScope } from '../../services/mission_service';
import { getSettingD1 } from '../../services/d1_service';

interface Env {
  DB: D1Database;
  ADMIN_API_KEY?: string;
  JWT_SECRET?: string;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key, X-Api-Key, x-api-key, X-Requested-With',
};

function constantTimeStringEqual(a: string, b: string): boolean {
  const enc = new TextEncoder();
  const ab = enc.encode(a);
  const bb = enc.encode(b);
  const maxLen = Math.max(ab.length, bb.length, 1);
  let diff = ab.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ab[i] ?? 0) ^ (bb[i] ?? 0);
  }
  return diff === 0;
}

async function isAuthorizedAdmin(request: Request, env: Env): Promise<{ authorized: boolean; actor: string }> {
  const configuredSecret = (env.ADMIN_API_KEY || '').trim();
  const authHeader = request.headers.get('Authorization') || '';
  const syncKeyHeader = (request.headers.get('X-Sync-Key') || '').trim();
  const adminKeyHeader = (request.headers.get('X-Admin-Key') || request.headers.get('x-admin-key') || '').trim();
  const apiKeyHeader = (request.headers.get('X-Api-Key') || request.headers.get('x-api-key') || '').trim();

  // 1. Admin API Key (constant-time compare across X-Sync-Key, X-Admin-Key, X-Api-Key, Bearer)
  if (configuredSecret && configuredSecret.length >= 16) {
    if (syncKeyHeader && constantTimeStringEqual(syncKeyHeader, configuredSecret)) return { authorized: true, actor: 'admin_api' };
    if (adminKeyHeader && constantTimeStringEqual(adminKeyHeader, configuredSecret)) return { authorized: true, actor: 'admin_api' };
    if (apiKeyHeader && constantTimeStringEqual(apiKeyHeader, configuredSecret)) return { authorized: true, actor: 'admin_api' };
    if (authHeader.startsWith('Bearer ') && constantTimeStringEqual(authHeader.replace(/^Bearer\s+/i, '').trim(), configuredSecret)) {
      return { authorized: true, actor: 'admin_api' };
    }
  }

  // 2. Dynamic API Key with HISTORY_FULL or ADMIN_FULL
  const candidateApiKey = (apiKeyHeader || adminKeyHeader || (authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '')).trim();
  if (candidateApiKey && env.DB) {
    try {
      const hash = await computeSha256(candidateApiKey);
      const row: any = await env.DB.prepare(
        'SELECT id, key_name, scope, is_active, expires_at FROM mission_ai_api_keys WHERE api_key_hash = ? AND is_active = 1 LIMIT 1'
      ).bind(hash).first();
      if (row) {
        if (!row.expires_at || new Date(row.expires_at).getTime() > Date.now()) {
          if (hasScope(row.scope, 'HISTORY_FULL') || hasScope(row.scope, 'ADMIN_FULL')) {
            env.DB.prepare("UPDATE mission_ai_api_keys SET last_used_at = datetime('now') WHERE id = ?").bind(row.id).run().catch(() => {});
            return { authorized: true, actor: `api_key:${row.key_name || row.id}` };
          }
        }
      }
    } catch {}
  }

  // 3. Admin Session Token
  const token = authHeader.replace(/^Bearer\s+/i, '').trim();
  if (token && env.DB) {
    const adminAuth = await authenticateAdmin(env.DB, token, {
      JWT_SECRET: env.JWT_SECRET,
      ADMIN_API_KEY: env.ADMIN_API_KEY,
    });
    if (adminAuth.authenticated) {
      return { authorized: true, actor: adminAuth.adminId || 'admin' };
    }
  }

  return { authorized: false, actor: 'anonymous' };
}

export const onRequestOptions: PagesFunction<Env> = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await isAuthorizedAdmin(request, env);
  if (!auth.authorized) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Quyền quản trị viên bắt buộc' }), { status: 401, headers: CORS_HEADERS });
  }

  const url = new URL(request.url);
  const recordType = (url.searchParams.get('type') || 'ALL') as any;
  const limit = parseInt(url.searchParams.get('limit') || '50', 10);
  const offset = parseInt(url.searchParams.get('offset') || '0', 10);
  const includeRestored = url.searchParams.get('include_restored') === 'true';

  if (!env.DB) {
    return new Response(JSON.stringify({ success: false, error: 'Database D1 không khả dụng' }), { status: 503, headers: CORS_HEADERS });
  }

  const result = await listDeletedRecords(env.DB, {
    recordType,
    limit,
    offset,
    includeRestored,
  });

  const tombstones = await getActiveTombstonesMap(env.DB);

  return new Response(JSON.stringify({
    success: true,
    records: result.records,
    total: result.total,
    limit,
    offset,
    tombstonesCount: tombstones.size,
  }), { headers: CORS_HEADERS });
};

export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const auth = await isAuthorizedAdmin(request, env);
  if (!auth.authorized) {
    return new Response(JSON.stringify({ success: false, error: 'Unauthorized: Quyền quản trị viên bắt buộc' }), { status: 401, headers: CORS_HEADERS });
  }

  let body: any = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON payload' }), { status: 400, headers: CORS_HEADERS });
  }

  const action = String(body.action || '').trim();

  // 1. Restore action
  if (action === 'restore') {
    const id = String(body.id || '').trim();
    if (!id) {
      return new Response(JSON.stringify({ success: false, error: 'Thiếu ID của bản ghi cần khôi phục' }), { status: 400, headers: CORS_HEADERS });
    }

    const restoreRes = await restoreSoftDeletedRecord(env.DB, {
      id,
      actor: auth.actor,
      context,
      request,
      env,
    });

    return new Response(JSON.stringify(restoreRes), {
      status: restoreRes.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  }

  // 2. Soft delete action
  if (action === 'soft_delete') {
    const { recordType, recordId, recordSlug, title, deleteReason } = body;
    if (!recordType || !recordId) {
      return new Response(JSON.stringify({ success: false, error: 'Thiếu recordType hoặc recordId' }), { status: 400, headers: CORS_HEADERS });
    }

    if (!env.DB) {
      return new Response(JSON.stringify({ success: false, error: 'D1 Database chưa sẵn sàng' }), { status: 500, headers: CORS_HEADERS });
    }

    // Capture originalData STRICTLY server-side from live DB to prevent caller forgery/injection
    let capturedOriginalData: any = null;
    const cleanId = String(recordId);
    const cleanSlug = recordSlug ? String(recordSlug) : cleanId;

    try {
      if (recordType === 'game') {
        const row = await env.DB.prepare('SELECT * FROM games WHERE id = ? OR slug = ? LIMIT 1').bind(cleanId, cleanSlug).first<any>();
        if (row) {
          capturedOriginalData = row;
        } else {
          const games = (await getSettingD1(env.DB, 'wcg_admin_games_v5', [], true)) || [];
          capturedOriginalData = (games as any[]).find((g: any) => g && (g.id === cleanId || g.slug === cleanSlug));
        }
      } else if (recordType === 'code') {
        capturedOriginalData = await env.DB.prepare('SELECT * FROM codes WHERE id = ? LIMIT 1').bind(cleanId).first<any>();
      } else if (recordType === 'giveaway') {
        const row = await env.DB.prepare('SELECT * FROM giveaways WHERE id = ? LIMIT 1').bind(cleanId).first<any>();
        if (row) {
          capturedOriginalData = row;
        } else {
          const giveaways = (await getSettingD1(env.DB, 'wcg_admin_giveaways_v4', [], true)) || [];
          capturedOriginalData = (giveaways as any[]).find((gw: any) => gw && (gw.id === cleanId || gw.slug === cleanSlug));
        }
      } else if (recordType === 'mission') {
        capturedOriginalData = await env.DB.prepare('SELECT * FROM missions WHERE id = ? LIMIT 1').bind(cleanId).first<any>();
      } else if (recordType === 'news') {
        const newsList = (await getSettingD1(env.DB, 'wcg_news_articles_v1', [], true)) || [];
        capturedOriginalData = (newsList as any[]).find((n: any) => n && (n.id === cleanId || n.slug === cleanSlug));
      } else if (recordType === 'pending_game') {
        const pending = (await getSettingD1(env.DB, 'wcg_crawler_pending_games_v1', [], true)) || [];
        capturedOriginalData = (pending as any[]).find((p: any) => p && (p.id === cleanId || p.slug === cleanSlug));
      } else if (recordType === 'upcoming_game') {
        const upcoming = (await getSettingD1(env.DB, 'wcg_admin_upcoming_games_v1', [], true)) || [];
        capturedOriginalData = (upcoming as any[]).find((u: any) => u && (u.id === cleanId || u.slug === cleanSlug));
      } else if (recordType === 'utility') {
        const row = await env.DB.prepare('SELECT * FROM utilities WHERE id = ? OR game_slug = ? LIMIT 1').bind(cleanId, cleanSlug).first<any>();
        if (row) {
          capturedOriginalData = row;
        } else {
          const utilities = (await getSettingD1(env.DB, 'wcg_admin_utilities_v4', [], true)) || [];
          capturedOriginalData = (utilities as any[]).find((ut: any) => ut && (ut.id === cleanId || ut.slug === cleanSlug || ut.game_slug === cleanSlug));
        }
      }
    } catch (err: any) {
      console.warn('[History SoftDelete] Error fetching original data from D1:', err?.message);
    }

    // Fail closed: Never allow soft deleting if record does not exist in D1/live storage
    if (!capturedOriginalData) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Không tìm thấy bản ghi ${recordType} "${cleanId}" trong hệ thống. Thao tác bị từ chối để chống giả mạo dữ liệu.`,
        }),
        { status: 404, headers: CORS_HEADERS }
      );
    }

    const delRes = await recordSoftDelete(env.DB, {
      recordType: recordType as SoftDeleteRecordType,
      recordId: String(recordId),
      recordSlug: recordSlug ? String(recordSlug) : null,
      title: title ? String(title) : null,
      actor: auth.actor,
      deleteReason,
      originalData: capturedOriginalData,
      context,
      request,
      env,
    });

    return new Response(JSON.stringify(delRes), {
      status: delRes.success ? 200 : 400,
      headers: CORS_HEADERS,
    });
  }

  return new Response(JSON.stringify({ success: false, error: `Hành động "${action}" không được hỗ trợ` }), { status: 400, headers: CORS_HEADERS });
};
