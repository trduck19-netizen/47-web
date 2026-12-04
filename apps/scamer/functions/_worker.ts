/**
 * Scamer Edge Worker — Centralized Cloudflare Pages Functions Router
 * - Serves all Public, Partner v1, Telegram Bot, Cron, and Admin APIs
 * - Injects X-Build-Id / X-Build-Time on all API responses
 * - Selective D1 projections (zero PII leakage of reporter_contact)
 * - Fail-closed authentication, rate-limiting, Turnstile & SSRF protections
 */

import type { ScamerEnv } from './env';
import { OFFICIAL_VIETQR_BANKS } from './data/vietqr_banks_official';
import {
  computePepperFingerprint,
  isPepperSaltConfigured,
  randomHex,
  ScamerConfigError,
  type PiiDisplayMode,
} from './services/normalizer_service';
import {
  getBrandConfig,
  getDisplayPiiMode,
  saveBrandConfig,
  setDisplayPiiMode,
} from './services/settings_service';
import { enforceDualAxisRateLimit, getClientIp } from './services/rate_limit_service';
import {
  authenticateAdminRequest,
  hashPasswordPbkdf2,
  signAdminJwt,
  verifyCronSecret,
  verifyPasswordPbkdf2,
  verifyTurnstileStrict,
} from './services/auth_service';
import {
  ALL_SCAMER_API_SCOPES,
  createScamerApiKey,
  hasScamerScope,
  sanitizeScopes,
  verifyScamerApiKey,
  type ScamerApiScope,
} from './services/api_key_service';
import {
  buildAiAgentSystemPrompt,
  buildScamerOpenApiSpec,
  SCAMER_SCOPE_ENDPOINT_MATRIX,
} from './services/openapi_spec';
import { listAuditLogs, writeAuditLog } from './services/audit_service';
import {
  batchImportReports,
  formatIdentifierForPublic,
  getPublicReportDetail,
  listPublicReports,
  moderateReport,
  recomputeIdentifierMetrics,
  resolveDispute,
  submitDispute,
  upsertNormalizedReport,
  type ReportSourceKey,
} from './services/report_service';
import { lookupIdentifier } from './services/lookup_service';
import {
  getPublicTrustedAdminDetail,
  listPublicTrustedAdmins,
  upsertTrustedAdmin,
} from './services/gdv_service';
import { listPublicWarnings, upsertWarningArticle } from './services/warnings_service';
import {
  handleTelegramWebhookUpdate,
  isTelegramConfigured,
  verifyTelegramWebhookSecret,
} from './services/telegram_bot_service';
import {
  deleteCustomSource,
  previewDraftSourceConfig,
  probeSourceAvailability,
  runAllEnabledConnectors,
  runSourceSync,
  syncExternalDraftWarnings,
  syncExternalGdvsFromSource,
  upsertCrawlSource,
} from './services/connectors/registry';
import {
  autoDetectSourceConfig,
  parseSmartPasteText,
} from './services/connectors/generic_extractors';

function getBuildId(): string {
  return typeof __BUILD_ID__ !== 'undefined' && __BUILD_ID__ ? __BUILD_ID__ : 'dev';
}

function getBuildTime(): string {
  return typeof __BUILD_TIME__ !== 'undefined' && __BUILD_TIME__ ? __BUILD_TIME__ : new Date().toISOString();
}

function jsonResp(
  data: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Build-Id': getBuildId(),
      'X-Build-Time': getBuildTime(),
      'X-Content-Type-Options': 'nosniff',
      ...extraHeaders,
    },
  });
}

async function readJsonBody<T = any>(request: Request): Promise<T | null> {
  try {
    return (await request.json()) as T;
  } catch {
    return null;
  }
}

function parseBoolEnv(val?: string): boolean {
  const s = String(val || '').trim().toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
}

async function handlePublicBootstrap(env: ScamerEnv): Promise<Response> {
  const [brand, piiMode, counts, sources, topIds, recentIds, latestReports, featuredGdv, warnings] = await Promise.all([
    getBrandConfig(env.DB),
    getDisplayPiiMode(env.DB),
    env.DB.prepare(
      `SELECT
         (SELECT COUNT(*) FROM scamer_identifiers WHERE risk_status != 'CLEARED' AND report_count > 0) AS total_identifiers,
         (SELECT COUNT(*) FROM scamer_reports WHERE status = 'APPROVED') AS total_reports,
         (SELECT COUNT(*) FROM scamer_trusted_admins WHERE status = 'ACTIVE') AS total_gdv,
         (SELECT COALESCE(SUM(total_lookups), 0) FROM scamer_lookup_stats) AS total_lookups`
    ).first<any>(),
    env.DB.prepare(
      `SELECT source_key, display_name, display_name_en, base_url, adapter_type, sync_mode,
              is_builtin, is_archived, last_status, last_success_at, total_imported
       FROM scamer_sources ORDER BY is_builtin DESC, source_key ASC`
    ).all<any>(),
    env.DB.prepare(
      `SELECT id, id_type, bank_bin, bank_short_name, display_value, masked_value,
              risk_status, risk_score, report_count, source_count, sources_json, total_loss_vnd, last_reported_at
       FROM scamer_identifiers
       WHERE risk_status != 'CLEARED' AND report_count > 0 AND id_type != 'NAME_ALIAS'
       ORDER BY report_count DESC, source_count DESC, risk_score DESC, datetime(last_reported_at) DESC
       LIMIT 10`
    ).all<any>(),
    env.DB.prepare(
      `SELECT i.id, i.id_type, i.bank_bin, i.bank_short_name, i.display_value, i.masked_value,
              i.risk_status, i.risk_score, i.report_count, i.source_count, i.sources_json,
              i.total_loss_vnd, i.last_reported_at, i.updated_at,
              (
                SELECT r.slug
                FROM scamer_report_identifiers ri
                INNER JOIN scamer_reports r ON r.id = ri.report_id
                WHERE ri.identifier_id = i.id AND r.status = 'APPROVED'
                ORDER BY datetime(r.reported_at) DESC, datetime(r.updated_at) DESC, r.rowid DESC
                LIMIT 1
              ) AS latest_report_slug,
              (
                SELECT r.source_url
                FROM scamer_report_identifiers ri
                INNER JOIN scamer_reports r ON r.id = ri.report_id
                WHERE ri.identifier_id = i.id AND r.status = 'APPROVED' AND r.source_url IS NOT NULL
                ORDER BY datetime(r.reported_at) DESC, datetime(r.updated_at) DESC, r.rowid DESC
                LIMIT 1
              ) AS latest_source_url
       FROM scamer_identifiers i
       WHERE i.risk_status != 'CLEARED' AND i.report_count > 0 AND i.id_type != 'NAME_ALIAS'
       ORDER BY datetime(i.last_reported_at) DESC, datetime(i.updated_at) DESC, i.rowid DESC
       LIMIT 12`
    ).all<any>(),
    listPublicReports(env.DB, { limit: 12, page: 1 }),
    listPublicTrustedAdmins(env.DB, { limit: 6, page: 1 }),
    listPublicWarnings(env.DB, { limit: 6 }),
  ]);

  return jsonResp(
    {
      ok: true,
      brand,
      pii_mode: piiMode,
      turnstile: {
        report_enabled: parseBoolEnv(env.PUBLIC_REPORT_TURNSTILE_ENABLED),
        site_key: env.TURNSTILE_SITE_KEY || '',
      },
      stats: {
        total_identifiers: Number(counts?.total_identifiers || 0),
        total_reports: Number(counts?.total_reports || 0),
        total_gdv: Number(counts?.total_gdv || 0),
        total_lookups: Number(counts?.total_lookups || 0),
      },
      sources: sources.results || [],
      top_scammers: (topIds.results || []).map((row: any) => formatIdentifierForPublic(row, piiMode, false)),
      recent_identifiers: (recentIds.results || []).map((row: any) => ({
        ...formatIdentifierForPublic(row, piiMode, false),
        latest_report_slug: row.latest_report_slug || null,
        latest_source_url: row.latest_source_url || null,
        updated_at: row.updated_at || row.last_reported_at,
      })),
      latest_reports: latestReports.items,
      featured_gdv: featuredGdv.items,
      warnings,
      banks: OFFICIAL_VIETQR_BANKS.map((b) => ({ bin: b.bin, code: b.code, shortName: b.shortName, name: b.name })),
    },
    200,
    { 'Cache-Control': 'public, max-age=20, stale-while-revalidate=40' }
  );
}

async function handleEvidenceImage(env: ScamerEnv, imgId: string): Promise<Response> {
  const row = await env.DB.prepare(
    `SELECT e.mime_type, e.image_base64
     FROM scamer_evidence_images e
     INNER JOIN scamer_reports r ON r.id = e.report_id
     WHERE e.id = ? AND r.status = 'APPROVED'`
  )
    .bind(imgId)
    .first<{ mime_type: string; image_base64: string }>();

  if (!row) {
    return new Response('Not Found', { status: 404 });
  }
  const bin = atob(row.image_base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': row.mime_type || 'image/webp',
      'Cache-Control': 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    },
  });
}

async function requireAdmin(
  request: Request,
  env: ScamerEnv,
  scope?: ScamerApiScope
): Promise<
  | { ok: true; auth: Awaited<ReturnType<typeof authenticateAdminRequest>> }
  | { ok: false; response: Response }
> {
  const auth = await authenticateAdminRequest(request, env, scope);
  if (!auth.authorized) {
    return {
      ok: false,
      response: jsonResp({ ok: false, error: auth.error || 'UNAUTHORIZED' }, auth.statusCode || 401),
    };
  }
  return { ok: true, auth };
}

export async function handleApiRequest(request: Request, env: ScamerEnv): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const method = request.method.toUpperCase();
  const clientIp = getClientIp(request);

  try {
    // 1. Health & Meta
    if (pathname === '/api/health' && method === 'GET') {
      const [fp, dbTest] = await Promise.all([
        computePepperFingerprint(env),
        env.DB.prepare('SELECT 1 AS ok').first<{ ok: number }>().catch(() => null),
      ]);
      return jsonResp({
        ok: Boolean(dbTest?.ok === 1),
        service: 'scamer-pages-worker',
        build_id: getBuildId(),
        build_time: getBuildTime(),
        pepper_configured: isPepperSaltConfigured(env),
        pepper_fingerprint: fp,
        telegram_configured: isTelegramConfigured(env),
      });
    }

    if (pathname === '/api/bootstrap' && method === 'GET') {
      return await handlePublicBootstrap(env);
    }

    if (pathname === '/api/banks' && method === 'GET') {
      return jsonResp(
        {
          ok: true,
          banks: OFFICIAL_VIETQR_BANKS.map((b) => ({ bin: b.bin, code: b.code, shortName: b.shortName, name: b.name })),
        },
        200,
        { 'Cache-Control': 'public, max-age=86400' }
      );
    }

    // 2. Evidence Image Streaming
    if (pathname.startsWith('/api/evidence/') && method === 'GET') {
      const id = decodeURIComponent(pathname.slice('/api/evidence/'.length));
      return await handleEvidenceImage(env, id);
    }

    // 3. Public Lookup
    if (pathname === '/api/lookup' && (method === 'GET' || method === 'POST')) {
      const rl = await enforceDualAxisRateLimit(env.DB, {
        endpoint: 'public_lookup',
        ip: clientIp,
        maxIpAttempts: 90,
        windowMs: 60_000,
        lockMs: 60_000,
      });
      if (!rl.allowed) {
        return jsonResp({ ok: false, error: rl.code, retry_after_sec: rl.retryAfterSec }, rl.httpStatus);
      }

      let q = '';
      let idType: any = null;
      let bankHint: any = null;
      let isQrScan = false;
      if (method === 'GET') {
        q = url.searchParams.get('q') || '';
        idType = url.searchParams.get('type') || null;
        bankHint = url.searchParams.get('bank') || null;
        isQrScan = url.searchParams.get('qr') === '1';
      } else {
        const body = await readJsonBody(request);
        q = String(body?.q || body?.query || '');
        idType = body?.type || body?.idType || null;
        bankHint = body?.bank || body?.bankHint || null;
        isQrScan = Boolean(body?.isQrScan);
      }
      const res = await lookupIdentifier(env, q, { idType, bankHint, isQrScan });
      return jsonResp(res, res.ok ? 200 : 400);
    }

    // 4. Public Reports List, Track, Detail, Submit
    if (pathname === '/api/reports' && method === 'GET') {
      const data = await listPublicReports(env.DB, {
        source: url.searchParams.get('source') || undefined,
        category: url.searchParams.get('category') || undefined,
        sort: (url.searchParams.get('sort') as any) || 'latest',
        page: Number(url.searchParams.get('page') || 1),
        limit: Number(url.searchParams.get('limit') || 18),
      });
      return jsonResp({ ok: true, ...data }, 200, { 'Cache-Control': 'public, max-age=15' });
    }

    if (pathname === '/api/reports' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);

      const rl = await enforceDualAxisRateLimit(env.DB, {
        endpoint: 'submit_report',
        ip: clientIp,
        accountKey: body.reporterContact || null,
        maxIpAttempts: 8,
        maxAccountAttempts: 5,
        windowMs: 15 * 60_000,
        lockMs: 15 * 60_000,
      });
      if (!rl.allowed) {
        return jsonResp({ ok: false, error: rl.code, retry_after_sec: rl.retryAfterSec }, rl.httpStatus);
      }

      const ts = await verifyTurnstileStrict(
        env,
        body.turnstileToken,
        clientIp,
        parseBoolEnv(env.PUBLIC_REPORT_TURNSTILE_ENABLED)
      );
      if (!ts.ok) {
        return jsonResp({ ok: false, error: ts.error }, ts.statusCode || 400);
      }

      if (!body.legalConfirmed) {
        return jsonResp({ ok: false, error: 'LEGAL_CONFIRMATION_REQUIRED' }, 400);
      }

      const res = await upsertNormalizedReport(env, {
        sourceKey: 'SCAMER_COMMUNITY',
        category: body.category || 'BANK_SCAM',
        title: String(body.title || ''),
        accusedName: body.accusedName || null,
        amountVnd: Number(body.amountVnd || 0),
        incidentDate: body.incidentDate || null,
        description: String(body.description || ''),
        status: 'PENDING',
        reporterName: body.reporterName || null,
        reporterContact: body.reporterContact || null,
        identifiers: Array.isArray(body.identifiers) ? body.identifiers : [],
        evidenceImages: Array.isArray(body.evidenceImages) ? body.evidenceImages : [],
      });

      return jsonResp({ ok: true, ...res }, 201);
    }

    if (pathname.startsWith('/api/reports/track/') && method === 'GET') {
      const code = decodeURIComponent(pathname.slice('/api/reports/track/'.length)).trim().toUpperCase();
      const row = await env.DB.prepare(
        `SELECT tracking_code, slug, category, title, status, moderator_note, created_at, updated_at
         FROM scamer_reports WHERE tracking_code = ?`
      )
        .bind(code)
        .first<any>();
      if (!row) return jsonResp({ ok: false, error: 'TRACKING_CODE_NOT_FOUND' }, 404);
      return jsonResp({ ok: true, report: row });
    }

    if (pathname.startsWith('/api/reports/') && method === 'GET') {
      const slug = decodeURIComponent(pathname.slice('/api/reports/'.length));
      const detail = await getPublicReportDetail(env.DB, slug);
      if (!detail) return jsonResp({ ok: false, error: 'REPORT_NOT_FOUND' }, 404);
      return jsonResp({ ok: true, ...detail });
    }

    // 5. Public Trusted GDV / Insurance Fund
    if ((pathname === '/api/gdv' || pathname === '/api/trusted-admins') && method === 'GET') {
      const data = await listPublicTrustedAdmins(env.DB, {
        category: url.searchParams.get('category') || undefined,
        originType: url.searchParams.get('origin') || undefined,
        search: url.searchParams.get('q') || undefined,
        page: Number(url.searchParams.get('page') || 1),
        limit: Number(url.searchParams.get('limit') || 24),
      });
      return jsonResp({ ok: true, ...data }, 200, { 'Cache-Control': 'public, max-age=30' });
    }

    if (pathname.startsWith('/api/gdv/') && method === 'GET') {
      const slug = decodeURIComponent(pathname.slice('/api/gdv/'.length));
      const gdv = await getPublicTrustedAdminDetail(env.DB, slug);
      if (!gdv || gdv.status !== 'ACTIVE') return jsonResp({ ok: false, error: 'GDV_NOT_FOUND' }, 404);
      return jsonResp({ ok: true, gdv });
    }

    // 6. Public Warnings & Guides
    if (pathname === '/api/warnings' && method === 'GET') {
      const items = await listPublicWarnings(env.DB, {
        category: url.searchParams.get('category') || undefined,
        limit: Number(url.searchParams.get('limit') || 20),
      });
      return jsonResp({ ok: true, items }, 200, { 'Cache-Control': 'public, max-age=60' });
    }

    // 7. Public Dispute / Takedown Request
    if (pathname === '/api/disputes' && method === 'POST') {
      const body = await readJsonBody(request);
      if (!body || !body.claimantName || !body.claimantContact || !body.reason) {
        return jsonResp({ ok: false, error: 'MISSING_REQUIRED_FIELDS' }, 400);
      }
      const rl = await enforceDualAxisRateLimit(env.DB, {
        endpoint: 'submit_dispute',
        ip: clientIp,
        accountKey: body.claimantContact,
        maxIpAttempts: 5,
        maxAccountAttempts: 3,
        windowMs: 30 * 60_000,
        lockMs: 30 * 60_000,
      });
      if (!rl.allowed) {
        return jsonResp({ ok: false, error: rl.code, retry_after_sec: rl.retryAfterSec }, rl.httpStatus);
      }
      const res = await submitDispute(env.DB, {
        reportId: body.reportId || null,
        identifierId: body.identifierId || null,
        claimantName: body.claimantName,
        claimantContact: body.claimantContact,
        reason: body.reason,
        evidenceLinks: Array.isArray(body.evidenceLinks) ? body.evidenceLinks : [],
      });
      return jsonResp({ ok: true, ...res }, 201);
    }

    // 8. Public OpenAPI 3.1 Spec & External AI Agent Operations Guide (CORS-open, zero auth required to discover schema)
    if ((pathname === '/api/openapi.json' || pathname === '/api/v1/openapi.json') && (method === 'GET' || method === 'OPTIONS')) {
      if (method === 'OPTIONS') {
        return new Response(null, {
          status: 204,
          headers: {
            'Access-Control-Allow-Origin': '*',
            'Access-Control-Allow-Methods': 'GET, OPTIONS',
            'Access-Control-Allow-Headers': 'Authorization, Content-Type',
          },
        });
      }
      return jsonResp(buildScamerOpenApiSpec(url.origin), 200, {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'public, max-age=300',
      });
    }

    if ((pathname === '/api/ai-prompt.txt' || pathname === '/api/v1/ai-prompt.txt') && method === 'GET') {
      const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'vi';
      return new Response(buildAiAgentSystemPrompt(url.origin, lang), {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Access-Control-Allow-Origin': '*',
          'Cache-Control': 'public, max-age=300',
          'X-Build-Id': getBuildId(),
        },
      });
    }

    // 8b. Partner / Public Scoped API v1 (`Authorization: Bearer scm_live_...`)
    if (pathname.startsWith('/api/v1/')) {
      const authHeader = String(request.headers.get('authorization') || '');
      const token = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
      const keyRes = await verifyScamerApiKey(env.DB, token);
      if (!keyRes.valid || !keyRes.scopes) {
        return jsonResp({ ok: false, error: 'INVALID_API_KEY' }, 401);
      }
      const rl = await enforceDualAxisRateLimit(env.DB, {
        endpoint: 'api_v1',
        ip: clientIp,
        accountKey: keyRes.keyId,
        maxIpAttempts: keyRes.rateLimitPerMin || 120,
        maxAccountAttempts: keyRes.rateLimitPerMin || 120,
        windowMs: 60_000,
        lockMs: 60_000,
      });
      if (!rl.allowed) {
        return jsonResp({ ok: false, error: rl.code, retry_after_sec: rl.retryAfterSec }, rl.httpStatus);
      }

      if (pathname === '/api/v1/lookup' && method === 'GET') {
        if (!hasScamerScope(keyRes.scopes, 'LOOKUP_READ')) {
          return jsonResp({ ok: false, error: 'INSUFFICIENT_API_SCOPE' }, 403);
        }
        const q = url.searchParams.get('q') || '';
        const res = await lookupIdentifier(env, q, {
          idType: (url.searchParams.get('type') as any) || null,
          bankHint: url.searchParams.get('bank') || null,
        });
        return jsonResp(res, res.ok ? 200 : 400);
      }

      if (pathname === '/api/v1/gdv' && method === 'GET') {
        if (!hasScamerScope(keyRes.scopes, 'GDV_READ')) {
          return jsonResp({ ok: false, error: 'INSUFFICIENT_API_SCOPE' }, 403);
        }
        const data = await listPublicTrustedAdmins(env.DB, {
          category: url.searchParams.get('category') || undefined,
          page: Number(url.searchParams.get('page') || 1),
          limit: Number(url.searchParams.get('limit') || 30),
        });
        return jsonResp({ ok: true, ...data });
      }

      if (pathname === '/api/v1/ingest' && method === 'POST') {
        if (!hasScamerScope(keyRes.scopes, 'REPORTS_INGEST')) {
          return jsonResp({ ok: false, error: 'INSUFFICIENT_API_SCOPE' }, 403);
        }
        const body = await readJsonBody(request);
        const rows = Array.isArray(body?.rows) ? body.rows : [];
        const defaultSourceKey: ReportSourceKey = (body?.sourceKey || 'CHECKSCAM_VN') as ReportSourceKey;
        const result = await batchImportReports(env, rows, {
          defaultSourceKey,
          triggerType: 'API_PUSH',
          actorName: `API:${keyRes.name}`,
          dryRun: Boolean(body?.dryRun),
        });
        return jsonResp(result, result.ok ? 200 : 400);
      }

      return jsonResp({ ok: false, error: 'NOT_FOUND' }, 404);
    }

    // 9. Telegram Bot Webhook
    if (pathname === '/api/telegram/webhook' && method === 'POST') {
      if (!verifyTelegramWebhookSecret(request, env)) {
        return jsonResp({ ok: false, error: 'INVALID_WEBHOOK_SECRET' }, 401);
      }
      const update = await readJsonBody(request);
      if (!update) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await handleTelegramWebhookUpdate(env, update, { sendReply: true });
      return jsonResp({ ok: true, ...res });
    }

    // 10. Scheduled Cron Trigger Endpoint
    if (pathname === '/api/cron/sync' && method === 'POST') {
      const cronAuth = verifyCronSecret(request, env);
      if (!cronAuth.ok) {
        return jsonResp({ ok: false, error: cronAuth.error }, cronAuth.statusCode);
      }
      const results = await runAllEnabledConnectors(env, {
        triggerType: 'CRON',
        actorName: 'CRON_ENDPOINT',
      });
      return jsonResp({ ok: true, results });
    }

    // =========================================================================
    // 11. ADMIN AUTHENTICATION & CONSOLE APIs (`/api/admin/*`)
    // =========================================================================
    if (pathname === '/api/admin/auth/status' && method === 'GET') {
      const cnt = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM scamer_admins').first<{ cnt: number }>();
      const fp = await computePepperFingerprint(env);
      return jsonResp({
        ok: true,
        needs_bootstrap: Number(cnt?.cnt || 0) === 0,
        turnstile_enabled: parseBoolEnv(env.ADMIN_TURNSTILE_ENABLED),
        turnstile_site_key: env.TURNSTILE_SITE_KEY || '',
        pepper_configured: isPepperSaltConfigured(env),
        pepper_fingerprint: fp,
      });
    }

    if (pathname === '/api/admin/auth/bootstrap' && method === 'POST') {
      // Strictly requires valid ADMIN_API_KEY and 0 existing admins
      const keyCheck = await authenticateAdminRequest(request, env, 'ADMIN_FULL');
      if (!keyCheck.authorized || keyCheck.actorId !== 'master_admin_key') {
        return jsonResp({ ok: false, error: 'MASTER_ADMIN_KEY_REQUIRED' }, keyCheck.statusCode || 401);
      }
      const cnt = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM scamer_admins').first<{ cnt: number }>();
      if (Number(cnt?.cnt || 0) > 0) {
        return jsonResp({ ok: false, error: 'ALREADY_BOOTSTRAPPED' }, 409);
      }
      const body = await readJsonBody(request);
      const username = String(body?.username || '').trim().toLowerCase();
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const displayName = String(body?.displayName || username).trim().slice(0, 80);
      if (username.length < 3 || !email.includes('@') || password.length < 10) {
        return jsonResp({ ok: false, error: 'INVALID_ADMIN_CREDENTIALS_MIN_10_CHARS' }, 400);
      }
      const { hash, salt } = await hashPasswordPbkdf2(env, password);
      const id = `adm_${randomHex(10)}`;
      await env.DB.prepare(
        `INSERT INTO scamer_admins (id, username, email, display_name, role, password_hash, password_salt, scopes_json, session_version, is_active)
         VALUES (?, ?, ?, ?, 'SUPER_ADMIN', ?, ?, '["ADMIN_FULL"]', 1, 1)`
      )
        .bind(id, username, email, displayName, hash, salt)
        .run();

      await writeAuditLog(env.DB, {
        actorId: id,
        actorName: displayName,
        actorRole: 'SUPER_ADMIN',
        action: 'ADMIN_BOOTSTRAPPED',
        entityType: 'admin',
        entityId: id,
        details: { username, email },
        clientIp,
      });
      return jsonResp({ ok: true, id, username, email, role: 'SUPER_ADMIN' }, 201);
    }

    if (pathname === '/api/admin/auth/login' && method === 'POST') {
      const body = await readJsonBody(request);
      const loginId = String(body?.username || body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      if (!loginId || !password) {
        return jsonResp({ ok: false, error: 'CREDENTIALS_REQUIRED' }, 400);
      }

      const rl = await enforceDualAxisRateLimit(env.DB, {
        endpoint: 'admin_login',
        ip: clientIp,
        accountKey: loginId,
        maxIpAttempts: 12,
        maxAccountAttempts: 6,
        windowMs: 15 * 60_000,
        lockMs: 15 * 60_000,
      });
      if (!rl.allowed) {
        return jsonResp({ ok: false, error: rl.code, retry_after_sec: rl.retryAfterSec }, rl.httpStatus);
      }

      const ts = await verifyTurnstileStrict(
        env,
        body?.turnstileToken,
        clientIp,
        parseBoolEnv(env.ADMIN_TURNSTILE_ENABLED)
      );
      if (!ts.ok) {
        return jsonResp({ ok: false, error: ts.error }, ts.statusCode || 400);
      }

      const row = await env.DB.prepare(
        `SELECT id, username, email, display_name, role, password_hash, password_salt, session_version, is_active
         FROM scamer_admins
         WHERE lower(username) = ? OR lower(email) = ?`
      )
        .bind(loginId, loginId)
        .first<any>();

      if (!row || Number(row.is_active) !== 1) {
        return jsonResp({ ok: false, error: 'INVALID_CREDENTIALS' }, 401);
      }
      const valid = await verifyPasswordPbkdf2(env, password, row.password_hash, row.password_salt);
      if (!valid) {
        return jsonResp({ ok: false, error: 'INVALID_CREDENTIALS' }, 401);
      }

      const role: 'SUPER_ADMIN' | 'MODERATOR' = row.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MODERATOR';
      const token = await signAdminJwt(env, {
        sub: row.id,
        username: row.username,
        role,
        sv: Number(row.session_version || 1),
      });

      await env.DB.prepare("UPDATE scamer_admins SET last_login_at = datetime('now') WHERE id = ?")
        .bind(row.id)
        .run();

      await writeAuditLog(env.DB, {
        actorId: row.id,
        actorName: row.display_name || row.username,
        actorRole: role,
        action: 'ADMIN_LOGIN',
        entityType: 'admin',
        entityId: row.id,
        clientIp,
      });

      return jsonResp({
        ok: true,
        token,
        admin: {
          id: row.id,
          username: row.username,
          email: row.email,
          display_name: row.display_name,
          role,
        },
      });
    }

    if (pathname === '/api/admin/auth/me' && method === 'GET') {
      const gate = await requireAdmin(request, env);
      if (!gate.ok) return gate.response;
      return jsonResp({
        ok: true,
        admin: {
          id: gate.auth.actorId,
          display_name: gate.auth.actorName,
          role: gate.auth.actorRole,
          scopes: gate.auth.scopes,
        },
      });
    }

    if (pathname === '/api/admin/auth/change-password' && method === 'POST') {
      const gate = await requireAdmin(request, env);
      if (!gate.ok) return gate.response;
      if (!gate.auth.actorId || gate.auth.actorId === 'master_admin_key' || gate.auth.actorRole === 'API_KEY') {
        return jsonResp({ ok: false, error: 'PASSWORD_CHANGE_REQUIRES_ADMIN_SESSION' }, 400);
      }
      const body = await readJsonBody(request);
      const currentPassword = String(body?.currentPassword || '');
      const newPassword = String(body?.newPassword || '');
      if (newPassword.length < 10) {
        return jsonResp({ ok: false, error: 'PASSWORD_MIN_10_CHARS' }, 400);
      }
      const row = await env.DB.prepare('SELECT password_hash, password_salt FROM scamer_admins WHERE id = ?')
        .bind(gate.auth.actorId)
        .first<{ password_hash: string; password_salt: string }>();
      if (!row || !(await verifyPasswordPbkdf2(env, currentPassword, row.password_hash, row.password_salt))) {
        return jsonResp({ ok: false, error: 'CURRENT_PASSWORD_INVALID' }, 401);
      }
      const next = await hashPasswordPbkdf2(env, newPassword);
      await env.DB.prepare(
        `UPDATE scamer_admins
         SET password_hash = ?, password_salt = ?, session_version = COALESCE(session_version, 1) + 1, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(next.hash, next.salt, gate.auth.actorId)
        .run();

      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        actorRole: gate.auth.actorRole,
        action: 'ADMIN_PASSWORD_CHANGED_SESSIONS_REVOKED',
        entityType: 'admin',
        entityId: gate.auth.actorId,
        clientIp,
      });
      return jsonResp({ ok: true, sessions_revoked: true });
    }

    // --- Admin Dashboard (accessible with ADMIN_MODERATION or ADMIN_SYNC) ---
    if (pathname === '/api/admin/dashboard' && method === 'GET') {
      const gateMod = await requireAdmin(request, env, 'ADMIN_MODERATION');
      const gate = gateMod.ok ? gateMod : await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;

      const [kpi, bySource, dailyStats, sources, recentRuns] = await Promise.all([
        env.DB.prepare(
          `SELECT
             (SELECT COUNT(*) FROM scamer_identifiers WHERE risk_status != 'CLEARED' AND report_count > 0) AS total_identifiers,
             (SELECT COUNT(*) FROM scamer_reports WHERE status = 'APPROVED') AS approved_reports,
             (SELECT COUNT(*) FROM scamer_reports WHERE status = 'PENDING') AS pending_reports,
             (SELECT COUNT(*) FROM scamer_disputes WHERE status IN ('PENDING', 'IN_REVIEW')) AS open_disputes,
             (SELECT COUNT(*) FROM scamer_trusted_admins WHERE status = 'ACTIVE') AS active_gdv,
             (SELECT COALESCE(SUM(total_lookups), 0) FROM scamer_lookup_stats) AS total_lookups`
        ).first<any>(),
        env.DB.prepare(
          `SELECT source_key, status, COUNT(*) AS cnt
           FROM scamer_reports
           WHERE status != 'SOFT_DELETED'
           GROUP BY source_key, status`
        ).all<any>(),
        env.DB.prepare(
          `SELECT stat_date, total_lookups, scam_hits, gdv_hits, qr_scans, bot_checks
           FROM scamer_lookup_stats
           ORDER BY stat_date DESC LIMIT 30`
        ).all<any>(),
        env.DB.prepare('SELECT * FROM scamer_sources WHERE is_archived = 0 ORDER BY is_builtin DESC, source_key ASC').all<any>(),
        env.DB.prepare(
          `SELECT * FROM scamer_sync_runs ORDER BY datetime(started_at) DESC, rowid DESC LIMIT 12`
        ).all<any>(),
      ]);

      return jsonResp({
        ok: true,
        kpi,
        by_source: bySource.results || [],
        daily_stats: (dailyStats.results || []).reverse(),
        sources: sources.results || [],
        recent_runs: recentRuns.results || [],
      });
    }

    // --- Admin Reports & Moderation ---
    if (pathname === '/api/admin/reports' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const status = url.searchParams.get('status') || '';
      const source = url.searchParams.get('source') || '';
      const verification = url.searchParams.get('verification') || '';
      const q = (url.searchParams.get('q') || '').trim();
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 20)));
      const offset = (page - 1) * limit;

      const where: string[] = ["r.status != 'SOFT_DELETED'"];
      const binds: any[] = [];
      if (status) {
        where.push('r.status = ?');
        binds.push(status);
      }
      if (source) {
        where.push('r.source_key = ?');
        binds.push(source);
      }
      if (verification) {
        where.push('r.source_verification = ?');
        binds.push(verification);
      }
      if (q) {
        where.push('(r.title LIKE ? OR r.tracking_code LIKE ? OR r.accused_name LIKE ?)');
        binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const whereSql = `WHERE ${where.join(' AND ')}`;

      const [countRow, rows] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM scamer_reports r ${whereSql}`).bind(...binds).first<{ cnt: number }>(),
        env.DB.prepare(
          `SELECT r.id, r.tracking_code, r.slug, r.source_key, r.source_url, r.source_verification, r.category,
                  r.title, r.accused_name, r.amount_vnd, r.incident_date, r.description,
                  r.status, r.reporter_name, r.reporter_contact, r.moderator_name, r.moderator_note,
                  r.view_count, r.reported_at, r.created_at
           FROM scamer_reports r ${whereSql}
           ORDER BY CASE WHEN r.status = 'PENDING' THEN 0 ELSE 1 END, datetime(r.created_at) DESC, r.rowid DESC
           LIMIT ? OFFSET ?`
        )
          .bind(...binds, limit, offset)
          .all<any>(),
      ]);

      const items = rows.results || [];
      const ids = items.map((x) => x.id);
      const idMap = new Map<string, any[]>();
      const hintMap = new Map<string, any[]>();
      const imgMap = new Map<string, any[]>();
      if (ids.length > 0) {
        const ph = ids.map(() => '?').join(',');
        const [lRows, hRows, iRows] = await Promise.all([
          env.DB.prepare(
            `SELECT ri.report_id, i.id, i.id_type, i.bank_short_name, i.display_value, i.masked_value, i.risk_status, i.report_count, i.source_count
             FROM scamer_report_identifiers ri
             INNER JOIN scamer_identifiers i ON i.id = ri.identifier_id
             WHERE ri.report_id IN (${ph})`
          )
            .bind(...ids)
            .all<any>(),
          env.DB.prepare(
            `SELECT report_id, id_type, bank_short_name, masked_display
             FROM scamer_masked_hints WHERE report_id IN (${ph})`
          )
            .bind(...ids)
            .all<any>(),
          env.DB.prepare(
            `SELECT id, report_id, mime_type, size_bytes, caption FROM scamer_evidence_images WHERE report_id IN (${ph}) ORDER BY sort_order ASC`
          )
            .bind(...ids)
            .all<any>(),
        ]);
        for (const l of lRows.results || []) {
          const list = idMap.get(l.report_id) || [];
          list.push(l);
          idMap.set(l.report_id, list);
        }
        for (const h of hRows.results || []) {
          const list = hintMap.get(h.report_id) || [];
          list.push({ id_type: h.id_type, bank_short_name: h.bank_short_name, display_value: h.masked_display, is_hint: true });
          hintMap.set(h.report_id, list);
        }
        for (const im of iRows.results || []) {
          const list = imgMap.get(im.report_id) || [];
          list.push({ ...im, url: `/api/admin/evidence/${im.id}` });
          imgMap.set(im.report_id, list);
        }
      }

      return jsonResp({
        ok: true,
        page,
        limit,
        total: Number(countRow?.cnt || 0),
        items: items.map((r) => {
          const exact = idMap.get(r.id) || [];
          const hints = hintMap.get(r.id) || [];
          return {
            ...r,
            identifiers: exact.length > 0 ? exact : hints,
            masked_hints: hints,
            evidence_images: imgMap.get(r.id) || [],
          };
        }),
      });
    }

    if (pathname.startsWith('/api/admin/evidence/') && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const imgId = decodeURIComponent(pathname.slice('/api/admin/evidence/'.length));
      const row = await env.DB.prepare('SELECT mime_type, image_base64 FROM scamer_evidence_images WHERE id = ?')
        .bind(imgId)
        .first<{ mime_type: string; image_base64: string }>();
      if (!row) return new Response('Not Found', { status: 404 });
      const bin = atob(row.image_base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': row.mime_type || 'image/webp',
          'Cache-Control': 'private, max-age=300',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }

    if (pathname === '/api/admin/reports' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await upsertNormalizedReport(env, {
        sourceKey: body.sourceKey || 'SCAMER_COMMUNITY',
        sourceExternalId: body.sourceExternalId || null,
        sourceUrl: body.sourceUrl || null,
        category: body.category || 'BANK_SCAM',
        title: body.title || '',
        accusedName: body.accusedName || null,
        amountVnd: Number(body.amountVnd || 0),
        incidentDate: body.incidentDate || null,
        description: body.description || '',
        status: body.status || 'APPROVED',
        identifiers: Array.isArray(body.identifiers) ? body.identifiers : [],
      });
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'REPORT_CREATED_BY_ADMIN',
        entityType: 'report',
        entityId: res.reportId,
        details: { trackingCode: res.trackingCode, sourceKey: body.sourceKey },
        clientIp,
      });
      return jsonResp({ ok: true, ...res }, 201);
    }

    if (pathname.startsWith('/api/admin/reports/') && pathname.endsWith('/moderate') && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/reports/'.length, -'/moderate'.length));
      const body = await readJsonBody(request);
      const decision = String(body?.decision || '').toUpperCase() as any;
      if (!['APPROVED', 'REJECTED', 'NEED_MORE_INFO', 'HIDDEN', 'SOFT_DELETED'].includes(decision)) {
        return jsonResp({ ok: false, error: 'INVALID_DECISION' }, 400);
      }
      const res = await moderateReport(
        env.DB,
        id,
        decision,
        { actorId: gate.auth.actorId, actorName: gate.auth.actorName || 'Admin', clientIp },
        body?.note || null
      );
      return jsonResp(res, res.ok ? 200 : 404);
    }

    // --- Admin Identifiers Index ---
    if (pathname === '/api/admin/identifiers' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const type = url.searchParams.get('type') || '';
      const riskStatus = url.searchParams.get('risk_status') || '';
      const q = (url.searchParams.get('q') || '').trim();
      const page = Math.max(1, Number(url.searchParams.get('page') || 1));
      const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 25)));
      const offset = (page - 1) * limit;

      const where: string[] = [];
      const binds: any[] = [];
      if (type) {
        where.push('id_type = ?');
        binds.push(type);
      }
      if (riskStatus) {
        where.push('risk_status = ?');
        binds.push(riskStatus);
      }
      if (q) {
        where.push('(display_value LIKE ? OR normalized_value LIKE ? OR bank_short_name LIKE ?)');
        binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
      }
      const whereSql = where.length > 0 ? `WHERE ${where.join(' AND ')}` : '';
      const [cnt, rows] = await Promise.all([
        env.DB.prepare(`SELECT COUNT(*) AS cnt FROM scamer_identifiers ${whereSql}`).bind(...binds).first<{ cnt: number }>(),
        env.DB.prepare(
          `SELECT id, id_type, bank_bin, bank_short_name, normalized_value, display_value, masked_value,
                  risk_status, risk_score, report_count, source_count, sources_json, total_loss_vnd,
                  merge_target_id, cleared_note, last_reported_at
           FROM scamer_identifiers ${whereSql}
           ORDER BY risk_score DESC, report_count DESC, datetime(last_reported_at) DESC
           LIMIT ? OFFSET ?`
        )
          .bind(...binds, limit, offset)
          .all<any>(),
      ]);

      return jsonResp({ ok: true, page, limit, total: Number(cnt?.cnt || 0), items: rows.results || [] });
    }

    if (pathname.startsWith('/api/admin/identifiers/') && method === 'PATCH') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/identifiers/'.length));
      const body = await readJsonBody(request);
      const existing = await env.DB.prepare('SELECT * FROM scamer_identifiers WHERE id = ?').bind(id).first<any>();
      if (!existing) return jsonResp({ ok: false, error: 'IDENTIFIER_NOT_FOUND' }, 404);

      const nextStatus = body?.risk_status || existing.risk_status;
      if (!['CAUTION', 'HIGH', 'CONFIRMED_SCAM', 'CLEARED'].includes(nextStatus)) {
        return jsonResp({ ok: false, error: 'INVALID_RISK_STATUS' }, 400);
      }
      const mergeTargetId = body?.merge_target_id !== undefined ? body.merge_target_id || null : existing.merge_target_id;
      if (mergeTargetId === id) {
        return jsonResp({ ok: false, error: 'CANNOT_SELF_MERGE' }, 400);
      }
      const clearedNote =
        nextStatus === 'CLEARED'
          ? String(body?.cleared_note || existing.cleared_note || `Cleared by ${gate.auth.actorName || 'Admin'}`).trim()
          : null;
      await env.DB.prepare(
        `UPDATE scamer_identifiers
         SET risk_status = ?, cleared_note = ?, merge_target_id = ?, updated_at = datetime('now')
         WHERE id = ?`
      )
        .bind(nextStatus, clearedNote, mergeTargetId, id)
        .run();

      await recomputeIdentifierMetrics(env.DB, id);
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'IDENTIFIER_UPDATED',
        entityType: 'identifier',
        entityId: id,
        details: { previous_status: existing.risk_status, next_status: nextStatus, merge_target_id: mergeTargetId },
        clientIp,
      });
      return jsonResp({ ok: true });
    }

    // --- Admin GDV / Insurance Fund ---
    if (pathname === '/api/admin/gdv' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const data = await listPublicTrustedAdmins(env.DB, {
        category: url.searchParams.get('category') || undefined,
        originType: url.searchParams.get('origin') || undefined,
        search: url.searchParams.get('q') || undefined,
        page: Number(url.searchParams.get('page') || 1),
        limit: Number(url.searchParams.get('limit') || 30),
        includeAllStatus: true,
      });
      return jsonResp({ ok: true, ...data });
    }

    if (pathname === '/api/admin/gdv' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await upsertTrustedAdmin(env, body, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        clientIp,
      });
      return jsonResp({ ok: true, ...res }, 201);
    }

    if (pathname.startsWith('/api/admin/gdv/') && method === 'PUT') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/gdv/'.length));
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await upsertTrustedAdmin(env, { ...body, id }, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        clientIp,
      });
      return jsonResp({ ok: true, ...res });
    }

    if (pathname.startsWith('/api/admin/gdv/') && method === 'DELETE') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/gdv/'.length));
      const existing = await env.DB.prepare('SELECT * FROM scamer_trusted_admins WHERE id = ?').bind(id).first<any>();
      if (!existing) return jsonResp({ ok: false, error: 'GDV_NOT_FOUND' }, 404);
      await env.DB.prepare('DELETE FROM scamer_trusted_identifiers WHERE trusted_admin_id = ?').bind(id).run();
      await env.DB.prepare('DELETE FROM scamer_trusted_admins WHERE id = ?').bind(id).run();
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'GDV_DELETED',
        entityType: 'trusted_admin',
        entityId: id,
        snapshot: existing,
        clientIp,
      });
      return jsonResp({ ok: true });
    }

    // --- Admin Disputes ---
    if (pathname === '/api/admin/disputes' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const status = url.searchParams.get('status') || '';
      const whereSql = status ? 'WHERE status = ?' : '';
      const rows = status
        ? await env.DB.prepare(`SELECT * FROM scamer_disputes ${whereSql} ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 50`)
            .bind(status)
            .all<any>()
        : await env.DB.prepare('SELECT * FROM scamer_disputes ORDER BY datetime(created_at) DESC, rowid DESC LIMIT 50').all<any>();
      return jsonResp({ ok: true, items: rows.results || [] });
    }

    if (pathname.startsWith('/api/admin/disputes/') && pathname.endsWith('/resolve') && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_MODERATION');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/disputes/'.length, -'/resolve'.length));
      const body = await readJsonBody(request);
      const decision = String(body?.decision || '').toUpperCase() as any;
      if (!['IN_REVIEW', 'UPHELD_REMOVED', 'REJECTED'].includes(decision)) {
        return jsonResp({ ok: false, error: 'INVALID_DECISION' }, 400);
      }
      const res = await resolveDispute(
        env.DB,
        id,
        decision,
        { actorId: gate.auth.actorId, actorName: gate.auth.actorName || 'Admin', clientIp },
        String(body?.resolutionNote || '')
      );
      return jsonResp(res, res.ok ? 200 : 404);
    }

    // --- Admin Dynamic Source Crawler, Sync & Batch/Smart-Paste Import ---
    if (pathname === '/api/admin/sources' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const [sources, runs] = await Promise.all([
        env.DB.prepare('SELECT * FROM scamer_sources WHERE is_archived = 0 ORDER BY is_builtin DESC, source_key ASC').all<any>(),
        env.DB.prepare('SELECT * FROM scamer_sync_runs ORDER BY datetime(started_at) DESC, rowid DESC LIMIT 30').all<any>(),
      ]);
      return jsonResp({ ok: true, sources: sources.results || [], runs: runs.results || [] });
    }

    if (pathname === '/api/admin/sources/detect' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'SOURCES_MANAGE');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body?.baseUrl) return jsonResp({ ok: false, error: 'BASE_URL_REQUIRED' }, 400);
      const detected = await autoDetectSourceConfig(String(body.baseUrl));
      return jsonResp(detected, detected.ok ? 200 : 400);
    }

    if (pathname === '/api/admin/sources/preview' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'SOURCES_MANAGE');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body?.baseUrl || !body?.adapterType) {
        return jsonResp({ ok: false, error: 'BASE_URL_AND_ADAPTER_REQUIRED' }, 400);
      }
      const preview = await previewDraftSourceConfig({
        sourceKey: body.sourceKey,
        baseUrl: String(body.baseUrl),
        listUrl: body.listUrl ? String(body.listUrl) : undefined,
        adapterType: body.adapterType,
        config: body.config || {},
      });
      return jsonResp(preview);
    }

    if (pathname === '/api/admin/sources/sync-all' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const summary = await runAllEnabledConnectors(env, {
        triggerType: 'ADMIN_MANUAL',
        actorName: gate.auth.actorName || 'Admin',
      });
      return jsonResp({ ok: true, summary });
    }

    if (pathname === '/api/admin/sources' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'SOURCES_MANAGE');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body?.sourceKey || !body?.baseUrl) {
        return jsonResp({ ok: false, error: 'SOURCE_KEY_AND_BASE_URL_REQUIRED' }, 400);
      }
      const res = await upsertCrawlSource(
        env,
        { ...body, isCreate: true },
        { actorId: gate.auth.actorId, actorName: gate.auth.actorName || 'Admin', clientIp }
      );
      return jsonResp(res, res.ok ? 201 : 400);
    }

    if (pathname.startsWith('/api/admin/sources/') && pathname.endsWith('/sync') && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const sourceKey = decodeURIComponent(pathname.slice('/api/admin/sources/'.length, -'/sync'.length)).toUpperCase();
      const body = await readJsonBody(request);
      const syncAction = String(body?.mode || 'NORMAL').toUpperCase();

      if (syncAction === 'GDV') {
        const gRes = await syncExternalGdvsFromSource(env, sourceKey, {
          actorId: gate.auth.actorId,
          actorName: gate.auth.actorName || 'Admin',
          clientIp,
        });
        return jsonResp(gRes, gRes.ok ? 200 : 400);
      }

      if (syncAction === 'WARNINGS') {
        const wRes = await syncExternalDraftWarnings(env, sourceKey);
        return jsonResp(wRes, wRes.ok ? 200 : 400);
      }

      const res = await runSourceSync(env, sourceKey, {
        triggerType: 'ADMIN_MANUAL',
        actorName: gate.auth.actorName || 'Admin',
        dryRun: Boolean(body?.dryRun),
        mode: syncAction === 'BACKFILL' ? 'BACKFILL' : 'NORMAL',
        cursorOverride: body?.cursor !== undefined ? String(body.cursor) : undefined,
        maxItemsOverride: body?.maxItems !== undefined ? Number(body.maxItems) : undefined,
      });
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: syncAction === 'BACKFILL' ? 'SOURCE_BACKFILL_TRIGGERED' : 'SOURCE_SYNC_TRIGGERED',
        entityType: 'source',
        entityId: sourceKey,
        details: { status: res.status, fetched: res.fetched, inserted: res.inserted, dryRun: Boolean(body?.dryRun), mode: syncAction },
        clientIp,
      });
      return jsonResp(res);
    }

    if (pathname.startsWith('/api/admin/sources/') && pathname.endsWith('/probe') && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const sourceKey = decodeURIComponent(pathname.slice('/api/admin/sources/'.length, -'/probe'.length)).toUpperCase();
      const pRes = await probeSourceAvailability(env, sourceKey);
      return jsonResp(pRes, pRes.ok ? 200 : 404);
    }

    if (pathname.startsWith('/api/admin/sources/') && (method === 'PUT' || method === 'PATCH')) {
      const gate = await requireAdmin(request, env, 'SOURCES_MANAGE');
      if (!gate.ok) return gate.response;
      const sourceKey = decodeURIComponent(pathname.slice('/api/admin/sources/'.length)).toUpperCase();
      const body = await readJsonBody(request);
      const cur = await env.DB.prepare('SELECT * FROM scamer_sources WHERE source_key = ?').bind(sourceKey).first<any>();
      if (!cur) return jsonResp({ ok: false, error: 'SOURCE_NOT_FOUND' }, 404);

      let curConfig = {};
      try {
        curConfig = JSON.parse(cur.connector_config_json || '{}');
      } catch {
        curConfig = {};
      }

      const res = await upsertCrawlSource(
        env,
        {
          isCreate: false,
          sourceKey,
          displayName: body?.displayName ?? cur.display_name,
          displayNameEn: body?.displayNameEn ?? cur.display_name_en,
          baseUrl: body?.baseUrl ?? cur.base_url,
          listUrl: body?.listUrl ?? cur.list_url ?? cur.base_url,
          adapterType: body?.adapterType ?? cur.adapter_type,
          enabled: body?.enabled !== undefined ? Boolean(body.enabled) : Number(cur.enabled) === 1,
          rateLimitMs: body?.rateLimitMs ?? body?.rate_limit_ms ?? cur.rate_limit_ms,
          maxItemsPerRun: body?.maxItemsPerRun ?? body?.max_items_per_run ?? cur.max_items_per_run,
          resetCursor: Boolean(body?.resetCursor),
          notes: body?.notes ?? cur.notes,
          config: body?.config ? { ...curConfig, ...body.config } : curConfig,
        },
        { actorId: gate.auth.actorId, actorName: gate.auth.actorName || 'Admin', clientIp }
      );
      return jsonResp(res, res.ok ? 200 : 400);
    }

    if (pathname.startsWith('/api/admin/sources/') && method === 'DELETE') {
      const gate = await requireAdmin(request, env, 'SOURCES_MANAGE');
      if (!gate.ok) return gate.response;
      const sourceKey = decodeURIComponent(pathname.slice('/api/admin/sources/'.length)).toUpperCase();
      const body = await readJsonBody(request);
      const purgeReports = url.searchParams.get('purgeReports') === '1' || Boolean(body?.purgeReports);
      const res = await deleteCustomSource(env, sourceKey, purgeReports, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        clientIp,
      });
      return jsonResp(res, res.ok ? 200 : 400);
    }

    if (pathname === '/api/admin/import/smart-parse' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      const rawText = String(body?.rawText || '').trim();
      if (!rawText) return jsonResp({ ok: false, error: 'RAW_TEXT_REQUIRED' }, 400);
      const rows = parseSmartPasteText(rawText, String(body?.sourceKey || 'CHECKSCAM_VN'));
      return jsonResp({ ok: true, count: rows.length, rows });
    }

    if (pathname === '/api/admin/import' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SYNC');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body || !Array.isArray(body.rows)) {
        return jsonResp({ ok: false, error: 'ROWS_ARRAY_REQUIRED' }, 400);
      }
      const res = await batchImportReports(env, body.rows, {
        defaultSourceKey: (body.sourceKey || 'CHECKSCAM_VN') as ReportSourceKey,
        triggerType:
          body.format === 'SMART_PASTE'
            ? 'SMART_PASTE'
            : body.format === 'JSON'
              ? 'JSON_IMPORT'
              : 'CSV_IMPORT',
        actorName: gate.auth.actorName || 'Admin',
        dryRun: Boolean(body.dryRun),
        defaultStatus: body.defaultStatus === 'PENDING' ? 'PENDING' : 'APPROVED',
      });
      return jsonResp(res, res.ok ? 200 : 400);
    }

    // --- Admin Warnings CMS ---
    if (pathname === '/api/admin/warnings' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const items = await listPublicWarnings(env.DB, { includeDrafts: true, limit: 50 });
      return jsonResp({ ok: true, items });
    }

    if (pathname === '/api/admin/warnings' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await upsertWarningArticle(env.DB, body, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        clientIp,
      });
      return jsonResp({ ok: true, ...res }, 201);
    }

    if (pathname.startsWith('/api/admin/warnings/') && method === 'PUT') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/warnings/'.length));
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      const res = await upsertWarningArticle(env.DB, { ...body, id }, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        clientIp,
      });
      return jsonResp({ ok: true, ...res });
    }

    if (pathname.startsWith('/api/admin/warnings/') && method === 'DELETE') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/warnings/'.length));
      const existing = await env.DB.prepare('SELECT * FROM scamer_warnings WHERE id = ?').bind(id).first<any>();
      if (!existing) return jsonResp({ ok: false, error: 'WARNING_NOT_FOUND' }, 404);
      await env.DB.prepare('DELETE FROM scamer_warnings WHERE id = ?').bind(id).run();
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'WARNING_DELETED',
        entityType: 'warning',
        entityId: id,
        snapshot: existing,
        clientIp,
      });
      return jsonResp({ ok: true });
    }

    // --- Admin API Keys & Telegram Bot ---
    if (pathname === '/api/admin/api-keys' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const rows = await env.DB.prepare(
        `SELECT id, name, key_prefix, scopes_json, rate_limit_per_min, is_active, last_used_at, total_calls, created_by, created_at
         FROM scamer_api_keys ORDER BY datetime(created_at) DESC`
      ).all<any>();
      return jsonResp({
        ok: true,
        all_scopes: ALL_SCAMER_API_SCOPES,
        scope_matrix: SCAMER_SCOPE_ENDPOINT_MATRIX,
        openapi_url: `${url.origin}/api/v1/openapi.json`,
        ai_prompt_vi: buildAiAgentSystemPrompt(url.origin, 'vi'),
        ai_prompt_en: buildAiAgentSystemPrompt(url.origin, 'en'),
        items: (rows.results || []).map((r) => ({
          ...r,
          scopes: (() => {
            try {
              return JSON.parse(r.scopes_json || '[]');
            } catch {
              return [];
            }
          })(),
          is_active: Number(r.is_active) === 1,
        })),
      });
    }

    if (pathname === '/api/admin/api-keys' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body || !body.name) return jsonResp({ ok: false, error: 'NAME_REQUIRED' }, 400);
      const created = await createScamerApiKey(env.DB, {
        name: body.name,
        scopes: body.scopes,
        rateLimitPerMin: body.rateLimitPerMin ?? body.rate_limit_per_min,
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
      });
      return jsonResp({ ok: true, ...created }, 201);
    }

    if (pathname.startsWith('/api/admin/api-keys/') && method === 'PATCH') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/api-keys/'.length));
      const body = await readJsonBody(request);
      const cur = await env.DB.prepare('SELECT * FROM scamer_api_keys WHERE id = ?').bind(id).first<any>();
      if (!cur) return jsonResp({ ok: false, error: 'API_KEY_NOT_FOUND' }, 404);
      const nextName =
        body?.name !== undefined && String(body.name).trim()
          ? String(body.name).trim().slice(0, 80)
          : cur.name;
      const nextScopes = body?.scopes !== undefined ? sanitizeScopes(body.scopes) : JSON.parse(cur.scopes_json || '[]');
      const nextActive = body?.is_active !== undefined ? (body.is_active ? 1 : 0) : cur.is_active;
      const rawRate = body?.rate_limit_per_min ?? body?.rateLimitPerMin;
      const nextRate = rawRate !== undefined ? Math.max(10, Math.min(1200, Number(rawRate))) : cur.rate_limit_per_min;
      await env.DB.prepare(
        `UPDATE scamer_api_keys SET name = ?, scopes_json = ?, is_active = ?, rate_limit_per_min = ?, updated_at = datetime('now') WHERE id = ?`
      )
        .bind(nextName, JSON.stringify(nextScopes), nextActive, nextRate, id)
        .run();
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'API_KEY_UPDATED',
        entityType: 'api_key',
        entityId: id,
        details: { name: nextName, scopes: nextScopes, is_active: Boolean(nextActive), rate_limit_per_min: nextRate },
        clientIp,
      });
      return jsonResp({ ok: true, id, name: nextName, scopes: nextScopes, rate_limit_per_min: nextRate, is_active: Boolean(nextActive) });
    }

    if (pathname.startsWith('/api/admin/api-keys/') && method === 'DELETE') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const id = decodeURIComponent(pathname.slice('/api/admin/api-keys/'.length));
      await env.DB.prepare('DELETE FROM scamer_api_keys WHERE id = ?').bind(id).run();
      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'API_KEY_DELETED',
        entityType: 'api_key',
        entityId: id,
        clientIp,
      });
      return jsonResp({ ok: true });
    }

    if (pathname === '/api/admin/telegram' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const brand = await getBrandConfig(env.DB);
      return jsonResp({
        ok: true,
        bot_token_configured: isTelegramConfigured(env),
        webhook_secret_configured: String(env.TELEGRAM_WEBHOOK_SECRET || '').trim().length >= 16,
        bot_username: env.TELEGRAM_BOT_USERNAME || brand.telegramBotUsername,
        webhook_url: `${url.origin}/api/telegram/webhook`,
      });
    }

    if (pathname === '/api/admin/telegram/register-webhook' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      if (!isTelegramConfigured(env) || String(env.TELEGRAM_WEBHOOK_SECRET || '').trim().length < 16) {
        return jsonResp({ ok: false, error: 'TELEGRAM_SECRETS_NOT_CONFIGURED' }, 503);
      }
      const body = await readJsonBody(request);
      const targetOrigin = String(body?.publicOrigin || url.origin).replace(/\/+$/, '');
      const webhookUrl = `${targetOrigin}/api/telegram/webhook`;
      const tgRes = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/setWebhook`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: webhookUrl,
          secret_token: env.TELEGRAM_WEBHOOK_SECRET,
          allowed_updates: ['message', 'edited_message'],
        }),
        signal: AbortSignal.timeout(8000),
      });
      const tgJson = await tgRes.json().catch(() => ({ ok: false }));
      return jsonResp({ ok: Boolean((tgJson as any)?.ok), webhook_url: webhookUrl, telegram_response: tgJson });
    }

    // --- Admin Settings, PII Mode, Dynamic Brand, Admins & Audit Logs ---
    if (pathname === '/api/admin/settings' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const [piiMode, brand, fp] = await Promise.all([
        getDisplayPiiMode(env.DB),
        getBrandConfig(env.DB),
        computePepperFingerprint(env),
      ]);
      return jsonResp({
        ok: true,
        display_pii_mode: piiMode,
        brand,
        security: {
          pepper_configured: isPepperSaltConfigured(env),
          pepper_fingerprint: fp,
          admin_turnstile_enabled: parseBoolEnv(env.ADMIN_TURNSTILE_ENABLED),
          public_report_turnstile_enabled: parseBoolEnv(env.PUBLIC_REPORT_TURNSTILE_ENABLED),
        },
      });
    }

    if (pathname === '/api/admin/settings' && method === 'PUT') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      if (!body) return jsonResp({ ok: false, error: 'INVALID_JSON' }, 400);
      let piiMode: PiiDisplayMode = await getDisplayPiiMode(env.DB);
      if (body.display_pii_mode === 'FULL_PUBLIC' || body.display_pii_mode === 'MASKED_LIST_EXACT_MATCH') {
        piiMode = await setDisplayPiiMode(env.DB, body.display_pii_mode, gate.auth.actorName || 'Admin');
      }
      const brand = body.brand
        ? await saveBrandConfig(env.DB, body.brand, gate.auth.actorName || 'Admin')
        : await getBrandConfig(env.DB);

      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'SETTINGS_UPDATED',
        entityType: 'settings',
        details: { display_pii_mode: piiMode, siteName: brand.siteName },
        clientIp,
      });
      return jsonResp({ ok: true, display_pii_mode: piiMode, brand });
    }

    if (pathname === '/api/admin/admins' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const rows = await env.DB.prepare(
        `SELECT id, username, email, display_name, role, scopes_json, is_active, last_login_at, created_at
         FROM scamer_admins ORDER BY datetime(created_at) ASC`
      ).all<any>();
      return jsonResp({ ok: true, items: rows.results || [] });
    }

    if (pathname === '/api/admin/admins' && method === 'POST') {
      const gate = await requireAdmin(request, env, 'ADMIN_FULL');
      if (!gate.ok) return gate.response;
      const body = await readJsonBody(request);
      const username = String(body?.username || '').trim().toLowerCase();
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const displayName = String(body?.displayName || username).trim().slice(0, 80);
      const role = body?.role === 'SUPER_ADMIN' ? 'SUPER_ADMIN' : 'MODERATOR';
      if (username.length < 3 || !email.includes('@') || password.length < 10) {
        return jsonResp({ ok: false, error: 'INVALID_ADMIN_INPUT' }, 400);
      }
      const { hash, salt } = await hashPasswordPbkdf2(env, password);
      const id = `adm_${randomHex(10)}`;
      const scopes = role === 'SUPER_ADMIN' ? ['ADMIN_FULL'] : sanitizeScopes(body?.scopes || ['ADMIN_MODERATION']);
      await env.DB.prepare(
        `INSERT INTO scamer_admins (id, username, email, display_name, role, password_hash, password_salt, scopes_json, session_version, is_active)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 1)`
      )
        .bind(id, username, email, displayName, role, hash, salt, JSON.stringify(scopes))
        .run();

      await writeAuditLog(env.DB, {
        actorId: gate.auth.actorId,
        actorName: gate.auth.actorName || 'Admin',
        action: 'ADMIN_ACCOUNT_CREATED',
        entityType: 'admin',
        entityId: id,
        details: { username, email, role },
        clientIp,
      });
      return jsonResp({ ok: true, id, username, role }, 201);
    }

    if (pathname === '/api/admin/audit-logs' && method === 'GET') {
      const gate = await requireAdmin(request, env, 'ADMIN_SETTINGS');
      if (!gate.ok) return gate.response;
      const data = await listAuditLogs(env.DB, {
        limit: Number(url.searchParams.get('limit') || 40),
        offset: Number(url.searchParams.get('offset') || 0),
        entityType: url.searchParams.get('entity_type') || undefined,
      });
      return jsonResp({ ok: true, ...data });
    }

    return jsonResp({ ok: false, error: 'API_NOT_FOUND', path: pathname }, 404);
  } catch (err: any) {
    if (err instanceof ScamerConfigError) {
      return jsonResp({ ok: false, error: err.code, message: err.message }, err.httpStatus);
    }
    return jsonResp({ ok: false, error: 'INTERNAL_SERVER_ERROR', message: err?.message || 'Unexpected error' }, 500);
  }
}

export default {
  async fetch(request: Request, env: ScamerEnv & { ASSETS?: Fetcher }): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return handleApiRequest(request, env);
    }
    // Serve static assets & SPA fallback for Cloudflare Pages
    if (env.ASSETS) {
      const assetRes = await env.ASSETS.fetch(request);
      if (assetRes.status !== 404) {
        return assetRes;
      }
      // SPA fallback to index.html for client-side routes (`/en/...`, `/tra-cuu`, `/admin`, etc.)
      const indexUrl = new URL('/index.html', url.origin);
      return env.ASSETS.fetch(new Request(indexUrl.toString(), request));
    }
    return new Response('Not Found', { status: 404 });
  },
};
