// Read-only production release gate. Never follows redirects or sends credentials.
// Asserts X-Build-Id parity, <html lang="vi|en"> (C-B2), live endpoint contracts,
// and 5-sample /api/health D1 latency range (A8 / §10d / §10f / Koda K5).
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const rawArgs = process.argv.slice(2);
let logFileArg = null;
const positional = [];
for (let i = 0; i < rawArgs.length; i++) {
  const a = rawArgs[i];
  if (a === '--log-file' && rawArgs[i + 1]) {
    logFileArg = rawArgs[++i];
  } else if (a.startsWith('--log-file=')) {
    logFileArg = a.slice('--log-file='.length);
  } else if (!a.startsWith('--')) {
    positional.push(a);
  }
}

let expectedBuild = positional[0]?.trim().toLowerCase();
if (!expectedBuild) {
  try {
    expectedBuild = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' })
      .trim()
      .toLowerCase();
  } catch {
    expectedBuild = '';
  }
}
if (!/^[0-9a-f]{7,40}$/.test(expectedBuild ?? '')) {
  console.error('Usage: node scripts/verify-pages-release.mjs [expected-git-commit]');
  process.exit(2);
}
const expectedHeader = expectedBuild.slice(0, 7);

const pageTargets = [
  { url: 'https://universal-mall-shop.pages.dev/', allowed: [200], expectedLang: 'en' },
  { url: 'https://universal-mall-shop.pages.dev/vi/', allowed: [200], expectedLang: 'vi' },
  { url: 'https://universal-mall-shop.pages.dev/en/', allowed: [200], expectedLang: 'en' },
  { url: 'https://admin-universal-mall.pages.dev/', allowed: [200, 301, 302, 303, 307, 308], expectedLang: null },
];

const healthTargets = [
  { name: 'shop_health', url: 'https://universal-mall-shop.pages.dev/api/health' },
  { name: 'admin_health', url: 'https://admin-universal-mall.pages.dev/api/health' },
];

const pageResults = await Promise.all(
  pageTargets.map(async ({ url, allowed, expectedLang }) => {
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(12_000),
      });
      const build = response.headers.get('x-build-id')?.toLowerCase() ?? null;
      let htmlLang = null;
      let langOk = true;
      if (expectedLang) {
        const html = await response.text();
        const match = html.match(/<html\b[^>]*\blang=["']([^"']+)["']/i);
        htmlLang = match ? match[1].toLowerCase() : null;
        langOk = htmlLang === expectedLang;
      } else {
        await response.body?.cancel();
      }
      const ok = allowed.includes(response.status) && build === expectedHeader && langOk;
      return { url, http: response.status, build, expected: expectedHeader, htmlLang, expectedLang, ok };
    } catch (error) {
      return { url, expected: expectedHeader, expectedLang, error: error.name, ok: false };
    }
  })
);

const healthResults = [];
const healthSampleSummaries = [];

for (const { name, url } of healthTargets) {
  const samples = [];
  let lastBuild = null;
  let lastStatus = 0;
  let allOk = true;
  for (let i = 1; i <= 5; i += 1) {
    try {
      const t0 = Date.now();
      const response = await fetch(`${url}?_probe=${i}&_sha=${expectedHeader}`, {
        redirect: 'manual',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(12_000),
      });
      const wallMs = Date.now() - t0;
      const build = response.headers.get('x-build-id')?.toLowerCase() ?? null;
      const json = await response.json().catch(() => ({}));
      const sampleOk =
        response.status === 200 &&
        json?.ok === true &&
        json?.d1_ok === true &&
        build === expectedHeader &&
        typeof json?.d1_ms === 'number';
      lastBuild = build;
      lastStatus = response.status;
      if (!sampleOk) allOk = false;
      samples.push({ sample: i, http: response.status, build, d1_ok: Boolean(json?.d1_ok), d1_ms: json?.d1_ms ?? null, wall_ms: wallMs, ok: sampleOk });
    } catch (error) {
      allOk = false;
      samples.push({ sample: i, error: error.name, ok: false });
    }
  }
  const d1Nums = samples.map((s) => s.d1_ms).filter((n) => typeof n === 'number');
  const minD1Ms = d1Nums.length ? Math.min(...d1Nums) : null;
  const maxD1Ms = d1Nums.length ? Math.max(...d1Nums) : null;
  healthResults.push({
    url,
    http: lastStatus,
    build: lastBuild,
    expected: expectedHeader,
    d1_ok: allOk,
    d1_ms_min: minD1Ms,
    d1_ms_max: maxD1Ms,
    d1_ms_samples: d1Nums,
    ok: allOk,
  });
  healthSampleSummaries.push({ name, url, d1_ms_min: minD1Ms, d1_ms_max: maxD1Ms, samples });
}

const extraContracts = [
  {
    name: 'shop_sitemap',
    url: 'https://universal-mall-shop.pages.dev/sitemap.xml',
    method: 'GET',
    expectedHttp: 200,
    expectBuild: true,
    checkFn: (res, body) => body.includes('<urlset'),
  },
  {
    name: 'admin_sitemap',
    url: 'https://admin-universal-mall.pages.dev/sitemap.xml',
    method: 'GET',
    expectedHttp: 200,
    expectBuild: true,
    checkFn: (res, body) =>
      body.includes('<urlset') &&
      (res.headers.get('x-robots-tag') || '').toLowerCase().includes('noindex'),
  },
  {
    name: 'seller_media_upload_get',
    url: 'https://universal-mall-shop.pages.dev/api/seller/media/upload',
    method: 'GET',
    expectedHttp: 405,
    expectBuild: true,
    checkFn: (res) => (res.headers.get('allow') || '').includes('POST'),
  },
  {
    name: 'auth_me_unauth',
    url: 'https://universal-mall-shop.pages.dev/api/auth/me',
    method: 'GET',
    expectedHttp: 401,
    expectBuild: true,
    checkFn: () => true,
  },
  {
    name: 'queue_worker_health',
    url: 'https://scam-risk-queue-consumer.synqpe.workers.dev/health',
    method: 'GET',
    expectedHttp: 200,
    expectBuild: false,
    checkFn: (_res, body) => {
      try {
        const parsed = JSON.parse(body);
        return parsed?.ok === true && parsed?.pepper_configured === true;
      } catch {
        return false;
      }
    },
  },
];

const contractResults = await Promise.all(
  extraContracts.map(async (item) => {
    try {
      const t0 = Date.now();
      const res = await fetch(item.url, {
        method: item.method,
        redirect: 'manual',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(12_000),
      });
      const ms = Date.now() - t0;
      const build = res.headers.get('x-build-id')?.toLowerCase() ?? null;
      const body = await res.text();
      const buildOk = !item.expectBuild || build === expectedHeader;
      const ok = res.status === item.expectedHttp && buildOk && item.checkFn(res, body);
      return {
        name: item.name,
        url: item.url,
        http: res.status,
        ms,
        build,
        expected: item.expectBuild ? expectedHeader : null,
        allow: res.headers.get('allow'),
        robots: res.headers.get('x-robots-tag'),
        ok,
      };
    } catch (error) {
      return { name: item.name, url: item.url, error: error.name, ok: false };
    }
  })
);

const results = [...pageResults, ...healthResults, ...contractResults];
const outLines = [];
for (const row of results) outLines.push(JSON.stringify(row));
for (const summary of healthSampleSummaries) {
  outLines.push(`HEALTH_D1_MS_SUMMARY ${JSON.stringify(summary)}`);
}
const shopSummary = healthSampleSummaries.find((s) => s.name === 'shop_health');
const adminSummary = healthSampleSummaries.find((s) => s.name === 'admin_health');
const verifiedAtUtc = new Date().toISOString();
const canonicalMetrics = {
  sha: expectedHeader,
  verifiedAtUtc,
  shop_d1_ms_min: shopSummary?.d1_ms_min ?? null,
  shop_d1_ms_max: shopSummary?.d1_ms_max ?? null,
  shop_d1_ms_samples: (shopSummary?.samples || []).map((s) => s.d1_ms),
  admin_d1_ms_min: adminSummary?.d1_ms_min ?? null,
  admin_d1_ms_max: adminSummary?.d1_ms_max ?? null,
  admin_d1_ms_samples: (adminSummary?.samples || []).map((s) => s.d1_ms),
};
outLines.push(`VERIFY_PAGES_CANONICAL_METRICS=${JSON.stringify(canonicalMetrics)}`);
const exit = Number(results.some((row) => !row.ok));
outLines.push(`VERIFIED_AT_UTC=${verifiedAtUtc}`);
outLines.push(`EXPECTED_BUILD_ID=${expectedHeader}`);
outLines.push(`PRODUCTION_VERIFY_EXIT=${exit}`);

const finalText = outLines.join('\n') + '\n';
process.stdout.write(finalText);
if (logFileArg) {
  const target = path.resolve(logFileArg);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, finalText, 'utf8');
}
process.exitCode = exit;
