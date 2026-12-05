/**
 * Anti-404 Policy & Footer Link Verifier (Live / Staging HTTP Audit)
 * Checks every footer, terms, and 6-policy VI/EN URL + aliases for HTTP 200 OK,
 * valid HTML shell + SSR <title>, sitemap.xml inclusion, X-Build-Id parity,
 * and fail-closed MOIT badge safety (zero fake BCT logos when moitStatus === 'NONE').
 *
 * Usage:
 *   npm run verify:policy-links
 *   node scripts/verify-policy-links.mjs --base-url=https://universal-mall-shop.pages.dev --expected-sha=<sha>
 */
const args = process.argv.slice(2);
const baseUrlArg = args.find((a) => a.startsWith('--base-url='));
const shaArg = args.find((a) => a.startsWith('--expected-sha='));

const BASE_URL = (baseUrlArg ? baseUrlArg.split('=')[1] : 'https://universal-mall-shop.pages.dev').replace(/\/$/, '');
const EXPECTED_SHA = shaArg ? shaArg.split('=')[1].trim() : '';

const ROUTES_TO_VERIFY = [
  { path: '/', label: 'Home VI' },
  { path: '/en/', label: 'Home EN' },
  // 1. Pricing Policy
  { path: '/chinh-sach-gia', label: 'Pricing VI' },
  { path: '/en/chinh-sach-gia', label: 'Pricing EN' },
  { path: '/pricing-policy', label: 'Pricing Alias VI' },
  { path: '/en/pricing-policy', label: 'Pricing Alias EN' },
  // 2. Payment Policy
  { path: '/chinh-sach-thanh-toan', label: 'Payment VI' },
  { path: '/en/chinh-sach-thanh-toan', label: 'Payment EN' },
  { path: '/payment-policy', label: 'Payment Alias VI' },
  { path: '/en/payment-policy', label: 'Payment Alias EN' },
  // 3. Delivery & Refund Policy
  { path: '/chinh-sach-cung-cap-hoan-tien', label: 'Delivery & Refund VI' },
  { path: '/en/chinh-sach-cung-cap-hoan-tien', label: 'Delivery & Refund EN' },
  { path: '/delivery-refund-policy', label: 'Delivery & Refund Alias VI' },
  { path: '/en/delivery-refund-policy', label: 'Delivery & Refund Alias EN' },
  // 4. Complaint & Dispute Resolution Policy
  { path: '/chinh-sach-khieu-nai', label: 'Complaint VI' },
  { path: '/en/chinh-sach-khieu-nai', label: 'Complaint EN' },
  { path: '/complaint-policy', label: 'Complaint Alias VI' },
  { path: '/en/complaint-policy', label: 'Complaint Alias EN' },
  // 5. Conditions & Limitations on Supply
  { path: '/dieu-kien-han-che-cung-cap', label: 'Supply Restrictions VI' },
  { path: '/en/dieu-kien-han-che-cung-cap', label: 'Supply Restrictions EN' },
  { path: '/service-restrictions', label: 'Supply Restrictions Alias VI' },
  { path: '/en/service-restrictions', label: 'Supply Restrictions Alias EN' },
  // 6. Online Support / Help Center
  { path: '/ho-tro-truc-tuyen', label: 'Online Support VI' },
  { path: '/en/ho-tro-truc-tuyen', label: 'Online Support EN' },
  { path: '/online-support', label: 'Online Support Alias VI' },
  { path: '/en/online-support', label: 'Online Support Alias EN' },
  { path: '/ho-tro', label: 'Support Center VI' },
  { path: '/en/ho-tro', label: 'Support Center EN' },
  { path: '/support', label: 'Support Alias VI' },
  // Core Legal & Footer Links
  { path: '/dieu-khoan', label: 'Terms VI' },
  { path: '/en/dieu-khoan', label: 'Terms EN' },
  { path: '/quy-dinh-nguoi-ban', label: 'Seller Rules VI' },
  { path: '/en/quy-dinh-nguoi-ban', label: 'Seller Rules EN' },
  { path: '/bao-mat', label: 'Privacy VI' },
  { path: '/en/bao-mat', label: 'Privacy EN' },
  { path: '/san-pham-cam-ban', label: 'Prohibited Alias VI' },
];

const EXPECTED_SITEMAP_URLS = [
  `${BASE_URL}/chinh-sach-gia`,
  `${BASE_URL}/en/chinh-sach-gia`,
  `${BASE_URL}/chinh-sach-thanh-toan`,
  `${BASE_URL}/en/chinh-sach-thanh-toan`,
  `${BASE_URL}/chinh-sach-cung-cap-hoan-tien`,
  `${BASE_URL}/en/chinh-sach-cung-cap-hoan-tien`,
  `${BASE_URL}/chinh-sach-khieu-nai`,
  `${BASE_URL}/en/chinh-sach-khieu-nai`,
  `${BASE_URL}/dieu-kien-han-che-cung-cap`,
  `${BASE_URL}/en/dieu-kien-han-che-cung-cap`,
  `${BASE_URL}/ho-tro-truc-tuyen`,
  `${BASE_URL}/en/ho-tro-truc-tuyen`,
  `${BASE_URL}/ho-tro`,
  `${BASE_URL}/en/ho-tro`,
];

const FORBIDDEN_UNOFFICIAL_MOIT_TOKENS = [
  'logosalenoti',
  'dathongbao',
  'dadangky',
  'bocongthuong',
];

async function fetchWithTimeout(url) {
  return fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(10000),
    headers: { 'User-Agent': 'UniversalMall-PolicyLinkVerifier/1.0' },
  });
}

async function main() {
  console.log(`\n🔍 [VERIFY POLICY LINKS] Base URL: ${BASE_URL}${EXPECTED_SHA ? ` | Expected X-Build-Id: ${EXPECTED_SHA}` : ''}\n`);
  const failures = [];
  let passedRoutes = 0;

  for (const item of ROUTES_TO_VERIFY) {
    const fullUrl = `${BASE_URL}${item.path}`;
    try {
      const res = await fetchWithTimeout(fullUrl);
      const html = await res.text();
      const buildId = (res.headers.get('x-build-id') || '').trim();
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      const title = titleMatch ? titleMatch[1].trim() : '';

      const issues = [];
      if (res.status !== 200) issues.push(`HTTP ${res.status}`);
      if (!contentType.includes('text/html')) issues.push(`unexpected content-type ${contentType}`);
      if (!title) issues.push('missing <title>');
      if (EXPECTED_SHA && buildId !== EXPECTED_SHA) {
        issues.push(`X-Build-Id=${buildId || 'none'} !== ${EXPECTED_SHA}`);
      }
      if (!html.includes('<div id="root">')) issues.push('missing SPA #root mount');

      if (issues.length > 0) {
        failures.push(`${item.path} (${item.label}): ${issues.join('; ')}`);
        console.error(`  ❌ ${item.path} — ${issues.join('; ')}`);
      } else {
        passedRoutes += 1;
        console.log(`  ✅ ${res.status} ${item.path} [X-Build-Id=${buildId || 'n/a'}] — ${title.slice(0, 72)}`);
      }
    } catch (err) {
      failures.push(`${item.path} (${item.label}): ${err?.message || err}`);
      console.error(`  ❌ ${item.path} — ${err?.message || err}`);
    }
  }

  // Verify /sitemap.xml
  console.log('\n🗺️  Checking /sitemap.xml ...');
  try {
    const smRes = await fetchWithTimeout(`${BASE_URL}/sitemap.xml`);
    const smXml = await smRes.text();
    if (smRes.status !== 200) {
      failures.push(`/sitemap.xml returned HTTP ${smRes.status}`);
    } else {
      let smMatched = 0;
      for (const expectedLoc of EXPECTED_SITEMAP_URLS) {
        if (smXml.includes(`<loc>${expectedLoc}</loc>`)) {
          smMatched += 1;
        } else {
          failures.push(`/sitemap.xml missing <loc>${expectedLoc}</loc>`);
        }
      }
      console.log(`  ✅ /sitemap.xml HTTP 200 — ${smMatched}/${EXPECTED_SITEMAP_URLS.length} policy URLs present`);
    }
  } catch (err) {
    failures.push(`/sitemap.xml fetch error: ${err?.message || err}`);
  }

  // Verify /api/brand SSOT + Anti-Fake MOIT Guard
  console.log('\n🛡️  Checking /api/brand SSOT & Anti-Fake MOIT Guard ...');
  try {
    const brandRes = await fetchWithTimeout(`${BASE_URL}/api/brand`);
    const brandBody = await brandRes.json();
    if (brandRes.status !== 200 || !brandBody?.success || !brandBody?.brand) {
      failures.push(`/api/brand returned HTTP ${brandRes.status}`);
    } else {
      const b = brandBody.brand;
      const moitStatus = String(b.moitStatus || 'NONE');
      console.log(`  ✅ /api/brand HTTP 200 — brandName="${b.brandName}", moitStatus="${moitStatus}", legalEntityName="${b.legalEntityName || ''}", taxCode="${b.taxCode || ''}"`);
      if (moitStatus === 'NONE') {
        const homeHtml = await (await fetchWithTimeout(`${BASE_URL}/`)).text();
        const lowerHome = homeHtml.toLowerCase();
        for (const tok of FORBIDDEN_UNOFFICIAL_MOIT_TOKENS) {
          if (lowerHome.includes(tok)) {
            failures.push(`Homepage HTML contains unofficial MOIT token "${tok}" while moitStatus === NONE`);
          }
        }
        console.log('  ✅ Anti-Fake MOIT Guard verified: 0 unofficial BCT badge tokens in homepage HTML');
      }
    }
  } catch (err) {
    failures.push(`/api/brand check error: ${err?.message || err}`);
  }

  console.log(`\n📊 SUMMARY: ${passedRoutes}/${ROUTES_TO_VERIFY.length} routes HTTP 200 OK | Failures: ${failures.length}`);
  if (failures.length > 0) {
    console.error('\n❌ POLICY LINK VERIFICATION FAILED:');
    for (const f of failures) console.error(`  - ${f}`);
    process.exit(1);
  }
  console.log('🎉 ALL POLICY LINKS, SITEMAP & ANTI-FAKE MOIT CHECKS PASSED!\n');
}

main().catch((err) => {
  console.error('❌ Fatal verifier error:', err);
  process.exit(1);
});
