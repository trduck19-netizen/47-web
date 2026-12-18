import { CORS_HEADERS, Env, verifyAdminAuth } from '../../services/mission_service';
import { readPlatformSolutionsVisibility } from './visibility';
import { secureRandomFloat } from '../../services/secure_random';

export const PLATFORM_LEADS_ALLOW_METHODS = 'GET, HEAD, POST, OPTIONS';

/**
 * Strict `package_type` whitelist (case-insensitive lookup -> stored canonical spelling).
 * Frontend ids (`rental_starter` / `rental_business` / `buyout_full` from showcase + Admin,
 * `startup` / `pro` / `buyout` from solutions view) are stored verbatim so existing Admin badges keep working.
 */
const PACKAGE_TYPE_CANONICAL = new Map<string, string>();
for (const v of [
  'rental_starter',
  'rental_business',
  'buyout_full',
  'startup',
  'pro',
  'buyout',
  'RENT_STARTER',
  'RENT_PRO',
  'RENT_BUSINESS',
  'BUY_SOURCE',
  'BUYOUT_FULL',
  'ENTERPRISE',
  'CUSTOM',
]) {
  // First registration wins, so `BUYOUT_FULL` / `Buyout_Full` normalise to the frontend id `buyout_full`
  if (!PACKAGE_TYPE_CANONICAL.has(v.toLowerCase())) PACKAGE_TYPE_CANONICAL.set(v.toLowerCase(), v);
}
export const PLATFORM_LEAD_PACKAGE_TYPES = Array.from(PACKAGE_TYPE_CANONICAL.values());

export const PLATFORM_LEAD_LIMITS = {
  fullNameMin: 2,
  fullNameMax: 120,
  phoneDigitsMin: 8,
  phoneDigitsMax: 20,
  emailMax: 160,
  domainMax: 253,
  industryMax: 120,
  noteMax: 2000,
} as const;

const LEAD_SELECT_COLUMNS =
  'id, lead_code, full_name, phone, email, package_type, domain_requested, industry_focus, note, status, created_at';

function methodNotAllowed(): Response {
  return new Response(
    JSON.stringify({ success: false, code: 'METHOD_NOT_ALLOWED', message: 'Method not allowed' }),
    { status: 405, headers: { ...CORS_HEADERS, Allow: PLATFORM_LEADS_ALLOW_METHODS } }
  );
}

function badRequest(code: string, message: string, extra: Record<string, unknown> = {}): Response {
  return new Response(JSON.stringify({ success: false, code, message, ...extra }), {
    status: 400,
    headers: CORS_HEADERS,
  });
}

function parsePositiveInt(raw: string | null, fallback: number): number {
  const n = parseInt(String(raw ?? ''), 10);
  return Number.isFinite(n) ? n : fallback;
}

export const onRequestOptions: PagesFunction = async () => {
  return new Response(null, { status: 204, headers: { ...CORS_HEADERS, Allow: PLATFORM_LEADS_ALLOW_METHODS } });
};

/** Method dispatcher: supports GET, HEAD, POST, OPTIONS; returns 405 + Allow for all other methods. */
export const onRequest: PagesFunction<Env> = async (context) => {
  const m = String(context.request?.method || 'GET').toUpperCase();
  if (m === 'OPTIONS') return onRequestOptions(context as any);
  if (m === 'GET' || m === 'HEAD') return onRequestGet(context);
  if (m === 'POST') return onRequestPost(context);
  return methodNotAllowed();
};

/**
 * GET /api/platform-leads
 * Manage enterprise leads registered for SaaS e-commerce platform consultation
 * (the Edge router forwards every non-POST/OPTIONS method here, so unsupported methods get 405 + Allow).
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;
  const method = String(request.method || 'GET').toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return methodNotAllowed();
  }

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    const adminCheck = await verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL');
    if (!adminCheck.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          message: adminCheck.error || 'Access denied (PLATFORM_LEADS_FULL permission required).',
        }),
        { status: adminCheck.statusCode || 403, headers: CORS_HEADERS }
      );
    }

    const url = new URL(request.url);
    const status = String(url.searchParams.get('status') || '').trim().toUpperCase().slice(0, 32);
    const page = Math.max(1, parsePositiveInt(url.searchParams.get('page'), 1));
    const limit = Math.min(100, Math.max(1, parsePositiveInt(url.searchParams.get('limit'), 20)));
    const offset = (page - 1) * limit;

    // Same WHERE clause + binds for both the page query and the COUNT so pagination.total honours ?status=
    const whereClause = status ? ' WHERE status = ?' : '';
    const whereParams: any[] = status ? [status] : [];

    const { results } = await env.DB.prepare(
      `SELECT ${LEAD_SELECT_COLUMNS} FROM platform_leads${whereClause} ORDER BY created_at DESC LIMIT ? OFFSET ?`
    )
      .bind(...whereParams, limit, offset)
      .all<any>();

    const countStmt = env.DB.prepare(`SELECT COUNT(*) as total FROM platform_leads${whereClause}`);
    const countRow = await (whereParams.length ? countStmt.bind(...whereParams) : countStmt).first<any>();
    const total = Number(countRow?.total || 0);

    return new Response(
      JSON.stringify({
        success: true,
        data: results || [],
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
          status: status || null,
        },
      }),
      { status: 200, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error loading leads list.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};

/** Returns `null` for absent/blank optional text, the trimmed string otherwise, or `undefined` for a non-string value. */
function optionalText(...candidates: unknown[]): string | null | undefined {
  for (const c of candidates) {
    if (c === undefined || c === null) continue;
    if (typeof c !== 'string') return undefined;
    const t = c.trim();
    if (t) return t;
  }
  return null;
}

/**
 * POST /api/platform-leads
 * Accept consultation registration requests for Platform Solutions
 */
export const onRequestPost: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  try {
    if (!env.DB) {
      return new Response(
        JSON.stringify({ success: false, message: 'D1 Database is not configured.' }),
        { status: 500, headers: CORS_HEADERS }
      );
    }

    // Respect Admin visibility switch for public storefront lead submissions (Admins with PLATFORM_LEADS_FULL can still add leads in Portal)
    const vis = await readPlatformSolutionsVisibility(env.DB);
    if (vis.status !== 'OK' || !vis.enabled) {
      const adminCheck = await verifyAdminAuth(request, env, 'PLATFORM_LEADS_FULL');
      if (!adminCheck.authorized) {
        return new Response(
          JSON.stringify({
            success: false,
            code: vis.status === 'OK' ? 'PLATFORM_SOLUTIONS_DISABLED' : 'VISIBILITY_UNAVAILABLE',
            message:
              vis.status === 'OK'
                ? 'The Platform Lease / Purchase registration section is currently hidden.'
                : 'Unable to verify Platform Lease / Purchase visibility status. Please try again later.',
          }),
          { status: vis.status === 'OK' ? 403 : 503, headers: CORS_HEADERS }
        );
      }
    }

    const parsed: any = await request.json().catch(() => null);
    const body: any = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const L = PLATFORM_LEAD_LIMITS;

    if (!body.full_name || !body.phone) {
      return badRequest('MISSING_REQUIRED_FIELDS', 'Full name and contact phone number are required.');
    }

    // full_name: 2–120 characters after trim
    if (typeof body.full_name !== 'string') {
      return badRequest('INVALID_FULL_NAME', `Full name must be ${L.fullNameMin}–${L.fullNameMax} characters long.`);
    }
    const fullName = body.full_name.trim().replace(/\s+/g, ' ');
    if (fullName.length < L.fullNameMin || fullName.length > L.fullNameMax) {
      return badRequest('INVALID_FULL_NAME', `Full name must be ${L.fullNameMin}–${L.fullNameMax} characters long.`);
    }

    // phone: optional leading '+', 8–20 digits (spaces, dots, dashes, parentheses are stripped)
    const phoneCompact = String(typeof body.phone === 'number' ? body.phone : typeof body.phone === 'string' ? body.phone : '')
      .trim()
      .replace(/[\s.\-()]/g, '');
    if (!new RegExp(`^\\+?\\d{${L.phoneDigitsMin},${L.phoneDigitsMax}}$`).test(phoneCompact)) {
      return badRequest(
        'INVALID_PHONE',
        `Invalid phone number (${L.phoneDigitsMin}–${L.phoneDigitsMax} digits only, optional leading +).`
      );
    }

    // email: optional; when present must be basic RFC shape and <= 160 chars
    const email = optionalText(body.email);
    if (email === undefined || (email !== null && (email.length > L.emailMax || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)))) {
      return badRequest('INVALID_EMAIL', `Invalid email (format name@domain.com, max ${L.emailMax} characters).`);
    }

    // package_type (aliases: plan_type) — strict whitelist
    const rawPackage = body.package_type ?? body.plan_type;
    let packageType = 'startup';
    if (rawPackage !== undefined && rawPackage !== null && rawPackage !== '') {
      const canonical = typeof rawPackage === 'string' ? PACKAGE_TYPE_CANONICAL.get(rawPackage.trim().toLowerCase()) : undefined;
      if (!canonical) {
        return badRequest('INVALID_PACKAGE_TYPE', 'Invalid service package.', {
          allowed: PLATFORM_LEAD_PACKAGE_TYPES,
        });
      }
      packageType = canonical;
    }

    // Optional free-text fields with aliases + length caps
    const domainRequested = optionalText(body.domain_requested, body.expected_domain, body.custom_domain);
    const industryFocus = optionalText(body.industry_focus, body.industry, body.business_type);
    const note = optionalText(body.note, body.notes);
    const capped: Array<[string, string | null | undefined, number]> = [
      ['domain_requested', domainRequested, L.domainMax],
      ['industry_focus', industryFocus, L.industryMax],
      ['note', note, L.noteMax],
    ];
    for (const [field, value, max] of capped) {
      if (value === undefined) {
        return badRequest('INVALID_FIELD_TYPE', `Field ${field} must be a string.`, { field });
      }
      if (value !== null && value.length > max) {
        return badRequest('FIELD_TOO_LONG', `Field ${field} exceeds ${max} characters.`, { field, max });
      }
    }

    const id = `lead_${Date.now()}_${secureRandomFloat().toString(36).slice(2, 6)}`;
    const leadCode = `LEAD-${Date.now().toString().slice(-6)}-${secureRandomFloat().toString(36).slice(2, 5).toUpperCase()}`;

    await env.DB.prepare(`
      INSERT INTO platform_leads (
        id, lead_code, full_name, phone, email, package_type,
        domain_requested, industry_focus, note, status, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'NEW', datetime('now'))
    `).bind(
      id,
      leadCode,
      fullName,
      phoneCompact,
      email || '',
      packageType,
      domainRequested || null,
      industryFocus || null,
      note || null
    ).run();

    return new Response(
      JSON.stringify({
        success: true,
        message: 'Consultation request submitted successfully! A specialist will contact you within 15 minutes.',
        data: { lead_code: leadCode },
      }),
      { status: 201, headers: CORS_HEADERS }
    );
  } catch (error: any) {
    return new Response(
      JSON.stringify({ success: false, message: error?.message || 'Error submitting registration request.' }),
      { status: 500, headers: CORS_HEADERS }
    );
  }
};
