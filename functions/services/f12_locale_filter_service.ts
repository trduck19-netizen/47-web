/**
 * Public API & SSR Language Filter Service (F12 English-Clean Level 1)
 *
 * Ensures default English / non-VI public routes (`/`, `/en/`, `/zh/`, `/th/`, `/lo/`, `/ru/`,
 * `/admin`, `guide/`) emit ZERO `*_vi` / `*Vi` keys and ZERO Vietnamese CMS leaks in F12
 * Elements/Network while keeping `/vi/` (`?lang=vi`) and authenticated Admin editors
 * (`?scope=admin` with verified Admin auth) 100% bilingual.
 */
import { verifyAdminAuth } from './mission_service';

export type PublicApiLangMode = 'en' | 'vi';

const VI_FIELD_KEY_RE = /(?:_vi$|[a-z0-9]Vi$)/;
const VI_DIACRITIC_RE =
  /[\u00C0-\u00C3\u00C8-\u00CA\u00CC-\u00CD\u00D2-\u00D5\u00D9-\u00DA\u00DD\u00E0-\u00E3\u00E8-\u00EA\u00EC-\u00ED\u00F2-\u00F5\u00F9-\u00FA\u00FD\u0102-\u0103\u0110-\u0111\u0128-\u0129\u0168-\u0169\u01A0-\u01A1\u01AF-\u01B0\u1EA0-\u1EF9]/;

export function resolvePublicApiLang(request: Request): PublicApiLangMode {
  try {
    const url = new URL(request.url);
    const raw = String(url.searchParams.get('lang') || '')
      .trim()
      .toLowerCase()
      .split(/[-_]/)[0];
    return raw === 'vi' ? 'vi' : 'en';
  } catch {
    return 'en';
  }
}

export async function isVerifiedAdminBilingualScope(request: Request, env: any): Promise<boolean> {
  try {
    const url = new URL(request.url);
    const scope = String(url.searchParams.get('scope') || '').trim().toLowerCase();
    if (scope !== 'admin') return false;
    const auth = await verifyAdminAuth(request, env);
    return Boolean(auth && auth.authorized);
  } catch {
    return false;
  }
}

export function stripViFieldsDeep<T>(input: T): T {
  if (Array.isArray(input)) {
    return input.map((item) => stripViFieldsDeep(item)) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(input as Record<string, unknown>)) {
      if (VI_FIELD_KEY_RE.test(k)) continue;
      out[k] = stripViFieldsDeep(v);
    }
    return out as T;
  }
  return input;
}

export function containsVietnameseDiacritics(value: unknown): boolean {
  return typeof value === 'string' && VI_DIACRITIC_RE.test(value);
}

/**
 * Sanitizes public CMS content items (`wcg_admin_content_v4`) for non-VI public visitors:
 * drops `*_vi`/`*Vi` keys and blanks VI-only prose (`title`, `content`, `subtitle`, `badge`)
 * so `/api/sync-lite` never leaks Vietnamese legal/marketing text on English routes.
 */
export function sanitizePublicCmsContentForNonVi(items: any[]): any[] {
  if (!Array.isArray(items)) return [];
  return items.map((item) => {
    if (!item || typeof item !== 'object') return item;
    const stripped = stripViFieldsDeep(item) as Record<string, any>;
    for (const field of ['title', 'content', 'subtitle', 'description', 'badge', 'label']) {
      if (containsVietnameseDiacritics(stripped[field])) {
        stripped[field] = '';
      }
    }
    if (stripped.extraData && typeof stripped.extraData === 'object') {
      const ex: Record<string, any> = {};
      for (const [k, v] of Object.entries(stripped.extraData)) {
        if (VI_FIELD_KEY_RE.test(k)) continue;
        ex[k] = containsVietnameseDiacritics(v) ? '' : v;
      }
      stripped.extraData = ex;
    }
    return stripped;
  });
}

export function sanitizeMarketingConfigForNonVi(cfg: any): any {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const stripped = stripViFieldsDeep(cfg) as Record<string, any>;
  if (Array.isArray(stripped.customMessages)) {
    stripped.customMessages = stripped.customMessages.filter((m: any) => !containsVietnameseDiacritics(typeof m === 'string' ? m : m?.text));
  }
  return stripped;
}
