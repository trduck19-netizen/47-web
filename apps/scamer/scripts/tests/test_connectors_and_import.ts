import {
  deleteCustomSource,
  fetchFromSourceConnector,
  parseAdminVietnamBootstrapJson,
  parseAdminVietnamHtml,
  parseAdminVnDetailHtml,
  parseAdminVnListingLinks,
  parseCheckscamComVnCaseDetailHtml,
  parseCheckscamComVnHtml,
  parseVietnameseAmountVnd,
  previewDraftSourceConfig,
  runSourceSync,
  syncExternalDraftWarnings,
  syncExternalGdvsFromSource,
  upsertCrawlSource,
} from '../../functions/services/connectors/registry';
import {
  autoDetectSourceConfig,
  parseSmartPasteText,
} from '../../functions/services/connectors/generic_extractors';
import { lookupIdentifier } from '../../functions/services/lookup_service';
import { batchImportReports, moderateReport } from '../../functions/services/report_service';
import { isPathAllowedByRobots, parseRobotsTxt } from '../../functions/services/ssrf_safe_fetch';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 4: Dynamic Multi-Source Crawler, 6 Adapters, Verification Split, Masked Hints & Smart Paste ===');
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

  // 2. admin.vn listing & detail HTML parser (including .button-copy[data-value])
  const listingHtml = `<a href="https://admin.vn/scams/sample-case-1.html">Case 1</a><a href="/scams/sample-case-2.html">Case 2</a>`;
  const links = parseAdminVnListingLinks(listingHtml, 10);
  check(links.length === 2 && links[1] === 'https://admin.vn/scams/sample-case-2.html', 'admin.vn listing links parsed cleanly');

  const detailHtml = `
    <h1>Tố cáo lừa đảo bán acc game</h1>
    <div class="information-item_title">Chủ TK:</div><div class="information-item_value">NGUYEN SAMPLE (0900555666)</div>
    <div class="information-item_title">Số tài khoản</div><div class="information-item_value">102030405060 <button class="button-copy" data-value="102030405060"></button></div>
    <div class="information-item_title">Ngân hàng</div><div class="information-item_value">MBBank</div>
    <div class="information-item_title">Hạng mục</div><div class="information-item_value">Nick game</div>
    <div class="information-item_title">Số tiền</div><div class="information-item_value">1.200.000 đ</div>
    <div class="information-item_title">Nội dung</div><div class="information-item_value">Nhận tiền xong chặn liên lạc.</div>
    <div class="scammer-information scammer-information_sidebar">
      <div class="scammer-header">Người tố cáo</div>
      <div class="information-item_title">Họ và tên:</div><div class="information-item_value">REPORTER VICTIM</div>
      <div class="information-item_title">Zalo liên hệ:</div><div class="information-item_value">0900999888</div>
    </div>
  `;
  const parsedDetail = parseAdminVnDetailHtml('https://admin.vn/scams/sample-case-1.html', detailHtml);
  check(
    parsedDetail !== null &&
      parsedDetail.amountVnd === 1200000 &&
      parsedDetail.category === 'ACCOUNT_BACK' &&
      parsedDetail.accusedName === 'NGUYEN SAMPLE' &&
      parsedDetail.identifiers.some((i) => i.idType === 'BANK_ACCOUNT' && i.value === '102030405060') &&
      parsedDetail.identifiers.some((i) => i.idType === 'PHONE' && i.value === '0900555666') &&
      !parsedDetail.identifiers.some((i) => i.value === '0900999888'),
    'admin.vn detail HTML extracts .button-copy STK & paren phone while strictly excluding Người tố cáo sidebar'
  );

  // 3. Dual-track ADMIN_VN cursor advancement (Page 1 + Page 2..3 -> nextCursor = 4)
  const adminSync = await runSourceSync(env, 'ADMIN_VN', {
    triggerType: 'CRON',
    actorName: 'cron_test',
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes('robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      if (s.includes('/scams?page=2')) return new Response(`<a href="https://admin.vn/scams/hist-2.html">H2</a>`, { status: 200 });
      if (s.includes('/scams?page=3')) return new Response(`<a href="https://admin.vn/scams/hist-3.html">H3</a>`, { status: 200 });
      if (s.endsWith('/scams')) return new Response(`<a href="https://admin.vn/scams/new-1.html">N1</a>`, { status: 200 });
      return new Response(detailHtml, { status: 200 });
    },
  });
  check(adminSync.ok && adminSync.inserted === 3 && adminSync.nextCursor === '4', 'ADMIN_VN Dual-Track crawls Page 1 + 2 historical pages and advances cursor to 4');

  // 4. ADMINVIETNAM_VN JSON Bootstrap + External GDV origin separation
  const avJsonItems = parseAdminVietnamBootstrapJson(
    {
      ok: true,
      reports: [
        { id: '901', title: 'Scam deposit', stk: '8877665544', nganHang: 'VCB', sdt: '0900777888', money: 500000, status: 'approved' },
      ],
      scamProfiles: [],
    },
    10
  );
  check(avJsonItems.length === 1 && avJsonItems[0].sourceVerification === 'SOURCE_VERIFIED', 'adminvietnam.vn JSON bootstrap parser extracts reports cleanly');

  const avGdvRes = await syncExternalGdvsFromSource(
    env,
    'ADMINVIETNAM_VN',
    { actorName: 'test_admin' },
    async () =>
      new Response(
        JSON.stringify({
          ok: true,
          cards: [{ id: '1', gdvId: '1000', code: 'sample-gdv', username: 'Sample External GDV', sdt: '0900123123', money: 1000000, dichVu: 'Free Fire' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
  );
  const gdvLookup = await lookupIdentifier(env, '0900123123');
  check(
    avGdvRes.ok && avGdvRes.synced === 1 && gdvLookup.trusted_gdv?.origin_type === 'EXTERNAL_SOURCE',
    'External GDV sync tags origin_type=EXTERNAL_SOURCE strictly separate from internal fund'
  );

  // Legacy HTML fallback check
  const avnHtml = `<article><a href="/report/101">STK: 9988776655 Vietcombank SĐT 0900777888 lừa cọc</a></article>`;
  check(parseAdminVietnamHtml('https://adminvietnam.vn/scam-reports', avnHtml, 10).length === 1, 'adminvietnam.vn HTML fallback preserved');
  check(
    parseCheckscamComVnHtml('https://checkscam.com.vn/canh-bao', `<a href="/canh-bao/vu-viec-1">STK 5566778899 ACB 0900333444 lừa đảo</a>`, 10).length === 1,
    'checkscam.com.vn inline card fallback preserved'
  );

  // 5. CHECKSCAM_COM_VN /ho-so/SC-* strict separation: Đã kiểm duyệt (APPROVED + public hint) vs Chờ duyệt (PENDING + hidden hint)
  const verifiedCaseHtml = `
    <h1>STK VPBank 901*****868 bị tố nhận cọc khách sạn</h1>
    <div>SC-2026-000044 Đã kiểm duyệt Hình thức Nhận tiền không giao dịch vụ Sản phẩm Đặt phòng Thiệt hại 10.000.000đ Định danh bị tố cáo Số tài khoản VPBank : 901*****868 Số điện thoại : 079*****55</div>
  `;
  const unverifiedCaseHtml = `
    <h1>bị lừa mất acc game</h1>
    <div>SC-2026-000058 Chờ duyệt Hồ sơ chưa được kiểm duyệt Hình thức Khác Sản phẩm acc game Thiệt hại 500.000đ Định danh bị tố cáo Số tài khoản MBBank : 802*****999</div>
  `;
  const vParsed = parseCheckscamComVnCaseDetailHtml('https://checkscam.com.vn/ho-so/SC-2026-000044', verifiedCaseHtml, true);
  const uParsed = parseCheckscamComVnCaseDetailHtml('https://checkscam.com.vn/ho-so/SC-2026-000058', unverifiedCaseHtml, true);
  check(
    vParsed?.status === 'APPROVED' &&
      vParsed?.sourceVerification === 'SOURCE_VERIFIED' &&
      uParsed?.status === 'PENDING' &&
      uParsed?.sourceVerification === 'SOURCE_UNVERIFIED',
    'checkscam.com.vn strictly separates SOURCE_VERIFIED (APPROVED) vs SOURCE_UNVERIFIED (PENDING)'
  );

  const csSync = await runSourceSync(env, 'CHECKSCAM_COM_VN', {
    triggerType: 'ADMIN_MANUAL',
    actorName: 'test_admin',
    fetchImpl: async (url) => {
      const s = String(url);
      if (s.includes('robots.txt')) return new Response('User-agent: *\nAllow: /\nDisallow: /api/', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      if (s.endsWith('/canh-bao') || s.endsWith('checkscam.com.vn/')) {
        return new Response(`<a href="/ho-so/SC-2026-000044">C44</a><a href="/ho-so/SC-2026-000058">C58</a>`, { status: 200 });
      }
      if (s.endsWith('SC-2026-000044')) return new Response(verifiedCaseHtml, { status: 200 });
      return new Response(unverifiedCaseHtml, { status: 200 });
    },
  });
  check(
    csSync.ok && csSync.inserted === 2 && csSync.verifiedCount === 1 && csSync.unverifiedQueueCount === 1,
    'CHECKSCAM_COM_VN sync ingests verified case to public and unverified case to Moderation Queue'
  );

  // Lookup 90100000868 (VPBank) -> matches public verified masked hint! Lookup 80200000999 -> 0 public hints while PENDING!
  const hintHit = await lookupIdentifier(env, '90100000868', { bankHint: 'VPBank' });
  const pendingHintMiss = await lookupIdentifier(env, '80200000999', { bankHint: 'MBBank' });
  check(
    hintHit.masked_hints.length === 1 && pendingHintMiss.masked_hints.length === 0,
    'Lookup surfaces masked_hints ONLY for approved/verified records, hiding unverified queue items'
  );

  // Approve the pending external report -> masked hint becomes public!
  const pendingRow = await env.DB.prepare("SELECT id FROM scamer_reports WHERE source_external_id = 'checkscam_com_vn:SC-2026-000058'").first<{ id: string }>();
  if (pendingRow) {
    await moderateReport(env.DB, pendingRow.id, 'APPROVED', { actorName: 'superadmin' }, 'Verified manually');
  }
  const afterApproveHint = await lookupIdentifier(env, '80200000999', { bankHint: 'MBBank' });
  check(afterApproveHint.masked_hints.length === 1, 'Approving SOURCE_UNVERIFIED report promotes its masked_hint to public');

  // Draft warnings sync check
  const draftWarnRes = await syncExternalDraftWarnings(env, 'CHECKSCAM_COM_VN', async (url) => {
    if (String(url).endsWith('sitemap.xml')) {
      return new Response(`<urlset><url><loc>https://checkscam.com.vn/cam-nang/mau-canh-bao</loc></url></urlset>`, { status: 200 });
    }
    return new Response(`<html><head><meta name="description" content="Tóm tắt bài viết"></head><body><h1>Cẩm nang phòng tránh giả mạo QR</h1><p>Chi tiết hướng dẫn an toàn.</p></body></html>`, { status: 200 });
  });
  const draftRow = await env.DB.prepare("SELECT status FROM scamer_warnings WHERE source_key = 'CHECKSCAM_COM_VN'").first<{ status: string }>();
  check(draftWarnRes.ok && draftWarnRes.drafted === 1 && draftRow?.status === 'DRAFT', 'External warnings sync saves strictly as DRAFT in CMS');

  // 6. CHECKSCAM_VN strictly stays IMPORT_ONLY & WAF_BLOCKED halts cleanly
  const csvnRes = await fetchFromSourceConnector('CHECKSCAM_VN');
  check(csvnRes.status === 'IMPORT_ONLY', 'CHECKSCAM_VN strictly stays IMPORT_ONLY');

  const wafSync = await runSourceSync(env, 'CHECKSCAM_COM_VN', {
    triggerType: 'ADMIN_MANUAL',
    actorName: 'test_admin',
    fetchImpl: async (url) => {
      if (String(url).endsWith('robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200, headers: { 'Content-Type': 'text/plain' } });
      return new Response('<html><title>Attention Required! | Cloudflare</title></html>', { status: 403 });
    },
  });
  check(!wafSync.ok && wafSync.status === 'WAF_BLOCKED', 'Connector halts gracefully with WAF_BLOCKED on HTTP 403');

  // 7. Dynamic Custom Source: SSRF block, Auto-Detect WP_REST_API, Preview (0 DB writes), Create, Sync & 2-Mode Delete!
  const ssrfDetect = await autoDetectSourceConfig('http://127.0.0.1:8080');
  check(!ssrfDetect.ok, 'Auto-Detect blocks non-HTTPS / loopback SSRF URLs');

  const wpMockFetch = async (url: RequestInfo | URL) => {
    const s = String(url);
    if (s.endsWith('/robots.txt')) return new Response('User-agent: *\nAllow: /', { status: 200, headers: { 'Content-Type': 'text/plain' } });
    if (s.includes('/wp-json/wp/v2/posts')) {
      return new Response(
        JSON.stringify([
          {
            id: 777,
            link: 'https://sample-wp-scam.example.com/post-777',
            title: { rendered: 'Cảnh báo lừa đảo bán vé' },
            content: { rendered: '<p>Đối tượng: TRAN TEST. STK ACB: 445566778899. SĐT: 0900444333. Thiệt hại: 3,2 triệu</p>' },
          },
        ]),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );
    }
    return new Response('Not found', { status: 404 });
  };

  const wpDetect = await autoDetectSourceConfig('https://sample-wp-scam.example.com', wpMockFetch);
  check(wpDetect.ok && wpDetect.adapterType === 'WP_REST_API', 'Auto-Detect discovers WP_REST_API automatically');

  const wpPreview = await previewDraftSourceConfig(
    {
      sourceKey: 'SAMPLE_WP',
      baseUrl: 'https://sample-wp-scam.example.com',
      listUrl: wpDetect.listUrl,
      adapterType: 'WP_REST_API',
      config: { defaultStatus: 'APPROVED' },
    },
    wpMockFetch
  );
  const countBeforeSave = await env.DB.prepare("SELECT COUNT(*) AS cnt FROM scamer_reports WHERE source_key = 'SAMPLE_WP'").first<{ cnt: number }>();
  check(wpPreview.ok && wpPreview.count === 1 && Number(countBeforeSave?.cnt || 0) === 0, 'Draft Preview extracts 3-item preview with 0 DB writes');

  const createdSrc = await upsertCrawlSource(
    env,
    {
      isCreate: true,
      sourceKey: 'SAMPLE_WP',
      displayName: 'Web WP Mẫu',
      displayNameEn: 'Sample WP Source',
      baseUrl: 'https://sample-wp-scam.example.com',
      listUrl: wpDetect.listUrl,
      adapterType: 'WP_REST_API',
      enabled: true,
      config: { defaultStatus: 'APPROVED' },
    },
    { actorName: 'superadmin' }
  );
  const customSync = await runSourceSync(env, 'SAMPLE_WP', {
    triggerType: 'ADMIN_MANUAL',
    actorName: 'superadmin',
    fetchImpl: wpMockFetch,
  });
  check(createdSrc.ok && customSync.ok && customSync.inserted === 1, 'Custom WP_REST_API source created and synced into scamer-db');

  // Delete Mode 1 (Archive & Keep Approved Reports)
  const delKeep = await deleteCustomSource(env, 'SAMPLE_WP', false, { actorName: 'superadmin' });
  const keptLookup = await lookupIdentifier(env, '445566778899');
  check(delKeep.ok && delKeep.mode === 'ARCHIVED_KEPT_REPORTS' && keptLookup.verdict === 'CAUTION', 'Delete Mode 1 archives custom source while preserving approved reports');

  // Re-enable & test Delete Mode 2 (Purge Reports + Recompute Identifier Score)
  await upsertCrawlSource(
    env,
    {
      isCreate: false,
      sourceKey: 'SAMPLE_WP',
      displayName: 'Web WP Mẫu',
      baseUrl: 'https://sample-wp-scam.example.com',
      listUrl: wpDetect.listUrl,
      adapterType: 'WP_REST_API',
      config: { defaultStatus: 'APPROVED' },
    },
    { actorName: 'superadmin' }
  );
  const delPurge = await deleteCustomSource(env, 'SAMPLE_WP', true, { actorName: 'superadmin' });
  const purgedLookup = await lookupIdentifier(env, '445566778899');
  check(delPurge.ok && delPurge.purged_reports === 1 && purgedLookup.verdict === 'NO_RECORD', 'Delete Mode 2 purges source reports and cleans up identifier score');

  // 8. Smart Paste (Multi-post free-form text + 10-digit 09x STK vs Phone separation + TSV) & Batch Import
  const smartRows = parseSmartPasteText(
    `Cảnh báo lừa cọc homestay Đà Lạt\nChủ TK: LE VAN MAU\nSTK MBBank: 0999888777\nSĐT: 0900666777\nThiệt hại: 2,5 triệu\n---\nWeb giả mạo nhận quà\nWebsite: qua-tang-gia-mao.example.org\nZalo: 0900111222`,
    'CHECKSCAM_VN'
  );
  check(
    smartRows.length === 2 &&
      smartRows[0].bankAccount === '0999888777' &&
      smartRows[0].phone === '0900666777' &&
      smartRows[0].amountVnd === 2500000 &&
      smartRows[1].website === 'qua-tang-gia-mao.example.org',
    'Smart Paste separates 10-digit 09x bank accounts from SĐT and extracts multi-post scam reports accurately'
  );

  const dry = await batchImportReports(
    env,
    smartRows,
    { defaultSourceKey: 'CHECKSCAM_VN', triggerType: 'SMART_PASTE', actorName: 'test_admin', dryRun: true }
  );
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
  check(dry.ok && dry.inserted === 2 && exec1.inserted === 1 && exec2.dedupMerged === 1, 'Smart Paste & Batch Import dry-run, insert, and deduplicate cleanly');

  check(
    parseVietnameseAmountVnd('2,5 triệu') === 2500000 &&
      parseVietnameseAmountVnd('300k') === 300000 &&
      parseVietnameseAmountVnd('11.161.000đ') === 11161000 &&
      parseVietnameseAmountVnd('1,5 tỷ') === 1500000000,
    'Vietnamese currency parser handles tỷ/triệu/k/formatted VND accurately'
  );

  console.log(`=== Suite 4 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
