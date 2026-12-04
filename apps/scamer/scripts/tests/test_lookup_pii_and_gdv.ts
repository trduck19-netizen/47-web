import { upsertNormalizedReport, listPublicReports, getPublicReportDetail, submitDispute, resolveDispute } from '../../functions/services/report_service';
import { lookupIdentifier } from '../../functions/services/lookup_service';
import { upsertTrustedAdmin } from '../../functions/services/gdv_service';
import { setDisplayPiiMode } from '../../functions/services/settings_service';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 2: Lookup Engine, PII Masking Modes, Linked Graph, GDV & Disputes ===');
  const { env } = createTestEnv();

  // Seed 1 multi-identifier report (Bank + Phone + Website + private reporterContact)
  const created = await upsertNormalizedReport(env, {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: 'admin_vn:pii_case',
    title: 'Multi-identifier scam network case',
    accusedName: 'LE MINH SAMPLE',
    amountVnd: 3200000,
    description: 'Took payment and vanished.',
    reporterName: 'Victim One',
    reporterContact: 'private.victim@example.com',
    status: 'APPROVED',
    identifiers: [
      { idType: 'BANK_ACCOUNT', value: '001122334455', bankHint: 'VCB', isPrimary: true },
      { idType: 'PHONE', value: '0900112233' },
      { idType: 'WEBSITE', value: 'phishing-sample.example.com' },
    ],
  });

  // 1. Default MASKED_LIST_EXACT_MATCH hides full STK/phone/name on public list & NEVER leaks reporter_contact
  const pubList = await listPublicReports(env.DB, { limit: 10 });
  const item = pubList.items[0];
  check(pubList.pii_mode === 'MASKED_LIST_EXACT_MATCH', 'Default PII mode is MASKED_LIST_EXACT_MATCH');
  check(item.accused_name === 'LE *** SAMPLE', 'Public list masks accused name');
  check(!JSON.stringify(item).includes('private.victim@example.com'), 'Public list NEVER exposes reporter_contact');
  check(item.identifiers.some((i: any) => i.id_type === 'BANK_ACCOUNT' && i.value.includes('**')), 'Public list masks bank account');
  check(item.identifiers.some((i: any) => i.id_type === 'WEBSITE' && i.value === 'phishing-sample.example.com'), 'Public list keeps phishing website visible');

  // 2. Bank-agnostic exact lookup (user searches account number WITHOUT specifying VCB!)
  const lk = await lookupIdentifier(env, '001122334455');
  check(lk.ok && lk.verdict === 'CAUTION' && lk.summary?.total_reports === 1, 'Bank-agnostic lookup matches VCB account via account_number_hash');
  check(
    (lk.linked_identifiers || []).some((l: any) => l.id_type === 'PHONE' && l.is_masked === true) &&
      (lk.linked_identifiers || []).some((l: any) => l.id_type === 'WEBSITE'),
    'Linked Identifiers Graph returns co-occurring phone (masked) & website'
  );

  // 3. Admin toggles to FULL_PUBLIC -> list & detail show full STK/Phone/Name (still zero reporter_contact!)
  await setDisplayPiiMode(env.DB, 'FULL_PUBLIC', 'admin_test');
  const detailFull = await getPublicReportDetail(env.DB, created.slug);
  check(detailFull?.report.accused_name === 'LE MINH SAMPLE', 'FULL_PUBLIC reveals accused full name');
  check(
    detailFull?.report.identifiers.some((i: any) => i.id_type === 'PHONE' && i.value === '0900112233' && !i.is_masked),
    'FULL_PUBLIC reveals phone number'
  );
  check(!JSON.stringify(detailFull).includes('private.victim@example.com'), 'FULL_PUBLIC still hides private reporter_contact');

  // 4. Trusted GDV / Insurance Fund verification (Real vs Fake Admin)
  await upsertTrustedAdmin(
    env,
    {
      gdvCode: 'GDV-001',
      displayName: 'Trung Gian Mau Uy Tin',
      serviceCategory: 'GAME_ACCOUNT',
      tier: 'DIAMOND',
      insuranceFundVnd: 100000000,
      status: 'ACTIVE',
      identifiers: [
        { idType: 'BANK_ACCOUNT', value: '888899990000', bankHint: 'MBBank', isPrimary: true },
        { idType: 'PHONE', value: '0900999888' },
      ],
    },
    { actorName: 'super_admin' }
  );
  const gdvLookup = await lookupIdentifier(env, '888899990000');
  check(
    gdvLookup.ok && gdvLookup.verdict === 'TRUSTED_GDV' && gdvLookup.trusted_gdv?.gdv_code === 'GDV-001' && gdvLookup.trusted_gdv?.insurance_fund_vnd === 100000000,
    'Lookup verifies active Insured GDV (Real Admin) with 100M VND fund'
  );

  // 5. Dispute upheld -> hides report & clears identifier
  const dsp = await submitDispute(env.DB, {
    reportId: created.reportId,
    identifierId: created.linkedIdentifierIds[0],
    claimantName: 'LE MINH SAMPLE',
    claimantContact: 'claimant@example.com',
    reason: 'Dispute resolved with mutual settlement.',
  });
  const resDsp = await resolveDispute(env.DB, dsp.id, 'UPHELD_REMOVED', { actorName: 'super_admin' }, 'Verified settlement receipt');
  check(resDsp.ok, 'Dispute resolved as UPHELD_REMOVED');
  const afterClear = await lookupIdentifier(env, '001122334455');
  check(afterClear.verdict === 'CLEARED', 'Upheld dispute clears identifier verdict to CLEARED');

  // 6. Regression test: Community report submitted as PENDING -> Admin approves -> Lookup becomes CAUTION (NOT stuck CLEARED!)
  const pendingSub = await upsertNormalizedReport(env, {
    sourceKey: 'SCAMER_COMMUNITY',
    title: 'Pending report awaiting approval',
    amountVnd: 900000,
    description: 'Submitted by community member.',
    status: 'PENDING',
    identifiers: [{ idType: 'PHONE', value: '0900321654' }],
  });
  const beforeApprove = await lookupIdentifier(env, '0900321654');
  check(beforeApprove.verdict === 'NO_RECORD', 'PENDING unapproved community report returns NO_RECORD before approval');

  const { moderateReport } = await import('../../functions/services/report_service');
  await moderateReport(env.DB, pendingSub.reportId, 'APPROVED', { actorName: 'super_admin' }, 'Verified bill');
  const afterApprove = await lookupIdentifier(env, '0900321654');
  check(
    afterApprove.verdict === 'CAUTION' && afterApprove.risk_score === 30,
    'After Admin APPROVED, community report transitions cleanly from PENDING to CAUTION (score=30)'
  );

  console.log(`=== Suite 2 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
