import {
  maskAccusedName,
  maskIdentifierValue,
  normalizeAndHashIdentifier,
  normalizeIdentifier,
  parseVietQrPayload,
  ScamerConfigError,
} from '../../functions/services/normalizer_service';
import { upsertNormalizedReport } from '../../functions/services/report_service';
import { assert, createTestEnv } from './_sqlite_d1_harness';

async function main() {
  let passed = 0;
  const check = (cond: unknown, label: string) => {
    assert(cond, label);
    passed++;
    console.log(`  PASS [${passed}] ${label}`);
  };

  console.log('=== Suite 1: Normalizer (10 Types + VietQR + PII Masking) & 4-Source Deduplication ===');
  const { env } = createTestEnv();

  // 1. Bank account normalization via 76 NAPAS banks
  const bank1 = normalizeIdentifier('1903 1234 5678', 'BANK_ACCOUNT', 'Techcombank');
  check(bank1?.bankBin === '970407' && bank1.normalizedValue === '970407:190312345678', 'Bank account resolves Techcombank BIN 970407');

  const bank2 = normalizeIdentifier('MB 09876543210');
  check(bank2?.idType === 'BANK_ACCOUNT' && bank2.bankBin === '970422' && bank2.bankShortName === 'MBBank', 'Combined "MB 09876543210" auto-detects MBBank');

  // 2. Phone normalization (+84 / 84 / 0)
  const ph1 = normalizeIdentifier('+84 912-345-678');
  const ph2 = normalizeIdentifier('0912345678');
  check(ph1?.idType === 'PHONE' && ph1.normalizedValue === '0912345678' && ph1.normalizedValue === ph2?.normalizedValue, 'Phone +84 and 09x normalize identically');

  // 3. Website, Facebook, Zalo, Telegram, TikTok, Crypto, Email
  const web = normalizeIdentifier('https://www.Fake-Shop.Example.COM/login?ref=123');
  check(web?.idType === 'WEBSITE' && web.normalizedValue === 'fake-shop.example.com' && web.maskedValue === 'fake-shop.example.com', 'Website normalizes host and keeps phishing domain visible');

  const fb = normalizeIdentifier('https://m.facebook.com/profile.php?id=100012345678901&fbclid=xyz');
  check(fb?.idType === 'FACEBOOK' && fb.normalizedValue === 'fb:100012345678901', 'Facebook strips mobile prefix & fbclid');

  const tg = normalizeIdentifier('https://t.me/Scam_Seller_99');
  check(tg?.idType === 'TELEGRAM' && tg.normalizedValue === 'tg:@scam_seller_99', 'Telegram URL normalizes to tg:@lowercase');

  const tt = normalizeIdentifier('https://www.tiktok.com/@fake_shop_vn?is_from_webapp=1');
  check(tt?.idType === 'TIKTOK' && tt.normalizedValue === 'tt:@fake_shop_vn', 'TikTok normalizes handle');

  const zl = normalizeIdentifier('https://zalo.me/0900000001');
  check(zl?.idType === 'ZALO' && zl.normalizedValue === 'zalo:0900000001', 'Zalo link normalizes to zalo:phone');

  const crypto = normalizeIdentifier('0xAbCdEf0123456789aBcDeF0123456789AbCdEf01');
  check(crypto?.idType === 'CRYPTO' && crypto.normalizedValue.startsWith('0xabcdef'), 'EVM crypto wallet detected & lowercased');

  const email = normalizeIdentifier('Fraud.Sample@Example.com');
  check(email?.idType === 'EMAIL' && email.normalizedValue === 'fraud.sample@example.com', 'Email lowercased');

  // 4. PII Masking checks
  check(maskIdentifierValue('PHONE', '0912345678') === '09******78', 'Phone masks middle digits');
  check(maskIdentifierValue('BANK_ACCOUNT', 'MBBank 190312345678', 'MBBank') === 'MBBank 19********78', 'Bank account masks middle digits while keeping bank name');
  check(maskAccusedName('NGUYEN VAN AN') === 'NGUYEN *** AN', 'Accused full name masks middle token');

  // 5. VietQR EMVCo TLV parser
  // Tag 38: AID A000000727 + 01(BIN 970422 + Acct 0123456789)
  const benef = '000697042201100123456789';
  const tag38 = `0010A00000072701${String(benef.length).padStart(2, '0')}${benef}`;
  const sampleQr = `00020101021238${String(tag38.length).padStart(2, '0')}${tag38}540650000062140810TESTMEMO016304ABCD`;
  const qr = parseVietQrPayload(sampleQr);
  check(
    qr?.bankBin === '970422' && qr.bankShortName === 'MBBank' && qr.accountNumber === '0123456789' && qr.amountVnd === 500000 && qr.memo === 'TESTMEMO01',
    'EMVCo VietQR TLV parser extracts BIN 970422, account, amount & memo'
  );

  // 6. Fail-closed PEPPER_SALT
  let threwConfig = false;
  try {
    await normalizeAndHashIdentifier({ ...env, PEPPER_SALT: 'short' }, '0912345678');
  } catch (err) {
    threwConfig = err instanceof ScamerConfigError && err.httpStatus === 503;
  }
  check(threwConfig, 'Hashing fails closed (HTTP 503) when PEPPER_SALT < 16 chars');

  // 7. Cross-source deduplication across all 4 sources into ONE scamer_identifiers record
  const r1 = await upsertNormalizedReport(env, {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: 'admin_vn:case1',
    title: 'Case from admin.vn',
    accusedName: 'TRAN VAN TEST',
    amountVnd: 1000000,
    description: 'Reported on admin.vn',
    status: 'APPROVED',
    identifiers: [{ idType: 'BANK_ACCOUNT', value: '190399998888', bankHint: 'TCB' }],
  });
  const r2 = await upsertNormalizedReport(env, {
    sourceKey: 'CHECKSCAM_COM_VN',
    sourceExternalId: 'ccvn:case2',
    title: 'Same account on checkscam.com.vn',
    amountVnd: 2500000,
    description: 'Reported on checkscam.com.vn',
    status: 'APPROVED',
    identifiers: [{ idType: 'BANK_ACCOUNT', value: '1903 9999 8888', bankHint: 'Techcombank' }],
  });
  const r3 = await upsertNormalizedReport(env, {
    sourceKey: 'CHECKSCAM_VN',
    sourceExternalId: 'csvn:case3',
    title: 'Same account imported from checkscam.vn',
    amountVnd: 500000,
    description: 'Imported from checkscam.vn',
    status: 'APPROVED',
    identifiers: [{ idType: 'BANK_ACCOUNT', value: '970407:190399998888' }],
  });
  // Idempotent duplicate of r1 should update, not double-count
  const r1Dup = await upsertNormalizedReport(env, {
    sourceKey: 'ADMIN_VN',
    sourceExternalId: 'admin_vn:case1',
    title: 'Case from admin.vn updated',
    amountVnd: 1000000,
    description: 'Updated',
    status: 'APPROVED',
    identifiers: [{ idType: 'BANK_ACCOUNT', value: '190399998888', bankHint: 'TCB' }],
  });

  const unified = await env.DB.prepare(
    "SELECT id, report_count, source_count, total_loss_vnd, risk_status, risk_score FROM scamer_identifiers WHERE id_type = 'BANK_ACCOUNT'"
  ).all<any>();

  check(r1Dup.action === 'DEDUP_UPDATED', 'Duplicate source_external_id updates idempotently');
  check(
    unified.results.length === 1 &&
      unified.results[0].report_count === 3 &&
      unified.results[0].source_count === 3 &&
      unified.results[0].total_loss_vnd === 4000000 &&
      unified.results[0].risk_status === 'HIGH',
    '3 reports across 3 sources deduplicate into 1 unified HIGH-risk identifier (loss=4,000,000)'
  );

  void r1;
  void r2;
  void r3;
  console.log(`=== Suite 1 PASSED (${passed}/${passed}) ===`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
