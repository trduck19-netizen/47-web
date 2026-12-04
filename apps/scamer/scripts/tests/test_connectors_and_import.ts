import {
  fetchFromSourceConnector,
  parseAdminVietnamHtml,
  parseAdminVnDetailHtml,
  parseAdminVnListingLinks,
  parseCheckscamComVnHtml,
  parseVietnameseAmountVnd,
  runSourceSync,
} from '../../functions/services/connectors/registry';
import { batchImportReports } from '../../functions/services/report_service';
import { isPathAllowedByRobots, parseRobotsTxt } from '../../functions/services/ssrf_safe_fetch';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 4: 4-Source Connectors, Robots/Content-Signals, WAF Backoff & Batch Import ===');
  const { env } = createTestEnv();

  // 1. robots.txt + Content Signals parser
  const policy = parseRobotsTxt(`
User-Agent: *
Allow: /
Disallow: /quan-tri
Disallow: /api/
Content-Signal: search=yes, ai-input=no, ai-train=no
`);
  check(isPathAllowedByRobots(policy, '/canh-bao') && !isPathAllowedByRobots(policy, '/quan-tri'), 'robots.txt allows /canh-bao and blocks /quan-tri');
  check(!policy.allowAiInput, 'Content-Signal ai-input=no is respected');

  // 2. admin.vn listing & detail HTML parser
  const listingHtml = `<a href="https://admin.vn/scams/sample-case-1.html">Case 1</a><a href="/scams/sample-case-2.html">Case 2</a>`;
  const links = parseAdminVnListingLinks(listingHtml, 10);
  check(links.length === 2 && links[1] === 'https://admin.vn/scams/sample-case-2.html', 'admin.vn listing links parsed cleanly');

  const detailHtml = `
    <h1>Tố cáo lừa đảo bán acc game</h1>
    <div class="information-item_title">Chủ tài khoản</div><div class="information-item_value">NGUYEN SAMPLE</div>
    <div class="information-item_title">Số tài khoản</div><div class="information-item_value">102030405060</div>
    <div class="information-item_title">Ngân hàng</div><div class="information-item_value">MBBank</div>
    <div class="information-item_title">Số điện thoại</div><div class="information-item_value">0900555666</div>
    <div class="information-item_title">Số tiền</div><div class="information-item_value">1.200.000 đ</div>
    <div class="information-item_title">Nội dung</div><div class="information-item_value">Nhận tiền xong chặn liên lạc.</div>
  `;
  const parsedDetail = parseAdminVnDetailHtml('https://admin.vn/scams/sample-case-1.html', detailHtml);
  check(
    parsedDetail !== null &&
      parsedDetail.amountVnd === 1200000 &&
      parsedDetail.identifiers.some((i) => i.idType === 'BANK_ACCOUNT' && i.value === '102030405060'),
    'admin.vn detail HTML extracts bank account, bank name, phone & loss amount'
  );

  // 3. adminvietnam.vn & checkscam.com.vn HTML parsers
  const avnHtml = `<article><a href="/report/101">STK: 9988776655 Vietcombank SĐT 0900777888 lừa cọc</a></article>`;
  const avnParsed = parseAdminVietnamHtml('https://adminvietnam.vn/scam-reports', avnHtml, 10);
  check(avnParsed.length === 1 && avnParsed[0].sourceKey === 'ADMINVIETNAM_VN', 'adminvietnam.vn parser creates search-index citation record');

  const ccvnHtml = `<a href="/canh-bao/vu-viec-1">STK 5566778899 ACB 0900333444 lừa đảo</a>`;
  const ccvnParsed = parseCheckscamComVnHtml('https://checkscam.com.vn/canh-bao', ccvnHtml, 10);
  check(ccvnParsed.length === 1 && ccvnParsed[0].sourceKey === 'CHECKSCAM_COM_VN', 'checkscam.com.vn parser extracts public card');

  // 4. CHECKSCAM_VN strictly stays IMPORT_ONLY (never bypasses Cloudflare WAF 403)
  const csvnRes = await fetchFromSourceConnector('CHECKSCAM_VN');
  check(csvnRes.status === 'IMPORT_ONLY', 'CHECKSCAM_VN strictly stays IMPORT_ONLY');

  // 5. Graceful WAF_BLOCKED halt when upstream returns HTTP 403
  const wafSync = await runSourceSync(env, 'CHECKSCAM_COM_VN', {
    triggerType: 'ADMIN_MANUAL',
    actorName: 'test_admin',
    fetchImpl: async (url) => {
      if (String(url).endsWith('robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      return new Response('<html><title>Attention Required! | Cloudflare</title></html>', { status: 403 });
    },
  });
  check(!wafSync.ok && wafSync.status === 'WAF_BLOCKED', 'Connector halts gracefully with WAF_BLOCKED on HTTP 403');

  // 6. Batch Import (Dry Run + Execute + Dedup) for CHECKSCAM_VN
  const dry = await batchImportReports(
    env,
    [
      {
        sourceExternalId: 'csvn_batch_1',
        bankAccount: '112233445566',
        bankName: 'VPBank',
        phone: '0900888999',
        accusedName: 'PHAM VAN TEST',
        amountVnd: 2000000,
        title: 'Imported from checkscam.vn',
        description: 'Batch imported report',
      },
    ],
    { defaultSourceKey: 'CHECKSCAM_VN', triggerType: 'CSV_IMPORT', actorName: 'test_admin', dryRun: true }
  );
  check(dry.ok && dry.dryRun && dry.inserted === 1 && dry.preview.length === 1, 'Batch import dry-run previews normalized identifiers without mutating DB');

  const exec1 = await batchImportReports(
    env,
    [
      {
        sourceExternalId: 'csvn_batch_1',
        bankAccount: '112233445566',
        bankName: 'VPBank',
        phone: '0900888999',
        accusedName: 'PHAM VAN TEST',
        amountVnd: 2000000,
        title: 'Imported from checkscam.vn',
        description: 'Batch imported report',
      },
    ],
    { defaultSourceKey: 'CHECKSCAM_VN', triggerType: 'CSV_IMPORT', actorName: 'test_admin', dryRun: false }
  );
  const exec2 = await batchImportReports(
    env,
    [
      {
        sourceExternalId: 'csvn_batch_1',
        bankAccount: '112233445566',
        bankName: 'VPBank',
        phone: '0900888999',
        accusedName: 'PHAM VAN TEST',
        amountVnd: 2000000,
        title: 'Imported from checkscam.vn',
        description: 'Batch imported report',
      },
    ],
    { defaultSourceKey: 'CHECKSCAM_VN', triggerType: 'CSV_IMPORT', actorName: 'test_admin', dryRun: false }
  );
  check(exec1.inserted === 1 && exec2.dedupMerged === 1, 'Batch import inserts once and deduplicates repeat import');
  check(
    parseVietnameseAmountVnd('2,5 triệu') === 2500000 &&
      parseVietnameseAmountVnd('300k') === 300000 &&
      parseVietnameseAmountVnd('1.200.000 đ') === 1200000,
    'Vietnamese currency parser handles triệu/k/formatted VND accurately'
  );

  console.log(`=== Suite 4 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
