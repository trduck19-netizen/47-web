/**
 * PLAN-10 Guide Subdomain Routing, Machine-Readable AI Playbooks & Guide SSR SEO
 */
import type { WorkerRouteContext } from './route_types';
import { DEFAULT_BRAND_IDENTITY, getBrandIdentity, serializeBrandForInlineScript } from '../services/brand_service';
import { DEFAULT_MARKETPLACE_CONFIG, getMarketplaceConfig } from '../services/marketplace_service';
import { getCatalogEpoch } from '../services/cache_service';
import { applyHtmlSecurityHeaders } from '../services/html_security_headers';
import { type ActiveSsrLang, getBcp47ForLang, isAdminRoutePath } from '../services/ssr_i18n_service';

export const GUIDE_CANONICAL_ORIGIN = 'https://guide-universal-mall.pages.dev';
export const STOREFRONT_CANONICAL_ORIGIN = 'https://universal-mall-shop.pages.dev';
const ADMIN_URL = 'https://admin-universal-mall.pages.dev/admin';
const LASTMOD = '2026-12-18';

const TRACKS: Record<string, string> = { g: 'getting-started', b: 'buyer', s: 'seller', a: 'ai-hub', t: 'trust-support' };
type MetaRow = readonly [slug: string, track: string, title: string, deepLink: string];

const GUIDE_META: readonly MetaRow[] = (
  'platform-overview|g|Platform Overview|/\n' +
  'register-login-passkey|g|Register, Login & Passkeys|/login\n' +
  'account-profile-security|g|Account Security & AI Keys|/account\n' +
  'search-filter-compare|b|Search, Filters & Payment Country|/store\n' +
  'product-trials-bundles|b|Product Trials & Digital Bundles|/store\n' +
  'vouchers-deal-hunter-missions|b|Vouchers, Deal Hunter & Missions|/deal-hunter\n' +
  'global-checkout-payments|b|Global Direct Checkout & Payments|/store\n' +
  'order-history-instant-delivery|b|Order History & 0s Delivery|/account\n' +
  'warranty-disputes-reviews|b|Warranty, Claims & Disputes|/account\n' +
  'bounties-p2p-chat-bots|b|Bounties, P2P, Chat & Bots|/peer-market\n' +
  'open-shop-studio-policies|s|Open Shop & Studio Policies|/seller\n' +
  'products-vault-r2-mcp|s|Products, AUTO_VAULT, R2 & MCP|/seller#/products\n' +
  'direct-payment-gateways|s|Direct Payment Gateways|/seller#/sepay\n' +
  'orders-disputes-shipping|s|Orders, Disputes & Shipping|/seller#/orders\n' +
  'growth-vouchers-ads-affiliate|s|Vouchers, Ads & Affiliate|/seller#/vouchers\n' +
  'telegram-discord-bots|s|Telegram & Discord Sales Bots|/seller#/telegram-bot\n' +
  'ai-quick-execute-hub|a|AI Quick-Execute Hub|/ai\n' +
  'ai-buyer-mcp-cookbook|a|Buyer MCP Cookbook (22 Tools)|/account\n' +
  'ai-seller-mcp-cookbook|a|Seller MCP Cookbook (22 Tools)|/seller#/api-keys\n' +
  'webhooks-openapi-automation|a|Outbound Webhooks & OpenAPI 3.1|/seller#/api-keys\n' +
  'trust-safety-legal-overview|t|Trust, Safety & Legal Overview|/terms\n' +
  'troubleshooting-faq|t|Troubleshooting & FAQ|/support'
)
  .split('\n')
  .map((line) => {
    const [slug, tk, title, deep] = line.split('|');
    return [slug, TRACKS[tk] || tk, title, deep] as const;
  });

export const GUIDE_SLUGS = GUIDE_META.map((m) => m[0]) as readonly string[];
const META_MAP = new Map<string, MetaRow>(GUIDE_META.map((m) => [m[0], m]));

const LANGS: readonly ActiveSsrLang[] = ['en', 'vi', 'zh', 'th', 'lo', 'ru'];
const OG_LOCALE: Record<ActiveSsrLang, string> = { en: 'en_US', vi: 'vi_VN', zh: 'zh_CN', th: 'th_TH', lo: 'lo_LA', ru: 'ru_RU' };
const PORTAL_COPY: Record<ActiveSsrLang, readonly [string, string, string]> = {
  en: ['Guide & AI Hub', 'AI Hub', 'Guide'],
  vi: ['Guide & AI Hub', 'AI Hub', 'Guide'],
  zh: ['官方指南', 'AI中心', '指南'],
  th: ['คู่มือ', 'ศูนย์ AI', 'คู่มือ'],
  lo: ['ຄູ່ມື', 'ສູນ AI', 'ຄູ່ມື'],
  ru: ['Гайд', 'AI-хаб', 'Гайд'],
};

const ROUTE_RE = /^\/(?:(?:vi|en|zh|th|lo|ru)\/)?(?:guide|huong-dan|ai)(?:\/|$)/i;
const LANG_RE = /^\/(vi|en|zh|th|lo|ru)(?:\/(.*))?$/i;
const EXT_RE = /\.[a-z0-9]{1,8}$/i;
const SKIP_PFX = ['/api', '/.well-known/', '/openapi/', '/sync-bridge', '/assets/', '/game_icons/', '/ai-guide/', '/download/', '/templates/', '/fonts/'];
const SKIP_EX = new Set(['/llms.txt', '/llms-full.txt', '/manifest.json', '/sw.js']);
const MD_CT = 'text/markdown; charset=utf-8';
const C300 = 'public, max-age=300';
const AI_MAP: Record<string, readonly [string, string]> = {
  '/ai.md': ['/ai-guide/quickstart.md', MD_CT],
  '/ai/buyer-mcp.md': ['/ai-guide/buyer-mcp.md', MD_CT],
  '/ai/seller-mcp.md': ['/ai-guide/seller-mcp.md', MD_CT],
  '/ai/playbook.json': ['/ai-guide/playbook.json', 'application/json; charset=utf-8'],
};

const GUIDE_PAGES_HOST_RE = /^(?:[a-z0-9-]+\.)?(?:guide|docs)-universal-mall\.pages\.dev$/;
const GUIDE_SUBDOMAIN_HOST_RE = /^(?:guide|docs|help)\.[a-z0-9-]+(?:\.[a-z0-9-]+)*$/;

export function isGuideHost(hostname: string): boolean {
  const h = String(hostname || '').trim().toLowerCase().split(':')[0].replace(/\.+$/, '');
  if (!h || h.includes('admin')) return false;
  return GUIDE_PAGES_HOST_RE.test(h) || GUIDE_SUBDOMAIN_HOST_RE.test(h);
}

export function isGuideRoutePath(pathname: string): boolean {
  return ROUTE_RE.test(String(pathname || '').trim());
}

const isAdminHost = (h: string): boolean => /(?:admin-(?:universal-mall|(?:test-)?code-game-shop)|^admin\.)/i.test(String(h || '').trim().split(':')[0]);
const esc = (v: unknown): string => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/[\r\n\0]+/g, ' ');
const deepUrl = (d: string): string => `${d === '/ai' ? GUIDE_CANONICAL_ORIGIN : STOREFRONT_CANONICAL_ORIGIN}${d}`;

const canonPath = (kind: 'home' | 'ai' | 'article', lang: ActiveSsrLang, slug?: string): string => {
  const p = lang === 'en' ? '' : `/${lang}`;
  if (kind === 'home') return p ? `${p}/` : '/';
  if (kind === 'ai') return `${p}/ai`;
  const s = encodeURIComponent(slug || 'platform-overview');
  return lang === 'vi' ? `/vi/huong-dan/${s}` : `${p}/guide/${s}`;
};

const txtRes = (body: string, status: number, ct: string, cache: string, isHead: boolean, extra?: Record<string, string>): Response =>
  new Response(isHead ? null : body, { status, headers: { 'Content-Type': ct, 'Cache-Control': cache, 'X-Content-Type-Options': 'nosniff', ...(extra || {}) } });

function fallbackAi(asset: string): string {
  if (asset.endsWith('.json')) {
    return JSON.stringify({ version: '1.0.0', guide_origin: GUIDE_CANONICAL_ORIGIN, storefront_origin: STOREFRONT_CANONICAL_ORIGIN, mcp_protocol_version: '2025-03-26' });
  }
  return `# Universal Mall AI Playbook\n- Guide: ${GUIDE_CANONICAL_ORIGIN}\n- Buyer MCP: ${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/buyer\n- Seller MCP: ${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/seller\n`;
}

async function serveAiAsset(req: Request, env: WorkerRouteContext['env'], asset: string, ct: string, isHead: boolean, vary = false): Promise<Response> {
  let body: string | null = null;
  if (env.ASSETS?.fetch) {
    try {
      const r = await env.ASSETS.fetch(new Request(new URL(asset, req.url).toString(), { method: 'GET' }));
      if (r.status === 200 && !(r.headers.get('content-type') || '').toLowerCase().includes('text/html')) {
        const txt = await r.text();
        const t = txt.trimStart();
        if (txt && !/^<!doctype\s+html|^<html\b/i.test(t) && (!asset.endsWith('.json') || t.startsWith('{'))) body = txt;
      } else r.body?.cancel?.().catch(() => {});
    } catch {}
  }
  return txtRes(body ?? fallbackAi(asset), 200, ct, C300, isHead, { 'Access-Control-Allow-Origin': '*', ...(vary ? { Vary: 'Accept' } : {}) });
}

function parseTarget(pathname: string, guideHost: boolean): { kind: 'home' | 'ai' | 'article' | 'not-found' | 'bad-encoding'; lang: ActiveSsrLang; slug?: string; raw?: string } {
  const m = LANG_RE.exec(pathname);
  let lang: ActiveSsrLang = m ? (m[1].toLowerCase() as ActiveSsrLang) : 'en';
  const rest = m ? `/${(m[2] || '').replace(/^\/+|\/+$/g, '')}` : pathname.replace(/\/+$/, '') || '/';
  const lr = rest.toLowerCase();
  if (!m && (lr === '/huong-dan' || lr.startsWith('/huong-dan/'))) lang = 'vi';
  if (lr === '/' || lr === '/guide' || lr === '/huong-dan') return { kind: 'home', lang };
  if (lr === '/ai') return { kind: 'ai', lang };
  const seg = /^\/(?:guide|huong-dan)\/([^/]+)$/i.exec(rest)?.[1] ?? (guideHost ? /^\/([^/]+)$/.exec(rest)?.[1] : undefined);
  if (seg !== undefined) {
    try {
      const dec = decodeURIComponent(seg).trim().toLowerCase();
      return META_MAP.has(dec) ? { kind: 'article', lang, slug: dec } : { kind: 'not-found', lang, raw: dec.slice(0, 80) };
    } catch {
      return { kind: 'bad-encoding', lang, raw: seg.slice(0, 80) };
    }
  }
  return { kind: 'not-found', lang, raw: rest.slice(1, 81) };
}

const setHead = (html: string, re: RegExp, rep: string): string =>
  re.test(html) ? html.replace(re, () => rep) : html.includes('</head>') ? html.replace('</head>', () => `  ${rep}\n</head>`) : html;

export interface GuideProtectionRuntimeConfig {
  protectionWindowEnabled: boolean;
  digitalProtectionHours: number;
  physicalProtectionHours: number;
}

function resolveGuideArticleTitle(
  slug: string,
  baseTitle: string,
  guideCfg: GuideProtectionRuntimeConfig
): string {
  if (slug === 'warranty-disputes-reviews' && guideCfg.protectionWindowEnabled) {
    return `Warranty, ${guideCfg.digitalProtectionHours}h/${guideCfg.physicalProtectionHours}h Protection & Disputes`;
  }
  return baseTitle;
}

export async function handleGuideRoutes(routeCtx: WorkerRouteContext): Promise<Response | null> {
  const { request, env, url, pathname, method } = routeCtx;
  const lp = pathname.toLowerCase();
  if (SKIP_EX.has(lp) || SKIP_PFX.some((p) => lp.startsWith(p)) || /^\/(?:stores|gian-hang)\/[^/]+\/llms\.txt$/i.test(lp) || isAdminHost(url.hostname)) return null;

  const guideHost = isGuideHost(url.hostname);
  const isGetHead = method === 'GET' || method === 'HEAD';
  const isHead = method === 'HEAD';

  if (guideHost && isAdminRoutePath(pathname)) {
    return new Response(null, { status: 302, headers: { Location: ADMIN_URL, 'X-Robots-Tag': 'noindex, nofollow', 'Cache-Control': 'no-store' } });
  }

  if (guideHost && lp === '/robots.txt' && isGetHead) {
    const rules = 'Allow: /\nAllow: /ai.md\nAllow: /ai/playbook.json\nAllow: /ai/buyer-mcp.md\nAllow: /ai/seller-mcp.md\nAllow: /llms.txt\nAllow: /.well-known/ucp\nDisallow: /admin\nDisallow: /api/';
    const bots = ['*', 'Google-Extended', 'GPTBot', 'ChatGPT-User', 'OAI-SearchBot', 'ClaudeBot', 'PerplexityBot'];
    return txtRes(bots.map((b) => `User-agent: ${b}\n${rules}`).join('\n\n') + `\n\nSitemap: ${url.origin}/sitemap.xml\n`, 200, 'text/plain; charset=utf-8', 'public, max-age=3600', isHead);
  }

  if (guideHost && (lp === '/sitemap.xml' || lp === '/sitemap') && isGetHead) {
    const rows: string[] = [];
    const add = (p: string, pr: string) => rows.push(`  <url><loc>${GUIDE_CANONICAL_ORIGIN}${p}</loc><lastmod>${LASTMOD}</lastmod><changefreq>weekly</changefreq><priority>${pr}</priority></url>`);
    for (const l of LANGS) {
      add(canonPath('home', l), l === 'en' ? '1.0' : '0.9');
      add(canonPath('ai', l), l === 'en' ? '0.95' : '0.85');
      for (const s of GUIDE_SLUGS) add(canonPath('article', l, s), l === 'en' ? '0.85' : '0.75');
    }
    return txtRes(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${rows.join('\n')}\n</urlset>\n`, 200, 'application/xml; charset=utf-8', C300, isHead);
  }

  const aiHit = AI_MAP[lp];
  if (aiHit) {
    if (method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS', 'Access-Control-Allow-Headers': 'Accept, Content-Type', 'Access-Control-Max-Age': '86400' } });
    if (isGetHead) return serveAiAsset(request, env, aiHit[0], aiHit[1], isHead);
  }

  if (EXT_RE.test(pathname) || (!guideHost && !isGuideRoutePath(pathname)) || !isGetHead) return null;

  const target = parseTarget(pathname, guideHost);
  const mpCfg = env.DB
    ? await getMarketplaceConfig(env.DB).catch(() => DEFAULT_MARKETPLACE_CONFIG)
    : DEFAULT_MARKETPLACE_CONFIG;
  const guideCfg: GuideProtectionRuntimeConfig = {
    protectionWindowEnabled: mpCfg.guide_protection_window_enabled === true,
    digitalProtectionHours: mpCfg.guide_digital_protection_hours,
    physicalProtectionHours: mpCfg.guide_physical_protection_hours,
  };

  if ((request.headers.get('Accept') || '').toLowerCase().includes('text/markdown')) {
    const ex = { 'Access-Control-Allow-Origin': '*', Vary: 'Accept' };
    if (target.kind === 'bad-encoding') return txtRes('# 400 Invalid Guide Slug\n', 400, MD_CT, 'no-store', isHead, ex);
    if (target.kind === 'not-found') return txtRes(`# 404 Guide Not Found\n\n\`${String(target.raw || '').replace(/[`\r\n]/g, '')}\` not found.\n`, 404, MD_CT, 'public, max-age=60', isHead, ex);
    if (target.kind === 'article' && target.slug) {
      const [slug, track, baseTitle, deep] = META_MAP.get(target.slug)!;
      const resolvedTitle = resolveGuideArticleTitle(slug, baseTitle, guideCfg);
      return txtRes(`# ${resolvedTitle}\n- Slug: \`${slug}\`\n- Track: \`${track}\`\n- Canonical: ${GUIDE_CANONICAL_ORIGIN}${canonPath('article', target.lang, slug)}\n- Portal: ${deepUrl(deep)}\n- AI: ${GUIDE_CANONICAL_ORIGIN}/ai.md\n`, 200, MD_CT, C300, isHead, ex);
    }
    return serveAiAsset(request, env, '/ai-guide/quickstart.md', MD_CT, isHead, true);
  }

  if (/^\/huong-dan(?:\/|$)/i.test(pathname) && target.kind !== 'bad-encoding') {
    const cleanRest = pathname.replace(/^\/huong-dan/i, '/huong-dan').replace(/\/+$/, '');
    return new Response(null, { status: 301, headers: { Location: `${url.origin}/vi${cleanRest}${url.search}`, 'Cache-Control': C300, Vary: 'Accept' } });
  }

  const [brand, epoch] = await Promise.all([
    env.DB ? getBrandIdentity(env.DB).catch(() => DEFAULT_BRAND_IDENTITY) : Promise.resolve(DEFAULT_BRAND_IDENTITY),
    env.DB ? getCatalogEpoch(env.DB).catch(() => '0') : Promise.resolve('0'),
  ]);

  let html = '';
  if (env.ASSETS?.fetch) {
    try {
      let r = await env.ASSETS.fetch(new Request(new URL('/index.html', request.url).toString(), { method: 'GET' }));
      if (r.status !== 200) {
        r.body?.cancel?.().catch(() => {});
        r = await env.ASSETS.fetch(new Request(new URL('/', request.url).toString(), { method: 'GET' }));
      }
      if (r.status === 200) html = await r.text();
      else r.body?.cancel?.().catch(() => {});
    } catch {}
  }
  if (!html) html = '<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8" /><title>Guide</title></head><body><div id="root"></div></body></html>';

  const lang = target.lang;
  const brandName = String(brand?.brandName || DEFAULT_BRAND_IDENTITY.brandName);
  const [homeT, aiT, sfx] = PORTAL_COPY[lang] || PORTAL_COPY.en;
  const bcp47 = getBcp47ForLang(lang);
  const art = target.kind === 'article' && target.slug ? META_MAP.get(target.slug) : undefined;
  const artTitle = art ? resolveGuideArticleTitle(art[0], art[2], guideCfg) : '';
  const kind: 'home' | 'ai' | 'article' = art ? 'article' : target.kind === 'ai' ? 'ai' : 'home';
  const isMissing = target.kind === 'not-found' || target.kind === 'bad-encoding';

  const title = isMissing ? `Guide Not Found | ${brandName}` : art ? `${artTitle} — ${sfx} | ${brandName}` : `${kind === 'ai' ? aiT : homeT} | ${brandName}`;
  const desc = art
    ? `${artTitle} guide for ${brandName} (${art[1]} track).`
    : kind === 'ai'
      ? `AI Quickstart, Buyer MCP (22), Seller MCP (22), sandbox & webhooks for ${brandName}.`
      : `6-language handbook for Buyers, Sellers & AI Agents on ${brandName}.`;
  const canonUrl = `${GUIDE_CANONICAL_ORIGIN}${canonPath(kind, lang, art?.[0])}`;
  const enUrl = `${GUIDE_CANONICAL_ORIGIN}${canonPath(kind, 'en', art?.[0])}`;
  const robots = isMissing ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1';

  const alts = [
    `<link rel="canonical" href="${esc(canonUrl)}" />`,
    ...LANGS.map((c) => `  <link rel="alternate" hreflang="${c}" href="${esc(`${GUIDE_CANONICAL_ORIGIN}${canonPath(kind, c, art?.[0])}`)}" />`),
    `  <link rel="alternate" hreflang="x-default" href="${esc(enUrl)}" />`,
  ].join('\n');

  const pub = { '@type': 'Organization', name: brandName, url: STOREFRONT_CANONICAL_ORIGIN };
  const graph = art
    ? [
        { '@type': 'TechArticle', headline: artTitle, description: desc, url: canonUrl, inLanguage: bcp47, dateModified: LASTMOD, mainEntityOfPage: canonUrl, publisher: pub },
        { '@type': 'HowTo', name: artTitle, description: desc, inLanguage: bcp47, url: canonUrl, step: [{ '@type': 'HowToStep', name: 'Open portal', url: deepUrl(art[3]) }] },
      ]
    : [{ '@type': kind === 'ai' ? 'TechArticle' : 'WebSite', name: title, headline: title, description: desc, url: canonUrl, inLanguage: bcp47, dateModified: LASTMOD, publisher: pub }];

  const ld = JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');

  html = /<html\b[^>]*\blang=/i.test(html) ? html.replace(/<html\b([^>]*?)\blang=["'][^"']*["']/i, `<html$1lang="${lang}"`) : html.replace(/<html\b/i, `<html lang="${lang}"`);
  if (lang !== 'vi' && !/<html\b[^>]*\btranslate="no"/i.test(html)) html = html.replace(/<html\b/i, '<html translate="no"');
  html = html.replace(/<link\s+rel="alternate"\s+hreflang="[^"]*"\s+href="[^"]*"\s*\/?>\s*/gi, '').replace(/<script\s+type=["']application\/ld\+json["']>[\s\S]*?<\/script>\s*/gi, '');
  html = setHead(html, /<title>.*?<\/title>/i, `<title>${esc(title)}</title>`);
  html = setHead(html, /<link\s+rel="canonical"\s+href=".*?"\s*\/?>/i, alts);

  const metas: readonly [string, string, string][] = [
    ['name', 'description', esc(desc)],
    ['name', 'robots', robots],
    ['property', 'og:site_name', esc(brandName)],
    ['property', 'og:title', esc(title)],
    ['property', 'og:description', esc(desc)],
    ['property', 'og:url', esc(canonUrl)],
    ['property', 'og:locale', OG_LOCALE[lang] || 'en_US'],
    ['name', 'twitter:domain', 'guide-universal-mall.pages.dev'],
    ['name', 'twitter:title', esc(title)],
    ['name', 'twitter:description', esc(desc)],
    ['name', 'twitter:url', esc(canonUrl)],
  ];
  for (const [a, k, v] of metas) {
    html = setHead(html, new RegExp(`<meta\\s+${a}="${k}"\\s+content=".*?"\\s*\\/?>`, 'i'), `<meta ${a}="${k}" content="${v}" />`);
  }
  if (html.includes('</head>')) {
    const safeGuideCfgJson = JSON.stringify(guideCfg).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
    html = html.replace('</head>', () => `  <script type="application/ld+json">${ld}</script>\n  <script>window.__WCG_BRAND__=${serializeBrandForInlineScript(brand, { includeVi: lang === 'vi' })};window.__WCG_GUIDE_CONFIG__=${safeGuideCfgJson};</script>\n</head>`);
  }

  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Content-Language': bcp47,
    'Cache-Control': 'private, no-cache',
    'CDN-Cache-Control': 'no-store',
    Vary: 'Accept',
    'X-Catalog-Epoch': epoch,
  });
  applyHtmlSecurityHeaders(headers, pathname, url);
  return new Response(isHead ? null : html, { status: target.kind === 'bad-encoding' ? 400 : 200, headers });
}
