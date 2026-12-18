import {
  containsVietnameseDiacritics,
  isVerifiedAdminBilingualScope,
  resolvePublicApiLang,
  stripViFieldsDeep,
} from '../../services/f12_locale_filter_service';

interface Env {
  DB?: D1Database;
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function cleanStr(val: unknown, maxLen: number): string {
  if (typeof val !== 'string') return '';
  return val.replace(/[<>]/g, '').trim().slice(0, maxLen);
}

function cleanHttpsUrl(val: unknown, maxLen: number): string {
  const s = cleanStr(val, maxLen);
  if (!s) return '';
  try {
    const u = new URL(s);
    if (u.protocol === 'https:') return u.toString();
  } catch {
    return '';
  }
  return '';
}

const DOC_KEY_MAP: Record<string, string> = {
  terms: 'terms_of_service',
  privacy: 'privacy_policy',
  seller_rules: 'seller_rules',
  support: 'support_center',
  pricing: 'policy_pricing',
  payment: 'policy_payment',
  delivery_refund: 'policy_delivery_refund',
  complaint: 'policy_complaint',
  service_restrictions: 'policy_restrictions',
};

const DEFAULT_EN_DOC_TITLES: Record<string, string> = {
  terms: 'Terms of Service',
  privacy: 'Privacy Policy & Data Security',
  seller_rules: 'Seller Standards & Rules',
  support: 'Help & Support Center',
  pricing: 'Pricing & Fee Policy',
  payment: 'Payment Methods & Direct Checkout Policy',
  delivery_refund: 'Delivery, Warranty & Refund Policy',
  complaint: 'Dispute Resolution & Complaint Policy',
  service_restrictions: 'Prohibited & Restricted Items Policy',
};

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Public read-only Legal & Support CMS metadata endpoint (Edge-cached, zero migrations on read).
 * Supports `?doc=terms|privacy|seller_rules|support` (defaults to `terms` for full backward compatibility).
 * Selective projection: returns ONLY public legal/support metadata & optional CMS notices/addenda.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { request, env } = context;

  let docParam = 'terms';
  try {
    const parsedUrl = new URL(request.url);
    const rawDoc = String(parsedUrl.searchParams.get('doc') || 'terms')
      .trim()
      .toLowerCase();
    if (Object.prototype.hasOwnProperty.call(DOC_KEY_MAP, rawDoc)) {
      docParam = rawDoc;
    }
  } catch {}

  const targetCmsKey = DOC_KEY_MAP[docParam] || 'terms_of_service';

  const fallback: Record<string, string> = {
    version: 'v3.0',
    effectiveDate: '2026-12-17',
    lastUpdatedLabelVi: 'December 2026',
    lastUpdatedLabelEn: 'December 2026',
    title: '',
    content: '',
    legalEntityNameVi: '',
    legalEntityNameEn: '',
    legalEntityAddress: '',
    legalEmail: '',
    customNoticeVi: '',
    customNoticeEn: '',
    customAddendumVi: '',
    customAddendumEn: '',
    videoGuideUrl: '',
  };

  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT value FROM system_settings WHERE key = 'wcg_admin_content_v4' LIMIT 1"
      ).first<{ value?: string }>();

      if (row?.value) {
        const items = JSON.parse(row.value);
        if (Array.isArray(items)) {
          const termsBase = items.find((i: any) => i && i.key === 'terms_of_service');
          const termsBaseExtra =
            termsBase?.extraData && typeof termsBase.extraData === 'object'
              ? termsBase.extraData
              : {};

          const target = items.find((i: any) => i && i.key === targetCmsKey);
          if (target) {
            const extra =
              target.extraData && typeof target.extraData === 'object' ? target.extraData : {};
            fallback.title = cleanStr(target.title, 160);
            if (docParam === 'privacy') {
              fallback.content = cleanStr(target.content, 4000);
            }
            const rawVersion = cleanStr(extra.version, 32);
            const rawEffectiveDate = cleanStr(extra.effectiveDate, 32);
            fallback.version =
              rawVersion && rawVersion.toLowerCase() !== 'v2.0' ? rawVersion : fallback.version;
            fallback.effectiveDate =
              rawEffectiveDate && rawEffectiveDate !== '2026-12-05'
                ? rawEffectiveDate
                : fallback.effectiveDate;
            fallback.lastUpdatedLabelVi =
              cleanStr(extra.lastUpdatedLabelVi, 80) || fallback.lastUpdatedLabelVi;
            fallback.lastUpdatedLabelEn =
              cleanStr(extra.lastUpdatedLabelEn, 80) || fallback.lastUpdatedLabelEn;
            fallback.legalEntityNameVi =
              cleanStr(extra.legalEntityNameVi, 160) ||
              cleanStr(termsBaseExtra.legalEntityNameVi, 160);
            fallback.legalEntityNameEn =
              cleanStr(extra.legalEntityNameEn, 160) ||
              cleanStr(termsBaseExtra.legalEntityNameEn, 160);
            fallback.legalEntityAddress =
              cleanStr(extra.legalEntityAddress, 240) ||
              cleanStr(termsBaseExtra.legalEntityAddress, 240);
            fallback.legalEmail =
              cleanStr(extra.legalEmail, 160) || cleanStr(termsBaseExtra.legalEmail, 160);
            fallback.customNoticeVi = cleanStr(extra.customNoticeVi, 1500);
            fallback.customNoticeEn = cleanStr(extra.customNoticeEn, 1500);
            fallback.customAddendumVi = cleanStr(extra.customAddendumVi, 4000);
            fallback.customAddendumEn = cleanStr(extra.customAddendumEn, 4000);
            if (docParam === 'support') {
              fallback.videoGuideUrl = cleanHttpsUrl(extra.videoGuideUrl, 300);
            }
          } else if (docParam !== 'terms' && termsBase) {
            // Inherit shared operator legal identity even if specific doc has no override yet
            fallback.legalEntityNameVi = cleanStr(termsBaseExtra.legalEntityNameVi, 160);
            fallback.legalEntityNameEn = cleanStr(termsBaseExtra.legalEntityNameEn, 160);
            fallback.legalEntityAddress = cleanStr(termsBaseExtra.legalEntityAddress, 240);
            fallback.legalEmail = cleanStr(termsBaseExtra.legalEmail, 160);
          }
        }
      }
    } catch {
      // Fall back safely to defaults on read error without leaking internals
    }
  }

  const apiLang = resolvePublicApiLang(request);
  const allowBilingual = apiLang === 'vi' || (await isVerifiedAdminBilingualScope(request, env));
  let responseData: Record<string, string> = fallback;
  if (!allowBilingual) {
    responseData = stripViFieldsDeep(fallback);
    if (!responseData.title || containsVietnameseDiacritics(responseData.title)) {
      responseData.title = DEFAULT_EN_DOC_TITLES[docParam] || 'Terms of Service';
    }
    if (containsVietnameseDiacritics(responseData.content)) {
      responseData.content = '';
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      doc: docParam,
      data: responseData,
    }),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'public, max-age=60, s-maxage=300, stale-while-revalidate=600',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
};
