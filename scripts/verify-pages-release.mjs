// Read-only production release gate. Never follows redirects or sends credentials.
// Asserts X-Build-Id parity (7-8+ hex chars), <html lang="vi|en"> (C-B2), live endpoint contracts,
// and 5-sample /api/health D1 latency range (A8 / §10d / §10f / Koda K5).
import dns from 'node:dns';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';

dns.setDefaultResultOrder('ipv4first');

export function parseVerifyCliArgs(argv = []) {
  const rawArgs = Array.isArray(argv) ? argv : [];
  let logFileArg = null;
  let retries = 1;
  let retryDelayMs = 5000;
  let skipGuide = false;
  const positional = [];

  for (let i = 0; i < rawArgs.length; i += 1) {
    const a = String(rawArgs[i] || '');
    if (a === '--log-file' && rawArgs[i + 1]) {
      logFileArg = rawArgs[++i];
    } else if (a.startsWith('--log-file=')) {
      logFileArg = a.slice('--log-file='.length);
    } else if (a === '--retries' && rawArgs[i + 1]) {
      const parsed = Number(rawArgs[++i]);
      if (Number.isFinite(parsed)) retries = Math.max(1, Math.min(20, Math.trunc(parsed)));
    } else if (a.startsWith('--retries=')) {
      const parsed = Number(a.slice('--retries='.length));
      if (Number.isFinite(parsed)) retries = Math.max(1, Math.min(20, Math.trunc(parsed)));
    } else if (a === '--retry-delay-ms' && rawArgs[i + 1]) {
      const parsed = Number(rawArgs[++i]);
      if (Number.isFinite(parsed)) retryDelayMs = Math.max(0, Math.min(30_000, Math.trunc(parsed)));
    } else if (a.startsWith('--retry-delay-ms=')) {
      const parsed = Number(a.slice('--retry-delay-ms='.length));
      if (Number.isFinite(parsed)) retryDelayMs = Math.max(0, Math.min(30_000, Math.trunc(parsed)));
    } else if (a === '--skip-guide') {
      skipGuide = true;
    } else if (!a.startsWith('--')) {
      positional.push(a);
    }
  }

  return {
    logFileArg,
    retries,
    retryDelayMs,
    skipGuide,
    expectedBuildRaw: positional[0]?.trim().toLowerCase() || '',
  };
}

export function normalizeExpectedBuildId(rawInput, cwd = process.cwd()) {
  const clean = String(rawInput || '').trim().toLowerCase();
  if (!clean) {
    try {
      return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd, encoding: 'utf8' })
        .trim()
        .toLowerCase();
    } catch {
      return '';
    }
  }
  if (/^[0-9a-f]{40}$/.test(clean)) {
    try {
      const shortSha = execFileSync('git', ['rev-parse', '--short', clean], { cwd, encoding: 'utf8' })
        .trim()
        .toLowerCase();
      if (/^[0-9a-f]{7,40}$/.test(shortSha)) return shortSha;
    } catch {
      // fallback below
    }
    return clean.slice(0, 8);
  }
  return clean;
}

export function isBuildIdMatch(actualBuild, expectedBuild) {
  const actual = String(actualBuild || '').trim().toLowerCase();
  const expected = String(expectedBuild || '').trim().toLowerCase();
  if (!actual || !expected) return false;
  if (actual === expected) return true;
  if (/^[0-9a-f]{7,40}$/.test(actual) && /^[0-9a-f]{7,40}$/.test(expected)) {
    return expected.startsWith(actual) || actual.startsWith(expected);
  }
  return false;
}

function sleepMs(ms) {
  if (!ms || ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitForEdgePropagation(expectedHeader, retries, retryDelayMs, { skipGuide = false } = {}) {
  if (retries <= 1) return;
  const targets = [
    'https://universal-mall-shop.pages.dev/api/brand',
    'https://universal-mall-shop.pages.dev/api/health',
    'https://admin-universal-mall.pages.dev/api/brand',
    'https://admin-universal-mall.pages.dev/api/health',
  ];
  if (!skipGuide) {
    targets.push('https://guide-universal-mall.pages.dev/api/brand');
  }
  const maxAttempts = Math.max(retries + 2, 4);
  let consecutiveClean = 0;
  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    const checks = await Promise.all(
      targets.map(async (baseUrl) => {
        try {
          const res = await fetch(`${baseUrl}?_verify_prop=${attempt}&_sha=${expectedHeader}`, {
            redirect: 'manual',
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' },
            signal: AbortSignal.timeout(12_000),
          });
          const build = res.headers.get('x-build-id')?.toLowerCase() ?? null;
          await res.body?.cancel();
          return { baseUrl, status: res.status, build, ok: res.status === 200 && isBuildIdMatch(build, expectedHeader) };
        } catch (error) {
          return { baseUrl, status: 0, build: null, error: error?.name || 'FetchError', ok: false };
        }
      })
    );
    if (checks.every((c) => c.ok)) {
      consecutiveClean += 1;
      if (consecutiveClean >= 2) {
        return;
      }
      await sleepMs(Math.min(retryDelayMs || 3000, 5000));
      continue;
    }
    consecutiveClean = 0;
    if (attempt < maxAttempts) {
      await sleepMs(retryDelayMs);
    }
  }
}

export async function runVerifyPagesReleaseCli(argv = process.argv.slice(2)) {
  const { logFileArg, retries, retryDelayMs, skipGuide, expectedBuildRaw } = parseVerifyCliArgs(argv);
  const expectedHeader = normalizeExpectedBuildId(expectedBuildRaw);

  if (!/^[0-9a-f]{7,40}$/.test(expectedHeader ?? '')) {
    console.error('Usage: node scripts/verify-pages-release.mjs [expected-git-commit] [--retries=6] [--retry-delay-ms=5000] [--skip-guide] [--log-file=path]');
    process.exitCode = 2;
    return 2;
  }

  await waitForEdgePropagation(expectedHeader, retries, retryDelayMs, { skipGuide });

  const pageTargets = [
    { url: 'https://universal-mall-shop.pages.dev/', allowed: [200], expectedLang: 'en' },
    { url: 'https://universal-mall-shop.pages.dev/vi/', allowed: [200], expectedLang: 'vi' },
    { url: 'https://universal-mall-shop.pages.dev/en/', allowed: [200], expectedLang: 'en' },
    { url: 'https://admin-universal-mall.pages.dev/', allowed: [200, 301, 302, 303, 307, 308], expectedLang: null },
  ];
  if (!skipGuide) {
    pageTargets.push(
      { url: 'https://guide-universal-mall.pages.dev/', allowed: [200], expectedLang: 'en' },
      { url: 'https://guide-universal-mall.pages.dev/vi/', allowed: [200], expectedLang: 'vi' },
      { url: 'https://guide-universal-mall.pages.dev/ai', allowed: [200], expectedLang: 'en' }
    );
  }

  const healthTargets = [
    { name: 'shop_health', url: 'https://universal-mall-shop.pages.dev/api/health' },
    { name: 'admin_health', url: 'https://admin-universal-mall.pages.dev/api/health' },
  ];

  const extraContracts = [
    {
      name: 'shop_sitemap',
      url: 'https://universal-mall-shop.pages.dev/sitemap.xml',
      method: 'GET',
      expectedHttp: 200,
      expectBuild: true,
      checkFn: (_res, body) => body.includes('<urlset'),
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

  if (!skipGuide) {
    extraContracts.push(
      {
        name: 'guide_ai_md',
        url: 'https://guide-universal-mall.pages.dev/ai.md',
        method: 'GET',
        expectedHttp: 200,
        expectBuild: true,
        checkFn: (res, body) =>
          (res.headers.get('content-type') || '').toLowerCase().includes('text/markdown') &&
          body.trim().length > 0,
      },
      {
        name: 'guide_ai_playbook',
        url: 'https://guide-universal-mall.pages.dev/ai/playbook.json',
        method: 'GET',
        expectedHttp: 200,
        expectBuild: true,
        checkFn: (res, body) => {
          const ct = (res.headers.get('content-type') || '').toLowerCase();
          if (!ct.includes('json')) return false;
          try {
            const parsed = JSON.parse(body);
            return Boolean(parsed && typeof parsed === 'object' && !Array.isArray(parsed));
          } catch {
            return false;
          }
        },
      },
      {
        name: 'guide_sitemap',
        url: 'https://guide-universal-mall.pages.dev/sitemap.xml',
        method: 'GET',
        expectedHttp: 200,
        expectBuild: true,
        checkFn: (_res, body) => body.includes('<urlset'),
      },
      {
        name: 'guide_robots',
        url: 'https://guide-universal-mall.pages.dev/robots.txt',
        method: 'GET',
        expectedHttp: 200,
        expectBuild: true,
        checkFn: (_res, body) => /user-agent:/i.test(body) && /sitemap:/i.test(body),
      }
    );
  }

  async function executeVerificationSweep() {
    let hasNonBuildFailure = false;
    let hasStaleBuildFailure = false;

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
          const statusOk = allowed.includes(response.status);
          const buildOk = isBuildIdMatch(build, expectedHeader);
          const ok = statusOk && buildOk && langOk;
          if (!ok) {
            if (statusOk && langOk && !buildOk) hasStaleBuildFailure = true;
            else hasNonBuildFailure = true;
          }
          return { url, http: response.status, build, expected: expectedHeader, htmlLang, expectedLang, ok };
        } catch (error) {
          hasNonBuildFailure = true;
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
          const payloadHealthy =
            response.status === 200 &&
            json?.ok === true &&
            json?.d1_ok === true &&
            typeof json?.d1_ms === 'number';
          const buildOk = isBuildIdMatch(build, expectedHeader);
          const sampleOk = payloadHealthy && buildOk;
          lastBuild = build;
          lastStatus = response.status;
          if (!sampleOk) {
            allOk = false;
            if (payloadHealthy && !buildOk) hasStaleBuildFailure = true;
            else hasNonBuildFailure = true;
          }
          samples.push({ sample: i, http: response.status, build, d1_ok: Boolean(json?.d1_ok), d1_ms: json?.d1_ms ?? null, wall_ms: wallMs, ok: sampleOk });
        } catch (error) {
          allOk = false;
          hasNonBuildFailure = true;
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
          const statusAndBodyOk = res.status === item.expectedHttp && item.checkFn(res, body);
          const buildOk = !item.expectBuild || isBuildIdMatch(build, expectedHeader);
          const ok = statusAndBodyOk && buildOk;
          if (!ok) {
            if (statusAndBodyOk && item.expectBuild && !buildOk) hasStaleBuildFailure = true;
            else hasNonBuildFailure = true;
          }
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
          hasNonBuildFailure = true;
          return { name: item.name, url: item.url, error: error.name, ok: false };
        }
      })
    );

    const results = [...pageResults, ...healthResults, ...contractResults];
    const exit = Number(results.some((row) => !row.ok));
    const onlyStaleBuildFailure = exit !== 0 && hasStaleBuildFailure && !hasNonBuildFailure;
    return { results, healthSampleSummaries, exit, onlyStaleBuildFailure };
  }

  let sweep = null;
  for (let sweepAttempt = 1; sweepAttempt <= retries; sweepAttempt += 1) {
    sweep = await executeVerificationSweep();
    if (sweep.exit === 0 || !sweep.onlyStaleBuildFailure || sweepAttempt >= retries) {
      break;
    }
    await sleepMs(retryDelayMs);
  }

  const { results, healthSampleSummaries, exit } = sweep;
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
    guide_verified: !skipGuide,
  };
  outLines.push(`VERIFY_PAGES_CANONICAL_METRICS=${JSON.stringify(canonicalMetrics)}`);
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
  return exit;
}

const isDirectEntry =
  Boolean(process.argv[1]) &&
  (import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href ||
    process.argv[1].endsWith('verify-pages-release.mjs'));

if (isDirectEntry) {
  await runVerifyPagesReleaseCli(process.argv.slice(2));
}
