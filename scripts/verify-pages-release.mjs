// Read-only production release gate. Never follows redirects or sends credentials.
// Asserts X-Build-Id parity, <html lang="vi|en"> (C-B2), and /api/health D1 readiness (A8).
const expectedBuild = process.argv[2]?.toLowerCase();
if (!/^[0-9a-f]{7,40}$/.test(expectedBuild ?? '')) {
  console.error('Usage: node scripts/verify-pages-release.mjs <expected-git-commit>');
  process.exit(2);
}
const expectedHeader = expectedBuild.slice(0, 7);

const pageTargets = [
  { url: 'https://universal-mall-shop.pages.dev/', allowed: [200], expectedLang: 'vi' },
  { url: 'https://universal-mall-shop.pages.dev/en/', allowed: [200], expectedLang: 'en' },
  { url: 'https://admin-universal-mall.pages.dev/', allowed: [200, 301, 302, 303, 307, 308], expectedLang: null },
];

const healthTargets = [
  'https://universal-mall-shop.pages.dev/api/health',
  'https://admin-universal-mall.pages.dev/api/health',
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

const healthResults = await Promise.all(
  healthTargets.map(async (url) => {
    try {
      const response = await fetch(url, {
        redirect: 'manual',
        cache: 'no-store',
        headers: { 'Cache-Control': 'no-cache' },
        signal: AbortSignal.timeout(12_000),
      });
      const json = await response.json().catch(() => ({}));
      const ok = response.status === 200 && json?.ok === true && json?.d1_ok === true;
      return { url, http: response.status, d1_ok: Boolean(json?.d1_ok), ok };
    } catch (error) {
      return { url, error: error.name, ok: false };
    }
  })
);

const results = [...pageResults, ...healthResults];
for (const row of results) console.log(JSON.stringify(row));
const exit = Number(results.some((row) => !row.ok));
console.log(`PRODUCTION_VERIFY_EXIT=${exit}`);
process.exitCode = exit;
