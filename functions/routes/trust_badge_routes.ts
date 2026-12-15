export interface TrustBadgeRouteEnv {
  DB?: D1Database;
}

function escapeXml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeBadgeStoreName(rawName: unknown): string {
  const cleaned = String(rawName ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, 32);
  return escapeXml(cleaned || 'Verified Store');
}

async function computeEtag(payload: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload));
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return `"tb-${hex.slice(0, 16)}"`;
}

function buildBadgeHeaders(etag: string): Record<string, string> {
  return {
    'Content-Type': 'image/svg+xml; charset=utf-8',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'Cache-Control': 'public, max-age=60, s-maxage=60, must-revalidate',
    'ETag': etag,
  };
}

function renderTrustBadgeSvg(params: {
  escapedName: string;
  tierLabel: string;
  accentColor: string;
  badgeBgColor: string;
  reputationScore: number;
  paidOrders: number;
  disputeRatePct: string;
  isRestricted: boolean;
}): string {
  const {
    escapedName,
    tierLabel,
    accentColor,
    badgeBgColor,
    reputationScore,
    paidOrders,
    disputeRatePct,
    isRestricted,
  } = params;

  const statusText = isRestricted ? 'RESTRICTED' : `${reputationScore}/100`;
  const metricsText = `${paidOrders} orders · ${disputeRatePct}% dispute`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="76" viewBox="0 0 320 76" role="img" aria-label="Universal Mall Trust Badge">
  <style>
    .title { font: 700 13px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; fill: #0f172a; }
    .sub { font: 500 11px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; fill: #475569; }
    .pill { font: 700 10px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; fill: #ffffff; }
    .brand { font: 700 9px -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; fill: #64748b; letter-spacing: 0.4px; }
  </style>
  <rect x="1" y="1" width="318" height="74" rx="12" fill="#ffffff" stroke="#e2e8f0" stroke-width="1.5"/>
  <rect x="10" y="12" width="48" height="52" rx="10" fill="${badgeBgColor}"/>
  <path d="M34 22l11 4.8v7.7c0 7.1-4.7 13.7-11 15.5-6.3-1.8-11-8.4-11-15.5v-7.7L34 22z" fill="${accentColor}"/>
  <path d="M29.5 35.5l3 3 6-6.2" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
  <text x="68" y="25" class="brand">UNIVERSAL MALL VERIFIED</text>
  <text x="68" y="43" class="title">${escapedName}</text>
  <text x="68" y="60" class="sub">${escapeXml(metricsText)}</text>
  <rect x="242" y="14" width="66" height="20" rx="10" fill="${accentColor}"/>
  <text x="275" y="27.5" text-anchor="middle" class="pill">${escapeXml(statusText)}</text>
  <text x="275" y="59" text-anchor="middle" class="brand">${escapeXml(tierLabel)}</text>
</svg>`;
}

export async function handleTrustBadgeRequest(
  request: Request,
  env: TrustBadgeRouteEnv,
  pathname: string
): Promise<Response | null> {
  const match = pathname.match(/^\/stores\/([^/]+)\/trust-badge\.svg$/);
  if (!match) return null;

  const method = request.method.toUpperCase();
  if (method !== 'GET' && method !== 'HEAD') {
    return new Response('Method Not Allowed', { status: 405, headers: { Allow: 'GET, HEAD' } });
  }

  let slug = '';
  try {
    slug = decodeURIComponent(match[1]).trim().toLowerCase();
  } catch {
    slug = match[1].trim().toLowerCase();
  }

  if (!slug || !env.DB) {
    const etag = await computeEtag(`missing:${slug}`);
    const headers = buildBadgeHeaders(etag);
    const svg = renderTrustBadgeSvg({
      escapedName: 'Store Not Found',
      tierLabel: 'UNAVAILABLE',
      accentColor: '#64748b',
      badgeBgColor: '#f1f5f9',
      reputationScore: 0,
      paidOrders: 0,
      disputeRatePct: '0.0',
      isRestricted: true,
    });
    return new Response(method === 'HEAD' ? null : svg, { status: 404, headers });
  }

  const seller = await env.DB.prepare(
    `SELECT id, name, slug, status, reputation_score,
            COALESCE(fraud_banned, 0) AS fraud_banned,
            COALESCE(is_vacation, 0) AS is_vacation,
            created_at
     FROM sellers
     WHERE slug = ? AND deleted_at IS NULL
     LIMIT 1`
  )
    .bind(slug)
    .first<{
      id: string;
      name: string;
      slug: string;
      status: string;
      reputation_score: number | null;
      fraud_banned: number;
      is_vacation: number;
      created_at: string;
    }>()
    .catch(() => null);

  if (!seller) {
    const etag = await computeEtag(`404:${slug}`);
    const headers = buildBadgeHeaders(etag);
    if (request.headers.get('if-none-match') === etag) {
      return new Response(null, { status: 304, headers });
    }
    const svg = renderTrustBadgeSvg({
      escapedName: 'Store Not Found',
      tierLabel: 'NOT FOUND',
      accentColor: '#64748b',
      badgeBgColor: '#f1f5f9',
      reputationScore: 0,
      paidOrders: 0,
      disputeRatePct: '0.0',
      isRestricted: true,
    });
    return new Response(method === 'HEAD' ? null : svg, { status: 404, headers });
  }

  const [ordersRow, disputesRow] = await Promise.all([
    env.DB.prepare(
      `SELECT COUNT(*) AS paid_orders
       FROM seller_orders
       WHERE seller_id = ? AND UPPER(status) IN ('PAID', 'COMPLETED') AND deleted_at IS NULL`
    )
      .bind(seller.id)
      .first<{ paid_orders?: number }>()
      .catch(() => ({ paid_orders: 0 })),
    env.DB.prepare(
      `SELECT COUNT(*) AS total_disputes,
              SUM(CASE WHEN UPPER(status) IN ('RESOLVED', 'CLOSED', 'REJECTED') THEN 1 ELSE 0 END) AS resolved_disputes
       FROM seller_disputes
       WHERE seller_id = ?`
    )
      .bind(seller.id)
      .first<{ total_disputes?: number; resolved_disputes?: number }>()
      .catch(() => ({ total_disputes: 0, resolved_disputes: 0 })),
  ]);

  const paidOrders = Math.max(0, Number(ordersRow?.paid_orders || 0));
  const totalDisputes = Math.max(0, Number(disputesRow?.total_disputes || 0));
  const resolvedDisputes = Math.max(0, Number(disputesRow?.resolved_disputes || 0));
  const disputeRatePct =
    paidOrders > 0 ? Math.min(100, (totalDisputes / paidOrders) * 100).toFixed(1) : '0.0';

  const score = Math.max(0, Math.min(100, Math.round(Number(seller.reputation_score ?? 75))));
  const upperStatus = String(seller.status || '').toUpperCase();
  const isRestricted =
    Number(seller.fraud_banned || 0) === 1 ||
    upperStatus === 'SUSPENDED' ||
    upperStatus === 'REJECTED' ||
    upperStatus === 'EXPIRED' ||
    upperStatus === 'DORMANT';

  let tierLabel = 'VERIFIED';
  let accentColor = '#059669';
  let badgeBgColor = '#ecfdf5';
  if (isRestricted) {
    tierLabel = 'RESTRICTED';
    accentColor = '#dc2626';
    badgeBgColor = '#fef2f2';
  } else if (upperStatus === 'TRIAL') {
    tierLabel = 'TRIAL SHOP';
    accentColor = '#d97706';
    badgeBgColor = '#fffbeb';
  } else if (score >= 90 && paidOrders >= 10) {
    tierLabel = 'TOP TRUST';
    accentColor = '#0284c7';
    badgeBgColor = '#f0f9ff';
  }

  const escapedName = sanitizeBadgeStoreName(seller.name);
  const etag = await computeEtag(
    `${seller.slug}|${escapedName}|${score}|${paidOrders}|${totalDisputes}|${resolvedDisputes}|${upperStatus}|${seller.fraud_banned}`
  );
  const headers = buildBadgeHeaders(etag);

  if (request.headers.get('if-none-match') === etag) {
    return new Response(null, { status: 304, headers });
  }

  const svg = renderTrustBadgeSvg({
    escapedName,
    tierLabel,
    accentColor,
    badgeBgColor,
    reputationScore: score,
    paidOrders,
    disputeRatePct,
    isRestricted,
  });

  return new Response(method === 'HEAD' ? null : svg, { status: 200, headers });
}
