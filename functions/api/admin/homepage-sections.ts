import { verifyAdminAuth } from '../../services/mission_service';
import { ensureSchemaUpgrades, logAdminAudit } from '../../services/d1_service';
import {
  HOMEPAGE_SECTIONS_REGISTRY,
  HOMEPAGE_SUBSECTIONS_REGISTRY,
  mergeHomepageSectionsConfig,
  validateHomepageSectionsPayload,
} from '../../../src/config/homepageSections';

interface Env {
  DB: D1Database;
  ADMIN_SYNC_SECRET?: string;
  PINE_API_KEY?: string;
  MUSE_API_KEY?: string;
}

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, PUT, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Sync-Key, X-Admin-Key',
  'Content-Type': 'application/json; charset=utf-8',
};

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
};

// GET: Fetch homepage section configuration (Admin only)
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'HOMEPAGE_SECTIONS_READ');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Valid administrator permission required.' }),
        { status: 401, headers: CORS_HEADERS }
      );
    }

    const row = await env.DB
      .prepare("SELECT value, updated_at FROM system_settings WHERE key = 'homepage_sections' LIMIT 1")
      .first<any>();

    let rawSections: any = null;
    if (row && row.value) {
      try {
        rawSections = JSON.parse(row.value);
      } catch {}
    }

    const sections = mergeHomepageSectionsConfig(rawSections);

    return new Response(
      JSON.stringify({
        success: true,
        registry: HOMEPAGE_SECTIONS_REGISTRY,
        subsectionsRegistry: HOMEPAGE_SUBSECTIONS_REGISTRY,
        sections,
        updated_at: row?.updated_at || null,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error while loading homepage configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

// PUT: Save homepage section configuration (Admin only)
export const onRequestPut: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  try {
    await ensureSchemaUpgrades(env.DB);
    const auth = await verifyAdminAuth(request, env as any, 'HOMEPAGE_SECTIONS_MANAGE');
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({ success: false, error: auth.error || 'Administrator permission required to save configuration.' }),
        { status: auth.statusCode || 401, headers: CORS_HEADERS }
      );
    }

    const body = await request.json().catch(() => ({}));
    const validation = validateHomepageSectionsPayload(body);

    if (!validation.valid || !validation.sanitized) {
      return new Response(
        JSON.stringify({ success: false, error: validation.error || 'Invalid configuration data.' }),
        { status: 400, headers: CORS_HEADERS }
      );
    }

    const sanitizedSections = validation.sanitized;
    const jsonValue = JSON.stringify(sanitizedSections);
    const nowIso = new Date().toISOString();

    // Save to system_settings table
    await env.DB
      .prepare(`
        INSERT INTO system_settings (key, value, updated_at)
        VALUES ('homepage_sections', ?, ?)
        ON CONFLICT(key) DO UPDATE SET
          value = excluded.value,
          updated_at = excluded.updated_at
      `)
      .bind(jsonValue, nowIso)
      .run();

    // Write admin audit log
    const disabledCount = sanitizedSections.filter((s) => !s.enabled).length;
    const details = JSON.stringify({
      total_sections: sanitizedSections.length,
      disabled_count: disabledCount,
      disabled_ids: sanitizedSections.filter((s) => !s.enabled).map((s) => s.id),
      order_sequence: sanitizedSections.map((s) => s.id),
      actor: auth.adminName || 'Admin',
    });

    await logAdminAudit(env.DB, {
      actorName: auth.adminName || 'Admin',
      actorEmail: auth.adminEmail || auth.adminId || '',
      action: 'UPDATE_HOMEPAGE_SECTIONS',
      targetId: 'homepage_sections',
      ipAddress: request.headers.get('cf-connecting-ip') || '127.0.0.1',
      details,
    }).catch(() => {});

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Saved homepage layout configuration successfully.',
        sections: sanitizedSections,
        updated_at: nowIso,
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ success: false, error: err?.message || 'System error while saving homepage configuration.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
