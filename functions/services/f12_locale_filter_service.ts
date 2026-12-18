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

function blankViStringsDeep(val: unknown): unknown {
  if (typeof val === 'string') {
    return containsVietnameseDiacritics(val) ? '' : val;
  }
  if (Array.isArray(val)) {
    return val.map((x) => blankViStringsDeep(x));
  }
  if (val && typeof val === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
      if (VI_FIELD_KEY_RE.test(k)) continue;
      out[k] = blankViStringsDeep(v);
    }
    return out;
  }
  return val;
}

/**
 * Sanitizes public CMS content items (`wcg_admin_content_v4`) for non-VI public visitors:
 * drops `*_vi`/`*Vi` keys and blanks VI-only prose (`title`, `content`, `subtitle`, `badge`, nested `extraData`)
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
      stripped.extraData = blankViStringsDeep(stripped.extraData);
    }
    return stripped;
  });
}

const GLOBAL_VIRTUAL_ACCOUNTS = [
  'Alex Mercer', 'Liam Vance', 'Chloe Kim', 'Kenji Sato', 'Elena Rossi',
  'Noah Sterling', 'Maya Patel', 'Lucas Meyer', 'Sofia Lind', 'Daniel Park',
  'Hannah Brooks', 'Ethan Cole', 'Aria Chen', 'Leo Navarro', 'Olivia Grant',
];

export function sanitizeMarketingConfigForNonVi(cfg: any): any {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const stripped = stripViFieldsDeep(cfg) as Record<string, any>;
  if (Array.isArray(stripped.customMessages)) {
    stripped.customMessages = stripped.customMessages.filter(
      (m: any) => !containsVietnameseDiacritics(typeof m === 'string' ? m : m?.text)
    );
  }
  if (Array.isArray(stripped.virtualAccounts) && stripped.virtualAccounts.some((n: any) => containsVietnameseDiacritics(n))) {
    stripped.virtualAccounts = GLOBAL_VIRTUAL_ACCOUNTS;
  }
  return stripped;
}

export function sanitizeGrowthConfigForNonVi(cfg: any): any {
  if (!cfg || typeof cfg !== 'object') return cfg;
  const clean = stripViFieldsDeep(cfg) as Record<string, any>;
  if (containsVietnameseDiacritics(clean.leaderboardTitle)) {
    clean.leaderboardTitle = 'Referral Leaderboard';
  }
  if (containsVietnameseDiacritics(clean.leaderboardSubtitle)) {
    clean.leaderboardSubtitle = 'Invite friends to unlock Core rewards and VIP perks';
  }
  if (Array.isArray(clean.slices)) {
    clean.slices = clean.slices.map((s: any, idx: number) => {
      if (!s || typeof s !== 'object') return s;
      const next = { ...s };
      if (containsVietnameseDiacritics(next.label)) next.label = `Reward #${idx + 1}`;
      if (containsVietnameseDiacritics(next.sublabel)) next.sublabel = 'Lucky Wheel Reward';
      return next;
    });
  }
  if (Array.isArray(clean.dailyRewards)) {
    clean.dailyRewards = clean.dailyRewards.map((d: any) => {
      if (!d || typeof d !== 'object') return d;
      const next = { ...d };
      if (containsVietnameseDiacritics(next.badge)) next.badge = 'Bonus';
      return next;
    });
  }
  if (Array.isArray(clean.milestones)) {
    clean.milestones = clean.milestones.map((m: any, idx: number) => {
      if (!m || typeof m !== 'object') return m;
      const next = { ...m };
      if (containsVietnameseDiacritics(next.title)) next.title = `Milestone #${idx + 1}`;
      if (containsVietnameseDiacritics(next.description)) next.description = 'Complete referral target to claim reward';
      return next;
    });
  }
  if (Array.isArray(clean.leaderboardPrizes)) {
    clean.leaderboardPrizes = clean.leaderboardPrizes.map((p: any, idx: number) => {
      if (!p || typeof p !== 'object') return p;
      const next = { ...p };
      if (containsVietnameseDiacritics(next.title)) next.title = `Rank #${idx + 1}`;
      if (containsVietnameseDiacritics(next.prize)) next.prize = 'Core Reward + VIP Perks';
      return next;
    });
  }
  return clean;
}

const STORE_CATEGORY_EN_LABELS: Record<string, string> = {
  pack: 'Top-up Pack',
  monthly: 'Monthly Card / Pass',
  gift: 'VIP Code',
  account: 'Account',
  digital: 'Digital Goods',
  fashion: 'Fashion & Accessories',
  services: 'Digital Services',
  entertainment: 'Digital Entertainment & Vouchers',
};

export function sanitizeStoreCategoriesForNonVi(cats: any[]): any[] {
  if (!Array.isArray(cats)) return [];
  return cats.map((cat: any) => {
    if (!cat || typeof cat !== 'object') return cat;
    const next = stripViFieldsDeep(cat) as Record<string, any>;
    if (containsVietnameseDiacritics(next.label)) {
      const idKey = String(next.id || '').toLowerCase();
      next.label = STORE_CATEGORY_EN_LABELS[idKey] || 'Digital Category';
    }
    return next;
  });
}

export function sanitizeHomepageSectionsForNonVi<T>(sections: T): T {
  const stripped = stripViFieldsDeep(sections);
  if (!Array.isArray(stripped)) return stripped;
  return stripped.map((sec: any) => {
    if (!sec || typeof sec !== 'object') return sec;
    const next = { ...sec };
    if (containsVietnameseDiacritics(next.internal_name)) {
      delete next.internal_name;
    }
    if (Array.isArray(next.subsections)) {
      next.subsections = next.subsections.map((sub: any) => {
        if (!sub || typeof sub !== 'object') return sub;
        const sNext = { ...sub };
        if (containsVietnameseDiacritics(sNext.internal_name)) {
          delete sNext.internal_name;
        }
        return sNext;
      });
    }
    return next;
  }) as unknown as T;
}
