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

export const onRequestOptions: PagesFunction = async () =>
  new Response(null, { status: 204, headers: CORS_HEADERS });

/**
 * Public read-only Terms of Service CMS metadata endpoint (Edge-cached, zero migrations on read).
 * Selective projection: returns ONLY public legal metadata & optional CMS notices/addenda.
 */
export const onRequestGet: PagesFunction<Env> = async (context) => {
  const { env } = context;

  const fallback = {
    version: 'v2.0',
    effectiveDate: '2026-12-05',
    lastUpdatedLabelVi: 'Tháng 12, 2026',
    lastUpdatedLabelEn: 'December 2026',
    title: '',
    legalEntityNameVi: '',
    legalEntityNameEn: '',
    legalEntityAddress: '',
    legalEmail: '',
    customNoticeVi: '',
    customNoticeEn: '',
    customAddendumVi: '',
    customAddendumEn: '',
  };

  if (env?.DB) {
    try {
      const row = await env.DB.prepare(
        "SELECT value FROM system_settings WHERE key = 'wcg_admin_content_v4' LIMIT 1"
      ).first<{ value?: string }>();

      if (row?.value) {
        const items = JSON.parse(row.value);
        if (Array.isArray(items)) {
          const terms = items.find((i: any) => i && i.key === 'terms_of_service');
          if (terms) {
            const extra = terms.extraData && typeof terms.extraData === 'object' ? terms.extraData : {};
            fallback.title = cleanStr(terms.title, 160);
            fallback.version = cleanStr(extra.version, 32) || fallback.version;
            fallback.effectiveDate = cleanStr(extra.effectiveDate, 32) || fallback.effectiveDate;
            fallback.lastUpdatedLabelVi = cleanStr(extra.lastUpdatedLabelVi, 80) || fallback.lastUpdatedLabelVi;
            fallback.lastUpdatedLabelEn = cleanStr(extra.lastUpdatedLabelEn, 80) || fallback.lastUpdatedLabelEn;
            fallback.legalEntityNameVi = cleanStr(extra.legalEntityNameVi, 160);
            fallback.legalEntityNameEn = cleanStr(extra.legalEntityNameEn, 160);
            fallback.legalEntityAddress = cleanStr(extra.legalEntityAddress, 240);
            fallback.legalEmail = cleanStr(extra.legalEmail, 160);
            fallback.customNoticeVi = cleanStr(extra.customNoticeVi, 1500);
            fallback.customNoticeEn = cleanStr(extra.customNoticeEn, 1500);
            fallback.customAddendumVi = cleanStr(extra.customAddendumVi, 4000);
            fallback.customAddendumEn = cleanStr(extra.customAddendumEn, 4000);
          }
        }
      }
    } catch {
      // Fall back safely to defaults on read error without leaking internals
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      data: fallback,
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
