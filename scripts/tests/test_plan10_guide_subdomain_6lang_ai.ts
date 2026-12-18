/**
 * Suite #133: PLAN-10 Dedicated Guide Subdomain, 6-Language Documentation & AI Quick-Execute Hub
 *
 * Verifies:
 *  - T1: Catalog & MCP SSOT Parity (5 tracks, 22 guides synced 1:1 with guide_routes.ts,
 *        22 Buyer MCP tools, 22 Seller MCP tools, 6 MCP prompts, 4 outbound webhooks, 6 error codes).
 *  - T2: 6 Full-Language Guide Packs (guide-{en,vi,zh,th,lo,ru}.json: UTF-8 no-BOM, < 300 KiB,
 *        exact 643 leaf & placeholder symmetry, 0 missing guide/track/aiHub keys, 0 legal neutrality
 *        hits across all 6 packs + 4 public/ai-guide/* artifacts, and Rule 10 placeholder-only secrets).
 *  - T3: Edge Subdomain & AI Machine Endpoints in guide_routes.ts (D1-optional env.DB = undefined
 *        AND live D1 brand injection via real production DDL createProdSchemaD1Harness() closed in finally).
 *  - T4: /llms.txt & /.well-known/ucp Guide Cross-Linking on both Storefront and Guide hosts.
 *  - T5: Frontend Routing, UI Hygiene & Line Ceilings (guideRouting.ts across 6 langs x 2 hosts,
 *        GuidePortalApp/AiQuickExecuteHub/GuideSearchModal invariants, cross-links in 4 views,
 *        src/App.tsx <= 1,350, functions/_worker.ts <= 3,200, public/_headers, public/robots.txt).
 *  - T6: CI/Deploy 3rd Subdomain Contracts (ci-deploy-pages.yml, deploy-all.mjs, verify-pages-release.mjs).
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { createProdSchemaD1Harness } from '../lib/d1-schema-test-helper.mjs';
import { scanProseForLegalNeutrality } from '../check-legal-neutrality.mjs';
import { parseVerifyCliArgs } from '../verify-pages-release.mjs';

import worker from '../../functions/_worker';
import {
  GUIDE_CANONICAL_ORIGIN as ROUTE_GUIDE_ORIGIN,
  GUIDE_SLUGS as ROUTE_GUIDE_SLUGS,
  STOREFRONT_CANONICAL_ORIGIN as ROUTE_STOREFRONT_ORIGIN,
  handleGuideRoutes,
  isGuideHost as isWorkerGuideHost,
  isGuideRoutePath,
} from '../../functions/routes/guide_routes';
import { handleAgentProtocolRoutes } from '../../functions/routes/agent_protocol_routes';
import { BUYER_MCP_PROMPTS, BUYER_MCP_TOOLS } from '../../functions/routes/mcp_buyer_routes';
import { SELLER_MCP_PROMPTS, SELLER_MCP_TOOLS } from '../../functions/routes/mcp_seller_routes';
import { SELLER_EVENT_WEBHOOK_TYPES } from '../../functions/services/seller_event_webhook_service';
import {
  BRAND_IDENTITY_SETTING_KEY,
  DEFAULT_BRAND_IDENTITY,
  invalidateBrandIdentityCache,
} from '../../functions/services/brand_service';
import {
  CATALOG_EPOCH_SETTING_KEY,
  resetCatalogEpochMicroCacheForTests,
} from '../../functions/services/cache_service';

import {
  AI_BUYER_MCP_TOOLS,
  AI_DISCOVERY_ENDPOINTS,
  AI_ERROR_CODES,
  AI_MCP_PROMPTS,
  AI_SELLER_MCP_TOOLS,
  AI_WEBHOOK_EVENTS,
  GUIDE_ARTICLES,
  GUIDE_SLUGS,
  GUIDE_SLUG_SET,
  GUIDE_TRACKS,
} from '../../src/guide/guideCatalog';
import {
  GUIDE_CANONICAL_ORIGIN,
  GUIDE_SUPPORTED_LANGS,
  STOREFRONT_CANONICAL_ORIGIN,
  buildExternalGuideUrl,
  buildGuidePath,
  buildStorefrontDeepLink,
  isGuideHost as isFrontendGuideHost,
  isGuidePathname,
  parseGuideRoute,
  type GuideRouteTarget,
} from '../../src/guide/guideRouting';

const REPO_ROOT = process.cwd();
const readRepoFile = (relPath: string): string =>
  fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

const noopCtx: any = {
  waitUntil: (_p: Promise<unknown>) => {},
  passThroughOnException: () => {},
};

const SAFE_SECRET_PLACEHOLDER_RE =
  /^(?:wcg_sample_0{16,}|whsec_sample_0{16,}|wcg_(?:[a-z]+_)+CHANGE_ME|whsec_CHANGE_ME|YOUR_SELLER_API_KEY)$/;

const RULE10_SECRET_PATTERNS: readonly { name: string; regex: RegExp }[] = [
  { name: 'internal_api_key', regex: /wcg_(?:[a-z]+_)+[0-9a-fA-F]{24,}/g },
  { name: 'webhook_secret', regex: /whsec_[A-Za-z0-9_-]{24,}/g },
  { name: 'telegram_bot_token', regex: /[0-9]{8,10}:[A-Za-z0-9_-]{35}/g },
  {
    name: 'private_key_block',
    regex: new RegExp(['BEGIN ', '(RSA |OPENSSH |EC )?', 'PRIVATE KEY'].join(''), 'g'),
  },
];

let passed = 0;
let failed = 0;

async function runStep(name: string, fn: () => Promise<void> | void): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS [${passed}]: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error(err);
  }
}

function flattenLocaleLeaves(
  node: unknown,
  prefix = '',
  out: Record<string, string> = {}
): Record<string, string> {
  if (typeof node === 'string') {
    out[prefix] = node;
    return out;
  }
  if (node && typeof node === 'object' && !Array.isArray(node)) {
    for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
      const next = prefix ? `${prefix}.${k}` : k;
      flattenLocaleLeaves(v, next, out);
    }
  }
  return out;
}

function extractPlaceholders(value: string): string[] {
  return [...new Set(String(value).match(/\{[a-zA-Z0-9_]+\}/g) || [])].sort();
}

function scanRule10Text(label: string, text: string): string[] {
  const hits: string[] = [];
  for (const rule of RULE10_SECRET_PATTERNS) {
    rule.regex.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = rule.regex.exec(text)) !== null) {
      if (!SAFE_SECRET_PLACEHOLDER_RE.test(m[0])) {
        hits.push(`${label}:${rule.name}`);
      }
    }
  }
  return hits;
}

function createRealDiskAssetsMock(): { fetch: (req: Request) => Promise<Response> } {
  const indexHtml = readRepoFile('index.html');
  const aiGuideContentTypes: Record<string, string> = {
    '/ai-guide/quickstart.md': 'text/markdown; charset=utf-8',
    '/ai-guide/buyer-mcp.md': 'text/markdown; charset=utf-8',
    '/ai-guide/seller-mcp.md': 'text/markdown; charset=utf-8',
    '/ai-guide/playbook.json': 'application/json; charset=utf-8',
  };
  return {
    async fetch(req: Request): Promise<Response> {
      const u = new URL(req.url);
      if (u.pathname === '/index.html' || u.pathname === '/') {
        return new Response(indexHtml, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
      const ct = aiGuideContentTypes[u.pathname];
      if (ct) {
        const diskPath = path.join(REPO_ROOT, 'public', u.pathname.replace(/^\/+/, ''));
        if (fs.existsSync(diskPath)) {
          return new Response(fs.readFileSync(diskPath, 'utf8'), {
            status: 200,
            headers: { 'Content-Type': ct },
          });
        }
      }
      return new Response('Not Found', {
        status: 404,
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    },
  };
}

function buildRouteCtx(urlStr: string, env: Record<string, unknown>, init?: RequestInit): any {
  const request = new Request(urlStr, init);
  const url = new URL(request.url);
  return {
    request,
    env,
    ctx: noopCtx,
    context: undefined,
    url,
    pathname: url.pathname,
    method: request.method.toUpperCase(),
  };
}

async function main(): Promise<void> {
  console.log('=== Suite #133: PLAN-10 Guide Subdomain, 6-Language Docs & AI Quick-Execute Hub ===');

  // -------------------------------------------------------------------------
  // T1 — Catalog & MCP SSOT Parity
  // -------------------------------------------------------------------------
  await runStep(
    'T1: Catalog & MCP SSOT Parity (5 tracks, 22 guides, 22 buyer + 22 seller MCP tools, 6 prompts, 4 webhooks, 6 errors)',
    () => {
      assert.equal(GUIDE_CANONICAL_ORIGIN, 'https://guide-universal-mall.pages.dev');
      assert.equal(STOREFRONT_CANONICAL_ORIGIN, 'https://universal-mall-shop.pages.dev');
      assert.equal(ROUTE_GUIDE_ORIGIN, GUIDE_CANONICAL_ORIGIN);
      assert.equal(ROUTE_STOREFRONT_ORIGIN, STOREFRONT_CANONICAL_ORIGIN);

      // 5 tracks
      assert.equal(GUIDE_TRACKS.length, 5, 'GUIDE_TRACKS must contain exactly 5 tracks');
      assert.deepEqual(
        GUIDE_TRACKS.map((t) => t.id),
        ['getting-started', 'buyer', 'seller', 'ai-hub', 'trust-support']
      );
      assert.deepEqual(
        GUIDE_TRACKS.map((t) => t.order),
        [1, 2, 3, 4, 5]
      );
      const trackIdSet = new Set(GUIDE_TRACKS.map((t) => t.id));

      // 22 guides & exact 1:1 slug parity with functions/routes/guide_routes.ts
      assert.equal(GUIDE_ARTICLES.length, 22, 'GUIDE_ARTICLES must contain exactly 22 guides');
      assert.equal(GUIDE_SLUGS.length, 22);
      assert.equal(GUIDE_SLUG_SET.size, 22);
      assert.equal(ROUTE_GUIDE_SLUGS.length, 22, 'guide_routes.ts GUIDE_SLUGS must contain exactly 22 slugs');
      assert.deepEqual(
        [...GUIDE_SLUGS],
        [...ROUTE_GUIDE_SLUGS],
        'src/guide/guideCatalog.ts GUIDE_SLUGS must match functions/routes/guide_routes.ts GUIDE_SLUGS 1:1'
      );

      const seenIds = new Set<string>();
      const seenKeyIds = new Set<string>();
      for (let i = 0; i < GUIDE_ARTICLES.length; i++) {
        const art = GUIDE_ARTICLES[i];
        assert.equal(art.order, i + 1, `Article ${art.slug} order mismatch`);
        assert.ok(!seenIds.has(art.id), `Duplicate article id: ${art.id}`);
        assert.ok(!seenKeyIds.has(art.keyId), `Duplicate article keyId: ${art.keyId}`);
        seenIds.add(art.id);
        seenKeyIds.add(art.keyId);
        assert.ok(trackIdSet.has(art.trackId), `Unknown trackId ${art.trackId} on ${art.slug}`);
        assert.ok(art.stepCount >= 4 && art.stepCount <= 6, `Invalid stepCount on ${art.slug}`);
        assert.ok(art.troubleshootCount >= 2, `Invalid troubleshootCount on ${art.slug}`);
        for (const rel of art.relatedSlugs) {
          assert.ok(GUIDE_SLUG_SET.has(rel), `Broken relatedSlug "${rel}" on ${art.slug}`);
          assert.notEqual(rel, art.slug, `Self-referencing relatedSlug on ${art.slug}`);
        }
      }

      // 22 Buyer MCP tools 1:1 parity with functions/routes/mcp_buyer_routes.ts
      assert.equal(AI_BUYER_MCP_TOOLS.length, 22, 'AI_BUYER_MCP_TOOLS must contain 22 tools');
      assert.equal(BUYER_MCP_TOOLS.length, 22, 'mcp_buyer_routes.ts BUYER_MCP_TOOLS must contain 22 tools');
      assert.deepEqual(
        AI_BUYER_MCP_TOOLS.map((t) => t.name),
        BUYER_MCP_TOOLS.map((t) => t.name),
        'AI_BUYER_MCP_TOOLS must match BUYER_MCP_TOOLS 1:1'
      );

      // 22 Seller MCP tools 1:1 parity with functions/routes/mcp_seller_routes.ts
      assert.equal(AI_SELLER_MCP_TOOLS.length, 22, 'AI_SELLER_MCP_TOOLS must contain 22 tools');
      assert.equal(SELLER_MCP_TOOLS.length, 22, 'mcp_seller_routes.ts SELLER_MCP_TOOLS must contain 22 tools');
      assert.deepEqual(
        AI_SELLER_MCP_TOOLS.map((t) => t.name),
        SELLER_MCP_TOOLS.map((t) => t.name),
        'AI_SELLER_MCP_TOOLS must match SELLER_MCP_TOOLS 1:1'
      );

      // 6 MCP prompts (3 buyer + 3 seller) 1:1 parity
      assert.equal(AI_MCP_PROMPTS.length, 6, 'AI_MCP_PROMPTS must contain 6 prompts');
      assert.deepEqual(
        AI_MCP_PROMPTS.filter((p) => p.role === 'buyer').map((p) => p.name),
        BUYER_MCP_PROMPTS.map((p) => p.name),
        'Buyer prompts must match BUYER_MCP_PROMPTS 1:1'
      );
      assert.deepEqual(
        AI_MCP_PROMPTS.filter((p) => p.role === 'seller').map((p) => p.name),
        SELLER_MCP_PROMPTS.map((p) => p.name),
        'Seller prompts must match SELLER_MCP_PROMPTS 1:1'
      );

      // 4 Outbound webhook event types 1:1 parity
      assert.equal(AI_WEBHOOK_EVENTS.length, 4, 'AI_WEBHOOK_EVENTS must contain 4 event types');
      assert.deepEqual(
        AI_WEBHOOK_EVENTS.map((w) => w.event),
        [...SELLER_EVENT_WEBHOOK_TYPES],
        'AI_WEBHOOK_EVENTS must match SELLER_EVENT_WEBHOOK_TYPES 1:1'
      );

      // 6 Deterministic error codes
      assert.equal(AI_ERROR_CODES.length, 6, 'AI_ERROR_CODES must contain 6 error codes');
      assert.deepEqual(
        AI_ERROR_CODES.map((e) => `${e.status}:${e.code}`),
        [
          '401:UNAUTHORIZED',
          '403:DEVICE_LIMIT_EXCEEDED',
          '403:INTERACTIVE_SESSION_REQUIRED',
          '409:CONFLICT',
          '429:RATE_LIMITED',
          '503:SERVICE_UNAVAILABLE',
        ]
      );
      assert.ok(AI_DISCOVERY_ENDPOINTS.length >= 10, 'AI_DISCOVERY_ENDPOINTS must expose discovery routes');
    }
  );

  // -------------------------------------------------------------------------
  // T2 — 6 Full-Language Guide Packs & Guardrails
  // -------------------------------------------------------------------------
  await runStep(
    'T2: 6 Full-Language Guide Packs (UTF-8 no-BOM, <300 KiB, 646 leaves + placeholders, 0 missing guide keys, 0 legal neutrality / Rule 10 hits)',
    () => {
      const langs = ['en', 'vi', 'zh', 'th', 'lo', 'ru'] as const;
      const MAX_PACK_BYTES = 300 * 1024;
      const leavesByLang: Record<string, Record<string, string>> = {};
      const parsedByLang: Record<string, any> = {};

      for (const lang of langs) {
        const rel = `src/locales/packs/guide-${lang}.json`;
        const abs = path.join(REPO_ROOT, rel);
        assert.ok(fs.existsSync(abs), `Missing guide locale pack: ${rel}`);

        const rawBuf = fs.readFileSync(abs);
        assert.ok(
          !(rawBuf[0] === 0xef && rawBuf[1] === 0xbb && rawBuf[2] === 0xbf),
          `${rel} must be UTF-8 without BOM`
        );
        assert.ok(
          rawBuf.length < MAX_PACK_BYTES,
          `${rel} size ${rawBuf.length} B exceeds 300 KiB budget (${MAX_PACK_BYTES} B)`
        );

        const text = rawBuf.toString('utf8');
        const parsed = JSON.parse(text);
        parsedByLang[lang] = parsed;

        const leaves = flattenLocaleLeaves(parsed);
        const leafCount = Object.keys(leaves).length;
        assert.equal(leafCount, 646, `${rel} must contain exactly 646 leaves, got ${leafCount}`);
        leavesByLang[lang] = leaves;

        // Legal neutrality check across entire pack
        const legalHits = scanProseForLegalNeutrality(text, { label: rel });
        assert.equal(
          legalHits.length,
          0,
          `${rel} has ${legalHits.length} legal neutrality violation(s): ${JSON.stringify(legalHits.slice(0, 3))}`
        );

        // Rule 10 secret pattern scan
        const secretHits = scanRule10Text(rel, text);
        assert.equal(secretHits.length, 0, `${rel} matched forbidden secret patterns: ${secretHits.join(', ')}`);
      }

      // Exact leaf key & placeholder symmetry against EN baseline
      const enLeaves = leavesByLang.en;
      const enKeys = Object.keys(enLeaves).sort();
      for (const lang of langs.slice(1)) {
        const langLeaves = leavesByLang[lang];
        const langKeys = Object.keys(langLeaves).sort();
        assert.deepEqual(langKeys, enKeys, `Leaf key mismatch between guide-en.json and guide-${lang}.json`);
        for (const key of enKeys) {
          assert.ok(
            typeof langLeaves[key] === 'string' && langLeaves[key].trim().length > 0,
            `Empty translation leaf in guide-${lang}.json: ${key}`
          );
          assert.deepEqual(
            extractPlaceholders(langLeaves[key]),
            extractPlaceholders(enLeaves[key]),
            `Placeholder mismatch in guide-${lang}.json at ${key}`
          );
        }
      }

      // Verify 0 missing keys for all 22 guides, 5 tracks, tools, prompts, webhooks, errors, and discovery endpoints
      for (const lang of langs) {
        const leaves = leavesByLang[lang];
        for (const track of GUIDE_TRACKS) {
          for (const field of ['title', 'shortTitle', 'desc']) {
            const k = `guidePortal.tracks.${track.id}.${field}`;
            assert.ok(leaves[k]?.trim(), `Missing track key ${k} in guide-${lang}.json`);
          }
        }
        for (const art of GUIDE_ARTICLES) {
          const base = `guidePortal.articles.${art.keyId}`;
          for (const field of ['title', 'summary', 'keywords', 'prereq', 'tip', 'ctaLabel']) {
            assert.ok(leaves[`${base}.${field}`]?.trim(), `Missing ${base}.${field} in guide-${lang}.json`);
          }
          for (let s = 1; s <= art.stepCount; s++) {
            assert.ok(leaves[`${base}.step${s}Title`]?.trim(), `Missing ${base}.step${s}Title in guide-${lang}.json`);
            assert.ok(leaves[`${base}.step${s}Desc`]?.trim(), `Missing ${base}.step${s}Desc in guide-${lang}.json`);
          }
          for (let q = 1; q <= art.troubleshootCount; q++) {
            assert.ok(leaves[`${base}.faq${q}Q`]?.trim(), `Missing ${base}.faq${q}Q in guide-${lang}.json`);
            assert.ok(leaves[`${base}.faq${q}A`]?.trim(), `Missing ${base}.faq${q}A in guide-${lang}.json`);
          }
          if (art.codeSnippet) {
            assert.ok(
              leaves[art.codeSnippet.labelKey]?.trim(),
              `Missing snippet labelKey ${art.codeSnippet.labelKey} in guide-${lang}.json`
            );
          }
        }
        for (const tool of [...AI_BUYER_MCP_TOOLS, ...AI_SELLER_MCP_TOOLS]) {
          assert.ok(leaves[tool.summaryKey]?.trim(), `Missing tool summaryKey ${tool.summaryKey} in guide-${lang}.json`);
        }
        for (const pr of AI_MCP_PROMPTS) {
          assert.ok(leaves[pr.summaryKey]?.trim(), `Missing prompt summaryKey ${pr.summaryKey} in guide-${lang}.json`);
        }
        for (const wh of AI_WEBHOOK_EVENTS) {
          assert.ok(leaves[wh.summaryKey]?.trim(), `Missing webhook summaryKey ${wh.summaryKey} in guide-${lang}.json`);
        }
        for (const errCode of AI_ERROR_CODES) {
          assert.ok(leaves[errCode.summaryKey]?.trim(), `Missing error summaryKey ${errCode.summaryKey} in guide-${lang}.json`);
          assert.ok(leaves[errCode.actionKey]?.trim(), `Missing error actionKey ${errCode.actionKey} in guide-${lang}.json`);
        }
        for (const ep of AI_DISCOVERY_ENDPOINTS) {
          assert.ok(leaves[ep.labelKey]?.trim(), `Missing endpoint labelKey ${ep.labelKey} in guide-${lang}.json`);
        }
      }

      // Check all 4 public/ai-guide/* machine files: UTF-8 no-BOM, legal neutrality = 0, Rule 10 = 0
      const aiGuideFiles = [
        'public/ai-guide/quickstart.md',
        'public/ai-guide/buyer-mcp.md',
        'public/ai-guide/seller-mcp.md',
        'public/ai-guide/playbook.json',
      ];
      for (const rel of aiGuideFiles) {
        const abs = path.join(REPO_ROOT, rel);
        assert.ok(fs.existsSync(abs), `Missing AI guide asset: ${rel}`);
        const buf = fs.readFileSync(abs);
        assert.ok(!(buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf), `${rel} must not have UTF-8 BOM`);
        const txt = buf.toString('utf8');
        assert.ok(txt.trim().length > 200, `${rel} unexpectedly empty/truncated`);
        const legalHits = scanProseForLegalNeutrality(txt, { label: rel });
        assert.equal(
          legalHits.length,
          0,
          `${rel} has ${legalHits.length} legal neutrality violation(s): ${JSON.stringify(legalHits.slice(0, 3))}`
        );
        const secretHits = scanRule10Text(rel, txt);
        assert.equal(secretHits.length, 0, `${rel} leaked real secret pattern: ${secretHits.join(', ')}`);
      }

      // Confirm Rule 10 safe placeholders are used in playbook.json & guideCatalog.ts
      const playbookText = readRepoFile('public/ai-guide/playbook.json');
      assert.ok(playbookText.includes('wcg_ai_usr_CHANGE_ME'), 'playbook.json must use wcg_ai_usr_CHANGE_ME');
      assert.ok(playbookText.includes('wcg_sk_CHANGE_ME'), 'playbook.json must use wcg_sk_CHANGE_ME');
      assert.ok(playbookText.includes('whsec_CHANGE_ME'), 'playbook.json must use whsec_CHANGE_ME');
      const catalogSrc = readRepoFile('src/guide/guideCatalog.ts');
      assert.equal(scanRule10Text('src/guide/guideCatalog.ts', catalogSrc).length, 0);
      assert.ok(catalogSrc.includes('wcg_ai_usr_CHANGE_ME'));
      assert.ok(catalogSrc.includes('wcg_sk_CHANGE_ME'));
      assert.ok(catalogSrc.includes('whsec_CHANGE_ME'));
    }
  );

  // -------------------------------------------------------------------------
  // T3 — guide_routes.ts Edge Subdomain & AI Machine Endpoints (D1-Optional + Real Prod DDL)
  // -------------------------------------------------------------------------
  await runStep(
    'T3: guide_routes.ts Edge Subdomain, AI Machine Endpoints (env.DB=undefined) & Real Prod DDL Brand Injection',
    async () => {
      // Host matcher assertions (including preview subdomains & anti-spoof negatives)
      for (const h of [
        'guide-universal-mall.pages.dev',
        '746b187b.guide-universal-mall.pages.dev',
        'docs-universal-mall.pages.dev',
        'guide.example.com',
        'docs.example.com',
        'help.example.com',
        'GUIDE-UNIVERSAL-MALL.PAGES.DEV:443.',
      ]) {
        assert.equal(isWorkerGuideHost(h), true, `isGuideHost(${h}) must be true`);
      }
      for (const h of [
        'universal-mall-shop.pages.dev',
        'admin-universal-mall.pages.dev',
        'admin.guide-universal-mall.pages.dev',
        'guide.admin.example.com',
        'evil-guide-universal-mall.attacker.com',
        'evil-guide-universal-mall.pages.dev',
        'guide-universal-mall.pages.dev.evil.com',
        '',
      ]) {
        assert.equal(isWorkerGuideHost(h), false, `isGuideHost(${h}) must be false`);
      }
      const guideRoutesMetaSrc = readRepoFile('functions/routes/guide_routes.ts');
      assert.ok(
        guideRoutesMetaSrc.includes('warranty-disputes-reviews|b|Warranty, Claims & Disputes|') &&
          guideRoutesMetaSrc.includes('resolveGuideArticleTitle'),
        'guide_routes.ts warranty-disputes-reviews must default to digital-first Warranty, Claims & Disputes and support dynamic protection toggle'
      );
      assert.ok(
        !guideRoutesMetaSrc.includes('Warranty, 24h Disputes & Reviews'),
        'guide_routes.ts must not contain stale 24h Disputes title'
      );
      assert.equal(isGuideRoutePath('/guide/global-checkout-payments'), true);
      assert.equal(isGuideRoutePath('/vi/huong-dan/ai-buyer-mcp-cookbook'), true);
      assert.equal(isGuideRoutePath('/ai'), true);
      assert.equal(isGuideRoutePath('/admin'), false);

      const assetsMock = createRealDiskAssetsMock();
      const d1OptionalEnv: any = { DB: undefined, ASSETS: assetsMock };

      // 1) GET https://guide-universal-mall.pages.dev/robots.txt (D1-optional via Worker fetch)
      const robotsRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/robots.txt`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(robotsRes.status, 200);
      assert.ok((robotsRes.headers.get('content-type') || '').includes('text/plain'));
      const robotsBody = await robotsRes.text();
      for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended', 'ChatGPT-User', 'OAI-SearchBot']) {
        assert.ok(robotsBody.includes(`User-agent: ${bot}`), `Guide robots.txt must allow ${bot}`);
      }
      assert.ok(
        robotsBody.includes(`Sitemap: ${GUIDE_CANONICAL_ORIGIN}/sitemap.xml`),
        'Guide robots.txt must declare canonical guide sitemap'
      );
      assert.ok(robotsBody.includes('Disallow: /admin') && robotsBody.includes('Disallow: /api/'));

      // 2) GET https://guide-universal-mall.pages.dev/sitemap.xml (144 <loc> entries: (home + ai + 22 guides) x 6 langs)
      const sitemapRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/sitemap.xml`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(sitemapRes.status, 200);
      assert.ok((sitemapRes.headers.get('content-type') || '').includes('application/xml'));
      const sitemapXml = await sitemapRes.text();
      assert.ok(sitemapXml.startsWith('<?xml version="1.0" encoding="UTF-8"?>'));
      assert.ok(sitemapXml.includes('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'));
      assert.ok(sitemapXml.includes('</urlset>'));
      const locMatches = [...sitemapXml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
      assert.equal(locMatches.length, 144, `Expected exactly 144 <loc> entries in guide sitemap, got ${locMatches.length}`);
      assert.equal(new Set(locMatches).size, 144, 'Guide sitemap <loc> entries must be unique');
      assert.ok(locMatches.includes(`${GUIDE_CANONICAL_ORIGIN}/`));
      assert.ok(locMatches.includes(`${GUIDE_CANONICAL_ORIGIN}/ai`));
      for (const slug of GUIDE_SLUGS) {
        assert.ok(
          locMatches.includes(`${GUIDE_CANONICAL_ORIGIN}/guide/${slug}`),
          `Guide sitemap missing EN loc for ${slug}`
        );
        assert.ok(
          locMatches.includes(`${GUIDE_CANONICAL_ORIGIN}/vi/huong-dan/${slug}`),
          `Guide sitemap missing VI loc for ${slug}`
        );
      }

      // 3) GET https://guide-universal-mall.pages.dev/admin -> 302 redirect to Admin + noindex
      const adminRedirectRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/admin`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(adminRedirectRes.status, 302);
      assert.equal(adminRedirectRes.headers.get('location'), 'https://admin-universal-mall.pages.dev/admin');
      assert.equal(adminRedirectRes.headers.get('x-robots-tag'), 'noindex, nofollow');

      // 4) GET /ai.md, /ai/buyer-mcp.md, /ai/seller-mcp.md, /ai/playbook.json on BOTH Guide & Storefront hosts
      const aiPaths: readonly [string, string][] = [
        ['/ai.md', 'text/markdown'],
        ['/ai/buyer-mcp.md', 'text/markdown'],
        ['/ai/seller-mcp.md', 'text/markdown'],
        ['/ai/playbook.json', 'application/json'],
      ];
      for (const hostOrigin of [GUIDE_CANONICAL_ORIGIN, STOREFRONT_CANONICAL_ORIGIN]) {
        for (const [epPath, expectedCt] of aiPaths) {
          const res = await worker.fetch(
            new Request(`${hostOrigin}${epPath}`, { method: 'GET' }),
            d1OptionalEnv,
            noopCtx
          );
          assert.equal(res.status, 200, `${hostOrigin}${epPath} must return 200`);
          assert.ok(
            (res.headers.get('content-type') || '').toLowerCase().includes(expectedCt),
            `${hostOrigin}${epPath} Content-Type must include ${expectedCt}`
          );
          assert.equal(
            res.headers.get('access-control-allow-origin'),
            '*',
            `${hostOrigin}${epPath} must set Access-Control-Allow-Origin: *`
          );
          const bodyText = await res.text();
          assert.ok(bodyText.trim().length > 100, `${hostOrigin}${epPath} body unexpectedly short`);
          if (epPath === '/ai/playbook.json') {
            const pb = JSON.parse(bodyText);
            assert.equal(pb.buyer_tools?.length, 22, 'playbook.json must list 22 buyer_tools');
            assert.equal(pb.seller_tools?.length, 22, 'playbook.json must list 22 seller_tools');
            assert.equal(pb.workflows?.length, 6, 'playbook.json must list 6 workflows');
            assert.equal(
              Object.keys(pb.error_recovery || {}).length,
              6,
              'playbook.json must list 6 error_recovery entries'
            );
            assert.equal(pb.prompts?.buyer?.length, 3);
            assert.equal(pb.prompts?.seller?.length, 3);
            assert.equal(pb.webhook_events?.length, 4);
          }
        }
      }

      // 5) Accept: text/markdown negotiation + 400 malformed + 404 unknown
      const mdEnRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/guide/global-checkout-payments`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(mdEnRes.status, 200);
      assert.ok((mdEnRes.headers.get('content-type') || '').toLowerCase().includes('text/markdown'));
      assert.ok((mdEnRes.headers.get('vary') || '').toLowerCase().includes('accept'));
      const mdEnBody = await mdEnRes.text();
      assert.ok(mdEnBody.includes('global-checkout-payments'));
      assert.ok(mdEnBody.includes(`${GUIDE_CANONICAL_ORIGIN}/guide/global-checkout-payments`));

      const mdViRes = await worker.fetch(
        new Request(`${STOREFRONT_CANONICAL_ORIGIN}/vi/huong-dan/ai-buyer-mcp-cookbook`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(mdViRes.status, 200);
      assert.ok((mdViRes.headers.get('content-type') || '').toLowerCase().includes('text/markdown'));
      assert.ok((mdViRes.headers.get('vary') || '').toLowerCase().includes('accept'));
      const mdViBody = await mdViRes.text();
      assert.ok(mdViBody.includes('ai-buyer-mcp-cookbook'));
      assert.ok(mdViBody.includes(`${GUIDE_CANONICAL_ORIGIN}/vi/huong-dan/ai-buyer-mcp-cookbook`));

      const badEncRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/guide/%ZZ`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(badEncRes.status, 400, 'Malformed /guide/%ZZ must return 400');

      const badEncHtmlRes = await handleGuideRoutes(
        buildRouteCtx(`${GUIDE_CANONICAL_ORIGIN}/guide/%ZZ`, d1OptionalEnv, { method: 'GET' })
      );
      assert.ok(badEncHtmlRes, 'handleGuideRoutes must respond to /guide/%ZZ');
      assert.equal(badEncHtmlRes.status, 400, 'Malformed HTML /guide/%ZZ must return 400');

      const notFoundMdRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/guide/nonexistent-xyz`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(notFoundMdRes.status, 404, 'Unknown /guide/nonexistent-xyz with Accept: text/markdown must return 404');

      // 5b) Round-1 regression lock: /seller#/sepay deep-link parity (never /seller#/gateways) & unprefixed /huong-dan 301 redirect
      const guideRoutesSrc = readRepoFile('functions/routes/guide_routes.ts');
      assert.ok(
        guideRoutesSrc.includes('/seller#/sepay'),
        'functions/routes/guide_routes.ts must link direct-payment-gateways to /seller#/sepay'
      );
      assert.ok(
        !guideRoutesSrc.includes('/seller#/gateways'),
        'functions/routes/guide_routes.ts must NOT reference invalid tab /seller#/gateways'
      );
      const mdGatewaysRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/guide/direct-payment-gateways`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(mdGatewaysRes.status, 200);
      const mdGatewaysBody = await mdGatewaysRes.text();
      assert.ok(
        mdGatewaysBody.includes(`${STOREFRONT_CANONICAL_ORIGIN}/seller#/sepay`),
        'Markdown direct-payment-gateways must link to /seller#/sepay'
      );
      assert.ok(!mdGatewaysBody.includes('/seller#/gateways'));

      const redirHomeRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/huong-dan`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(redirHomeRes.status, 301, 'Unprefixed HTML /huong-dan must 301-redirect to /vi/huong-dan');
      assert.equal(redirHomeRes.headers.get('location'), `${GUIDE_CANONICAL_ORIGIN}/vi/huong-dan`);
      assert.ok((redirHomeRes.headers.get('vary') || '').toLowerCase().includes('accept'));

      const redirArticleRes = await worker.fetch(
        new Request(`${STOREFRONT_CANONICAL_ORIGIN}/huong-dan/platform-overview?ref=1`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(
        redirArticleRes.status,
        301,
        'Unprefixed HTML /huong-dan/platform-overview?ref=1 must 301-redirect to /vi/huong-dan/platform-overview?ref=1'
      );
      assert.equal(
        redirArticleRes.headers.get('location'),
        `${STOREFRONT_CANONICAL_ORIGIN}/vi/huong-dan/platform-overview?ref=1`
      );
      assert.ok((redirArticleRes.headers.get('vary') || '').toLowerCase().includes('accept'));

      const huongDanMdRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/huong-dan/platform-overview`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(huongDanMdRes.status, 200, 'Accept: text/markdown on /huong-dan/platform-overview must still return 200');
      assert.ok((huongDanMdRes.headers.get('content-type') || '').toLowerCase().includes('text/markdown'));
      assert.ok((huongDanMdRes.headers.get('vary') || '').toLowerCase().includes('accept'));

      const huongDanBadEncRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/huong-dan/%ZZ`, { method: 'GET' }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(huongDanBadEncRes.status, 400, 'Malformed /huong-dan/%ZZ must return 400');

      const huongDanBadEncMdRes = await worker.fetch(
        new Request(`${GUIDE_CANONICAL_ORIGIN}/huong-dan/%ZZ`, {
          method: 'GET',
          headers: { Accept: 'text/markdown' },
        }),
        d1OptionalEnv,
        noopCtx
      );
      assert.equal(huongDanBadEncMdRes.status, 400, 'Malformed /huong-dan/%ZZ with Accept: text/markdown must return 400');

      // 6) SSR HTML on both Guide host (VI) and Storefront host (EN)
      const ssrCases: readonly { url: string; expectedLang: string; expectedCanonical: string }[] = [
        {
          url: `${GUIDE_CANONICAL_ORIGIN}/vi/huong-dan/global-checkout-payments`,
          expectedLang: 'vi',
          expectedCanonical: `${GUIDE_CANONICAL_ORIGIN}/vi/huong-dan/global-checkout-payments`,
        },
        {
          url: `${STOREFRONT_CANONICAL_ORIGIN}/guide/global-checkout-payments`,
          expectedLang: 'en',
          expectedCanonical: `${GUIDE_CANONICAL_ORIGIN}/guide/global-checkout-payments`,
        },
      ];
      for (const tc of ssrCases) {
        const res = await worker.fetch(new Request(tc.url, { method: 'GET' }), d1OptionalEnv, noopCtx);
        assert.equal(res.status, 200, `SSR HTML ${tc.url} must return 200`);
        assert.ok((res.headers.get('content-type') || '').toLowerCase().includes('text/html'));
        assert.ok((res.headers.get('content-security-policy') || '').length > 20, `${tc.url} must set CSP header`);
        assert.equal(res.headers.get('x-frame-options'), 'DENY', `${tc.url} must set X-Frame-Options: DENY`);

        const html = await res.text();
        assert.ok(
          new RegExp(`<html\\b[^>]*\\blang="${tc.expectedLang}"`, 'i').test(html),
          `${tc.url} must set <html lang="${tc.expectedLang}">`
        );
        assert.ok(
          html.includes(`<link rel="canonical" href="${tc.expectedCanonical}" />`),
          `${tc.url} must emit canonical ${tc.expectedCanonical}`
        );
        for (const hl of ['en', 'vi', 'zh', 'th', 'lo', 'ru', 'x-default']) {
          assert.ok(
            new RegExp(`<link\\s+rel="alternate"\\s+hreflang="${hl}"\\s+href="${GUIDE_CANONICAL_ORIGIN.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/`, 'i').test(html),
            `${tc.url} missing reciprocal hreflang="${hl}"`
          );
        }
        const ldMatch = html.match(/<script\s+type="application\/ld\+json">([\s\S]*?)<\/script>/i);
        assert.ok(ldMatch, `${tc.url} must include application/ld+json script`);
        const ldJson = JSON.parse(ldMatch[1]);
        const graphTypes = (ldJson['@graph'] || []).map((n: any) => n['@type']);
        assert.ok(graphTypes.includes('TechArticle'), `${tc.url} JSON-LD must include TechArticle`);
        assert.ok(graphTypes.includes('HowTo'), `${tc.url} JSON-LD must include HowTo`);
      }

      // 7) Live D1 Brand Injection using real production DDL snapshot (closed in finally!)
      const harness = createProdSchemaD1Harness();
      const db = harness.db as unknown as D1Database;
      const testBrandName = '__TEST_VERIFY__ Custom Guide Mall';
      const testEpoch = 'epoch_plan10_verify_133';
      try {
        invalidateBrandIdentityCache();
        resetCatalogEpochMicroCacheForTests(db as unknown as object);
        await db
          .prepare(
            `INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))`
          )
          .bind(
            BRAND_IDENTITY_SETTING_KEY,
            JSON.stringify({
              ...DEFAULT_BRAND_IDENTITY,
              brandName: testBrandName,
              shortName: '__TEST_VERIFY__ Mall',
            })
          )
          .run();
        await db
          .prepare(
            `INSERT OR REPLACE INTO system_settings (key, value, updated_at) VALUES (?, ?, datetime('now'))`
          )
          .bind(CATALOG_EPOCH_SETTING_KEY, testEpoch)
          .run();

        const d1Env: any = { DB: db, ASSETS: assetsMock };
        const d1Res = await worker.fetch(
          new Request(`${GUIDE_CANONICAL_ORIGIN}/guide/platform-overview`, { method: 'GET' }),
          d1Env,
          noopCtx
        );
        assert.equal(d1Res.status, 200);
        assert.equal(d1Res.headers.get('x-catalog-epoch'), testEpoch);
        const d1Html = await d1Res.text();
        assert.ok(d1Html.includes(testBrandName), 'D1-bound SSR guide HTML must inject live brandName');
        assert.ok(
          d1Html.includes('window.__WCG_BRAND__=') && d1Html.includes(testBrandName),
          'D1-bound SSR guide HTML must serialize live brand into window.__WCG_BRAND__'
        );
      } finally {
        try {
          await db
            .prepare(`DELETE FROM system_settings WHERE key IN (?, ?)`)
            .bind(BRAND_IDENTITY_SETTING_KEY, CATALOG_EPOCH_SETTING_KEY)
            .run();
        } catch {}
        invalidateBrandIdentityCache();
        resetCatalogEpochMicroCacheForTests(db as unknown as object);
        try {
          harness.raw.close();
        } catch {}
      }
    }
  );

  // -------------------------------------------------------------------------
  // T4 — /llms.txt & /.well-known/ucp Guide Cross-Linking
  // -------------------------------------------------------------------------
  await runStep(
    'T4: /llms.txt & /.well-known/ucp Guide Cross-Linking and MCP Canonicalization on Storefront & Guide Hosts',
    async () => {
      const envNoDb: any = { DB: undefined };

      for (const hostOrigin of [STOREFRONT_CANONICAL_ORIGIN, GUIDE_CANONICAL_ORIGIN]) {
        // Confirm handleGuideRoutes explicitly yields /llms.txt and /.well-known/ucp to handleAgentProtocolRoutes
        const skipLlms = await handleGuideRoutes(buildRouteCtx(`${hostOrigin}/llms.txt`, envNoDb, { method: 'GET' }));
        assert.equal(skipLlms, null, `handleGuideRoutes must return null for ${hostOrigin}/llms.txt`);
        const skipUcp = await handleGuideRoutes(
          buildRouteCtx(`${hostOrigin}/.well-known/ucp`, envNoDb, { method: 'GET' })
        );
        assert.equal(skipUcp, null, `handleGuideRoutes must return null for ${hostOrigin}/.well-known/ucp`);

        // GET /llms.txt via handleAgentProtocolRoutes
        const llmsRes = await handleAgentProtocolRoutes(
          buildRouteCtx(`${hostOrigin}/llms.txt`, envNoDb, { method: 'GET' })
        );
        assert.ok(llmsRes, `handleAgentProtocolRoutes must serve ${hostOrigin}/llms.txt`);
        assert.equal(llmsRes.status, 200);
        assert.ok((llmsRes.headers.get('content-type') || '').toLowerCase().includes('text/markdown'));
        const llmsBody = await llmsRes.text();

        assert.ok(llmsBody.includes(GUIDE_CANONICAL_ORIGIN), `/llms.txt (${hostOrigin}) must link to Guide Portal origin`);
        assert.ok(
          llmsBody.includes(`${GUIDE_CANONICAL_ORIGIN}/ai.md`),
          `/llms.txt (${hostOrigin}) must link to /ai.md`
        );
        assert.ok(
          llmsBody.includes(`${GUIDE_CANONICAL_ORIGIN}/ai/playbook.json`),
          `/llms.txt (${hostOrigin}) must link to /ai/playbook.json`
        );
        assert.ok(
          llmsBody.includes(`${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/buyer`),
          `/llms.txt (${hostOrigin}) must canonicalize /api/mcp/buyer to storefront origin`
        );
        assert.ok(
          llmsBody.includes(`${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/seller`),
          `/llms.txt (${hostOrigin}) must canonicalize /api/mcp/seller to storefront origin`
        );
        assert.ok(
          !llmsBody.includes(`${GUIDE_CANONICAL_ORIGIN}/api/mcp/`),
          `/llms.txt (${hostOrigin}) must NEVER point MCP endpoints to guide subdomain`
        );

        // GET /.well-known/ucp via handleAgentProtocolRoutes
        const ucpRes = await handleAgentProtocolRoutes(
          buildRouteCtx(`${hostOrigin}/.well-known/ucp`, envNoDb, { method: 'GET' })
        );
        assert.ok(ucpRes, `handleAgentProtocolRoutes must serve ${hostOrigin}/.well-known/ucp`);
        assert.equal(ucpRes.status, 200);
        assert.ok((ucpRes.headers.get('content-type') || '').toLowerCase().includes('application/json'));
        const ucpJson = JSON.parse(await ucpRes.text());

        assert.equal(ucpJson?.ucp?.provider?.url, STOREFRONT_CANONICAL_ORIGIN);
        assert.equal(ucpJson?.ucp?.provider?.docs_url, GUIDE_CANONICAL_ORIGIN);
        assert.equal(ucpJson?.ucp?.provider?.ai_playbook_url, `${GUIDE_CANONICAL_ORIGIN}/ai/playbook.json`);
        assert.equal(ucpJson?.ucp?.provider?.ai_quickstart_url, `${GUIDE_CANONICAL_ORIGIN}/ai.md`);
        assert.equal(
          ucpJson?.ucp?.services?.['dev.ucp.shopping']?.mcp?.buyer_endpoint,
          `${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/buyer`
        );
        assert.equal(
          ucpJson?.ucp?.services?.['dev.ucp.shopping']?.mcp?.seller_endpoint,
          `${STOREFRONT_CANONICAL_ORIGIN}/api/mcp/seller`
        );
      }
    }
  );

  // -------------------------------------------------------------------------
  // T5 — Frontend Routing, UI & Ceiling Contracts
  // -------------------------------------------------------------------------
  await runStep(
    'T5: Frontend Routing (6 langs x 2 hosts), UI Hygiene, Cross-Links, Line Ceilings & Public Edge Configs',
    () => {
      // 1) guideRouting.ts across all 6 languages on both Guide & Storefront hosts
      assert.deepEqual([...GUIDE_SUPPORTED_LANGS], ['en', 'vi', 'zh', 'th', 'lo', 'ru']);
      assert.equal(isFrontendGuideHost('guide-universal-mall.pages.dev'), true);
      assert.equal(isFrontendGuideHost('746b187b.guide-universal-mall.pages.dev'), true);
      assert.equal(isFrontendGuideHost('docs-universal-mall.pages.dev'), true);
      assert.equal(isFrontendGuideHost('guide.example.com'), true);
      assert.equal(isFrontendGuideHost('universal-mall-shop.pages.dev'), false);
      assert.equal(isFrontendGuideHost('admin-universal-mall.pages.dev'), false);
      assert.equal(isFrontendGuideHost('guide.admin.example.com'), false);
      assert.equal(isFrontendGuideHost('evil-guide-universal-mall.attacker.com'), false);
      assert.equal(isFrontendGuideHost('guide-universal-mall.pages.dev.evil.com'), false);

      const sampleSlug = 'global-checkout-payments';
      const targets: readonly GuideRouteTarget[] = [
        { kind: 'home' },
        { kind: 'ai' },
        { kind: 'article', slug: sampleSlug },
      ];

      for (const lang of GUIDE_SUPPORTED_LANGS) {
        for (const target of targets) {
          // Guide host round-trip
          const guidePath = buildGuidePath(target, lang, true);
          const parsedGuide = parseGuideRoute(guidePath, 'guide-universal-mall.pages.dev');
          assert.deepEqual(parsedGuide, target, `Guide host round-trip failed for ${lang} ${JSON.stringify(target)} -> ${guidePath}`);

          // Storefront host round-trip
          const shopPath = buildGuidePath(target, lang, false);
          assert.equal(isGuidePathname(shopPath), true, `Storefront path ${shopPath} must satisfy isGuidePathname`);
          const parsedShop = parseGuideRoute(shopPath, 'universal-mall-shop.pages.dev');
          assert.deepEqual(parsedShop, target, `Storefront host round-trip failed for ${lang} ${JSON.stringify(target)} -> ${shopPath}`);

          // External canonical Guide URL
          const extUrl = buildExternalGuideUrl(target, lang);
          assert.equal(extUrl, `${GUIDE_CANONICAL_ORIGIN}${guidePath}`);
        }
        // Storefront deep link helper
        assert.ok(buildStorefrontDeepLink('/store', lang, 'guide-universal-mall.pages.dev').startsWith(STOREFRONT_CANONICAL_ORIGIN));
        assert.ok(buildStorefrontDeepLink('/ai', lang, 'guide-universal-mall.pages.dev').startsWith(GUIDE_CANONICAL_ORIGIN));
      }

      // Direct slug shortcut on Guide host vs Storefront host, plus malformed & unknown slug safety
      assert.deepEqual(
        parseGuideRoute('/ai-buyer-mcp-cookbook', 'guide-universal-mall.pages.dev'),
        { kind: 'article', slug: 'ai-buyer-mcp-cookbook' }
      );
      assert.equal(parseGuideRoute('/ai-buyer-mcp-cookbook', 'universal-mall-shop.pages.dev').kind, 'not-found');
      assert.equal(parseGuideRoute('/guide/%ZZ', 'guide-universal-mall.pages.dev').kind, 'not-found');
      assert.equal(parseGuideRoute('/guide/nonexistent-xyz', 'guide-universal-mall.pages.dev').kind, 'not-found');

      // 2) UI component hygiene contracts
      const portalSrc = readRepoFile('src/guide/GuidePortalApp.tsx');
      const hubSrc = readRepoFile('src/guide/AiQuickExecuteHub.tsx');
      const searchSrc = readRepoFile('src/guide/GuideSearchModal.tsx');

      for (const [name, src] of [
        ['GuidePortalApp.tsx', portalSrc],
        ['AiQuickExecuteHub.tsx', hubSrc],
        ['GuideSearchModal.tsx', searchSrc],
      ] as const) {
        assert.ok(!/["'`]\/logo\.png["'`]/.test(src), `${name} must NOT hardcode /logo.png image src/fallback`);
        assert.ok(!/Math\.random\s*\(/.test(src), `${name} must NOT use Math.random()`);
      }
      assert.ok(portalSrc.includes("'/logo.webp'"), 'GuidePortalApp.tsx must use /logo.webp');
      assert.ok(portalSrc.includes('/ai · 44 MCP Tools'), 'GuidePortalApp.tsx must advertise 44 MCP Tools (22 Buyer + 22 Seller)');
      assert.ok(!portalSrc.includes('/ai · 34 MCP Tools'), 'GuidePortalApp.tsx must not retain stale 34 MCP Tools copy');
      assert.ok(portalSrc.includes('onerror = null'), 'GuidePortalApp.tsx must guard img onerror = null');
      assert.ok(portalSrc.includes('<AccessibleModalShell'), 'GuidePortalApp.tsx must use <AccessibleModalShell>');
      assert.ok(searchSrc.includes('<AccessibleModalShell'), 'GuideSearchModal.tsx must use <AccessibleModalShell>');
      assert.ok(portalSrc.includes("wordBreak: 'normal'"), 'GuidePortalApp.tsx must enforce wordBreak: normal');
      assert.ok(hubSrc.includes("wordBreak: 'normal'"), 'AiQuickExecuteHub.tsx must enforce wordBreak: normal');
      assert.ok(hubSrc.includes('crypto.getRandomValues'), 'AiQuickExecuteHub.tsx must use crypto.getRandomValues');

      // 2b) Round-1 critique regression locks (MINOR #9)
      assert.ok(
        !/X-User-AI-Key[^\n]*wcg_shop_|wcg_shop_/i.test(hubSrc),
        'AiQuickExecuteHub.tsx must NEVER pair X-User-AI-Key with wcg_shop_* (use wcg_ai_usr_CHANGE_ME)'
      );
      assert.ok(
        hubSrc.includes('wcg_ai_usr_CHANGE_ME'),
        'AiQuickExecuteHub.tsx must use wcg_ai_usr_CHANGE_ME for Buyer & Per-Shop MCP'
      );

      const articleBlocks = [...portalSrc.matchAll(/<article\b[\s\S]*?<\/article>/gi)];
      assert.ok(articleBlocks.length >= 1, 'GuidePortalApp.tsx must render an <article> element for guide articles');
      for (const blk of articleBlocks) {
        assert.ok(
          !/<header\b/i.test(blk[0]),
          'GuidePortalApp.tsx must NOT place <header> inside <article> (collides with global 72px sticky header CSS)'
        );
      }

      assert.ok(
        !/type=["']search["']/i.test(searchSrc),
        'GuideSearchModal.tsx must NOT use type="search" (duplicates native clear button and breaks single-Escape)'
      );
      assert.ok(
        /type=["']text["']/.test(searchSrc) && /inputMode=["']search["']/.test(searchSrc),
        'GuideSearchModal.tsx must use type="text" with inputMode="search"'
      );
      assert.ok(
        !/type=["']search["']/i.test(hubSrc),
        'AiQuickExecuteHub.tsx must NOT use type="search"'
      );

      // 3) Cross-links across Storefront & Seller Portal views
      const footerSrc = readRepoFile('src/components/mall/MallFooter.tsx');
      assert.ok(footerSrc.includes('buildExternalGuideUrl'), 'MallFooter.tsx must import/use buildExternalGuideUrl');
      assert.ok(footerSrc.includes("kind: 'home'") && footerSrc.includes("kind: 'ai'"));

      const supportSrc = readRepoFile('src/components/legal/SupportCenterView.tsx');
      assert.ok(supportSrc.includes('buildExternalGuideUrl'), 'SupportCenterView.tsx must use buildExternalGuideUrl');
      assert.ok(supportSrc.includes("kind: 'home'") && supportSrc.includes("kind: 'ai'"));

      const featuresSrc = readRepoFile('src/components/showcase/PlatformFeaturesView.tsx');
      assert.ok(featuresSrc.includes('buildExternalGuideUrl'), 'PlatformFeaturesView.tsx must use buildExternalGuideUrl');
      assert.ok(featuresSrc.includes("kind: 'home'") && featuresSrc.includes("kind: 'ai'"));

      const sellerTopbarSrc = readRepoFile('src/components/seller/SellerPortalTopbar.tsx');
      assert.ok(sellerTopbarSrc.includes('buildExternalGuideUrl'), 'SellerPortalTopbar.tsx must use buildExternalGuideUrl');
      assert.ok(sellerTopbarSrc.includes('open-shop-studio-policies'));

      // 4) Strict file line ceilings
      const appLineCount = readRepoFile('src/App.tsx').replace(/\r?\n$/, '').split(/\r?\n/).length;
      const workerLineCount = readRepoFile('functions/_worker.ts').replace(/\r?\n$/, '').split(/\r?\n/).length;
      assert.ok(appLineCount <= 1350, `src/App.tsx ceiling exceeded: ${appLineCount} > 1350`);
      assert.ok(workerLineCount <= 3200, `functions/_worker.ts ceiling exceeded: ${workerLineCount} > 3200`);

      // 5) public/_headers & public/robots.txt contracts
      const headersTxt = readRepoFile('public/_headers');
      const aiGuideBlockMatch = headersTxt.match(/\/ai-guide\/\*[\s\S]*$/);
      assert.ok(aiGuideBlockMatch, 'public/_headers must configure /ai-guide/*');
      assert.ok(aiGuideBlockMatch[0].includes('Access-Control-Allow-Origin: *'));
      assert.ok(aiGuideBlockMatch[0].includes('Cache-Control: public, max-age=300'));
      assert.ok(aiGuideBlockMatch[0].includes('X-Content-Type-Options: nosniff'));

      const robotsTxt = readRepoFile('public/robots.txt');
      for (const line of ['Allow: /ai.md', 'Allow: /ai/playbook.json', 'Allow: /guide', 'Allow: /features']) {
        assert.ok(robotsTxt.includes(line), `public/robots.txt must include "${line}"`);
      }
      assert.ok(!robotsTxt.includes('/vi/huong-dan'), 'public/robots.txt must not list Vietnamese slug /vi/huong-dan');
      for (const bot of ['GPTBot', 'ClaudeBot', 'PerplexityBot']) {
        assert.ok(robotsTxt.includes(`User-agent: ${bot}`), `public/robots.txt must include ${bot}`);
      }
    }
  );

  // -------------------------------------------------------------------------
  // T6 — CI/Deploy 3rd Subdomain Contracts
  // -------------------------------------------------------------------------
  await runStep(
    'T6: CI/Deploy 3rd Subdomain Contracts (ci-deploy-pages.yml, deploy-all.mjs, verify-pages-release.mjs)',
    () => {
      // 1) .github/workflows/ci-deploy-pages.yml
      const ciYml = readRepoFile('.github/workflows/ci-deploy-pages.yml');
      assert.ok(
        ciYml.includes('Ensure guide-universal-mall Cloudflare Pages project exists'),
        'ci-deploy-pages.yml must auto-provision guide-universal-mall Pages project'
      );
      assert.ok(
        ciYml.includes('pages/projects') && ciYml.includes('wrangler') && ciYml.includes('guide-universal-mall'),
        'ci-deploy-pages.yml must support Cloudflare API + wrangler fallback provisioning'
      );
      assert.ok(
        ciYml.includes('--project-name=guide-universal-mall'),
        'ci-deploy-pages.yml must deploy guide-universal-mall'
      );
      assert.ok(
        ciYml.includes('https://guide-universal-mall.pages.dev/ai.md'),
        'ci-deploy-pages.yml must verify live /ai.md on guide-universal-mall.pages.dev'
      );
      assert.ok(
        ciYml.includes('https://guide-universal-mall.pages.dev/ai/playbook.json'),
        'ci-deploy-pages.yml must verify live /ai/playbook.json on guide-universal-mall.pages.dev'
      );
      assert.ok(
        ciYml.includes('guide_prev_id') &&
          ciYml.includes('GUIDE_DEPLOYED') &&
          ciYml.includes('GUIDE_PREV_ID') &&
          ciYml.includes('project: "guide-universal-mall"') &&
          ciYml.includes('/rollback'),
        'ci-deploy-pages.yml must support auto-rollback for guide-universal-mall'
      );

      // 2) scripts/deploy-all.mjs
      const deployAllSrc = readRepoFile('scripts/deploy-all.mjs');
      assert.ok(
        deployAllSrc.includes('--project-name=guide-universal-mall'),
        'scripts/deploy-all.mjs must deploy guide-universal-mall'
      );
      assert.ok(
        deployAllSrc.includes('--skip-guide') && deployAllSrc.includes('DEPLOY_GUIDE_UPLOADED'),
        'scripts/deploy-all.mjs must support --skip-guide and print DEPLOY_GUIDE_UPLOADED'
      );

      // 3) scripts/verify-pages-release.mjs (CLI parser + source contracts)
      const defaultParsed = parseVerifyCliArgs(['a1b2c3d']);
      assert.equal(defaultParsed.skipGuide, false, 'verify-pages-release default skipGuide must be false');
      assert.equal(defaultParsed.expectedBuildRaw, 'a1b2c3d');

      const skippedParsed = parseVerifyCliArgs(['a1b2c3d', '--skip-guide', '--retries=3']);
      assert.equal(skippedParsed.skipGuide, true, 'verify-pages-release --skip-guide must set skipGuide=true');
      assert.equal(skippedParsed.retries, 3);

      const verifySrc = readRepoFile('scripts/verify-pages-release.mjs');
      for (const expectedUrl of [
        'https://guide-universal-mall.pages.dev/api/brand',
        'https://guide-universal-mall.pages.dev/ai.md',
        'https://guide-universal-mall.pages.dev/ai/playbook.json',
        'https://guide-universal-mall.pages.dev/sitemap.xml',
        'https://guide-universal-mall.pages.dev/robots.txt',
      ]) {
        assert.ok(verifySrc.includes(expectedUrl), `scripts/verify-pages-release.mjs must verify ${expectedUrl}`);
      }
      assert.ok(verifySrc.includes('guide_verified: !skipGuide'));
    }
  );

  console.log(`\nSuite #133 summary: ${passed} passed, ${failed} failed (total ${passed + failed})`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Suite #133 fatal error:', err);
  process.exit(1);
});
