// Read-only production release gate. Never follows redirects or sends credentials.
const expectedBuild = process.argv[2]?.toLowerCase();
if (!/^[0-9a-f]{7,40}$/.test(expectedBuild ?? '')) {
  console.error('Usage: node scripts/verify-pages-release.mjs <expected-git-commit>');
  process.exit(2);
}
const expectedHeader = expectedBuild.slice(0, 7);
const targets = [
  ['https://universal-mall-shop.pages.dev/', [200]],
  ['https://universal-mall-shop.pages.dev/en/', [200]],
  ['https://admin-universal-mall.pages.dev/', [200, 301, 302, 303, 307, 308]],
];
const results = await Promise.all(targets.map(async ([url, allowed]) => {
  try {
    const response = await fetch(url, {
      redirect: 'manual',
      cache: 'no-store',
      headers: { 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(12_000),
    });
    await response.body?.cancel();
    const build = response.headers.get('x-build-id')?.toLowerCase() ?? null;
    const ok = allowed.includes(response.status) && build === expectedHeader;
    return { url, http: response.status, build, expected: expectedHeader, ok };
  } catch (error) {
    return { url, expected: expectedHeader, error: error.name, ok: false };
  }
}));
for (const row of results) console.log(JSON.stringify(row));
const exit = Number(results.some(row => !row.ok));
console.log(`PRODUCTION_VERIFY_EXIT=${exit}`);
process.exitCode = exit;
