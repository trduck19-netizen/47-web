/**
 * Universal EMVCo & Local Banking QR Builder (Phase 8.2 — 0 npm dependencies)
 * Reuses SSOT crc16Ccitt, tlv, BANK_BIN_MAP, getBankBin, generateVietQrPayload from marketplace_service.ts.
 * Supports 9 standards:
 *  1. LOCAL_VIETQR     (Vietnam NAPAS 247 — SSOT delegate)
 *  2. LOCAL_PROMPTPAY  (Thailand Tag 29 subtag 01/02/03 — disallows MEMO_AND_AMOUNT)
 *  3. LOCAL_SGQR       (Singapore PayNow Tag 26 SG.PAYNOW)
 *  4. LOCAL_KHQR       (Cambodia Bakong Tag 29/30, 58=KH, 53=116|840)
 *  5. LOCAL_PIX        (Brazil BR Code Tag 26 br.gov.bcb.pix, TxID <= 25 A-Z0-9)
 *  6. LOCAL_UPI        (India NPCI upi://pay URI)
 *  7. LOCAL_SEPA       (Europe EPC069-12 — exact 12 lines)
 *  8. LOCAL_SWISSQR    (Switzerland SIX QR-bill SPC 0200 — exact 31 lines ending 'EPD')
 *  9. LOCAL_LAOQR      (Laos LAPNet LaoQR Tag 38, 58=LA, 53=418 LAK, CRC16-CCITT)
 */
import {
  BANK_BIN_MAP,
  crc16Ccitt,
  generateVietQrPayload,
  getBankBin,
  tlv,
} from './marketplace_service';
import { SellerGatewayConfigError } from './seller_gateway_shared';

export { BANK_BIN_MAP, crc16Ccitt, generateVietQrPayload, getBankBin, tlv };

export type LocalQrStandard =
  | 'LOCAL_VIETQR'
  | 'LOCAL_PROMPTPAY'
  | 'LOCAL_SGQR'
  | 'LOCAL_KHQR'
  | 'LOCAL_PIX'
  | 'LOCAL_UPI'
  | 'LOCAL_SEPA'
  | 'LOCAL_SWISSQR'
  | 'LOCAL_LAOQR';

const MEMO_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/**
 * Generates an 11-char collision-resistant memo code: 'P47' + 8 crypto-random uppercase A-Z0-9 chars.
 */
export function generateUniversalQrMemoCode(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let suffix = '';
  for (let i = 0; i < 8; i++) {
    suffix += MEMO_ALPHABET[bytes[i] % MEMO_ALPHABET.length];
  }
  return `P47${suffix}`;
}

export function verifyEmvcoCrc16(payload: string): boolean {
  if (!payload || payload.length < 8) return false;
  const body = payload.slice(0, -4);
  const tail = payload.slice(-4).toUpperCase();
  if (!body.endsWith('6304')) return false;
  return crc16Ccitt(body) === tail;
}

function sanitizeAscii(raw: unknown, maxLen: number, fallback = ''): string {
  const clean = String(raw ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\u0111/g, 'd')
    .replace(/\u0110/g, 'D')
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/[\r\n]/g, ' ')
    .trim();
  return (clean || fallback).slice(0, maxLen);
}

function appendEmvcoCrc(rawWithoutCrc: string): string {
  const withTag = `${rawWithoutCrc}6304`;
  return `${withTag}${crc16Ccitt(withTag)}`;
}

function formatAmount(amountMinor: number, exponent: 0 | 2): string {
  const clean = Math.max(0, Math.round(Number(amountMinor) || 0));
  if (exponent === 0) return String(clean);
  return (clean / 100).toFixed(2);
}

/** 1. LOCAL_VIETQR — delegates 100% to SSOT generateVietQrPayload */
export function buildVietQrLocal(params: {
  bankName: string;
  accountNumber: string;
  amountVnd: number;
  memo: string;
}): string {
  const bankName = String(params.bankName || '').trim();
  const accountNumber = String(params.accountNumber || '').replace(/\s+/g, '');
  if (!bankName || !accountNumber) {
    throw new SellerGatewayConfigError('INVALID_VIETQR_CONFIG', 'VietQR requires a bank name and account number.', 400);
  }
  return generateVietQrPayload({
    bankName,
    accountNumber,
    amount: Math.max(0, Math.round(Number(params.amountVnd) || 0)),
    content: params.memo || '',
  });
}

/** 2. LOCAL_PROMPTPAY — EMVCo Tag 29 (AID A000000677010111), subtag 01/02/03, forbids MEMO_AND_AMOUNT */
export function buildPromptPayQr(params: {
  proxyType?: 'MOBILE' | 'NATIONAL_ID' | 'EWALLET';
  proxyValue: string;
  amountMinorThb: number;
  matchMode?: string;
}): string {
  if (String(params.matchMode || '').toUpperCase() === 'MEMO_AND_AMOUNT') {
    throw new SellerGatewayConfigError(
      'PROMPTPAY_MEMO_UNSUPPORTED',
      'Personal PromptPay does not reliably transmit Tag 62 memo; please choose EXACT_AMOUNT_ONLY, SLIP_OCR_VERIFY, or MANUAL_CONFIRM.',
      400
    );
  }

  const digits = String(params.proxyValue || '').replace(/\D+/g, '');
  let subTag: '01' | '02' | '03';
  let formattedTarget: string;

  const explicitType = String(params.proxyType || '').toUpperCase();
  if (explicitType === 'EWALLET' || (!explicitType && digits.length === 15)) {
    if (digits.length !== 15) {
      throw new SellerGatewayConfigError('INVALID_PROMPTPAY_PROXY', 'PromptPay e-Wallet ID must be exactly 15 digits.', 400);
    }
    subTag = '03';
    formattedTarget = digits;
  } else if (explicitType === 'NATIONAL_ID' || (!explicitType && digits.length === 13 && !digits.startsWith('0066'))) {
    if (digits.length !== 13) {
      throw new SellerGatewayConfigError('INVALID_PROMPTPAY_PROXY', 'PromptPay National/Tax ID must be exactly 13 digits.', 400);
    }
    subTag = '02';
    formattedTarget = digits;
  } else {
    // MOBILE: 0812345678 (10 digits) or 66812345678 (11 digits) or 0066812345678 (13 digits)
    let phone = digits;
    if (phone.length === 10 && phone.startsWith('0')) {
      phone = `0066${phone.slice(1)}`;
    } else if (phone.length === 11 && phone.startsWith('66')) {
      phone = `00${phone}`;
    } else if (phone.length === 9) {
      phone = `0066${phone}`;
    }
    if (!/^0066\d{9}$/.test(phone)) {
      throw new SellerGatewayConfigError('INVALID_PROMPTPAY_PROXY', 'Invalid Thailand PromptPay phone number (example: 0812345678).', 400);
    }
    subTag = '01';
    formattedTarget = phone;
  }

  const tag29 = tlv('29', tlv('00', 'A000000677010111') + tlv(subTag, formattedTarget));
  const isDynamic = params.amountMinorThb > 0;
  let raw =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tag29 +
    tlv('53', '764');
  if (isDynamic) {
    raw += tlv('54', formatAmount(params.amountMinorThb, 2));
  }
  raw += tlv('58', 'TH');
  return appendEmvcoCrc(raw);
}

/** 3. LOCAL_SGQR — Singapore PayNow EMVCo Tag 26 (SG.PAYNOW) */
export function buildSgQrPayNow(params: {
  proxyType?: 'MOBILE' | 'UEN';
  proxyValue: string;
  merchantName: string;
  amountMinorSgd: number;
  memo?: string;
  expiryYyyyMmDd?: string;
}): string {
  const proxyValRaw = String(params.proxyValue || '').trim();
  if (!proxyValRaw) {
    throw new SellerGatewayConfigError('INVALID_SGQR_PROXY', 'SGQR PayNow requires a mobile number (+65...) or UEN.', 400);
  }
  const explicitProxyType = String(params.proxyType || '').toUpperCase().trim();
  const isUen = explicitProxyType === 'UEN' || (!explicitProxyType && /[A-Za-z]/.test(proxyValRaw));
  let proxyVal = proxyValRaw;
  if (!isUen) {
    const d = proxyVal.replace(/\D+/g, '');
    if (d.length === 8) proxyVal = `+65${d}`;
    else if (d.length === 10 && d.startsWith('65')) proxyVal = `+${d}`;
    else if (!proxyVal.startsWith('+')) proxyVal = `+${d}`;
  } else {
    proxyVal = proxyVal.toUpperCase().replace(/[^A-Z0-9\-.]/g, '').slice(0, 20);
  }

  const isDynamic = params.amountMinorSgd > 0;
  let tag26Val =
    tlv('00', 'SG.PAYNOW') +
    tlv('01', isUen ? '2' : '0') +
    tlv('02', proxyVal) +
    tlv('03', isDynamic ? '0' : '1');
  if (params.expiryYyyyMmDd && /^\d{8}$/.test(params.expiryYyyyMmDd)) {
    tag26Val += tlv('04', params.expiryYyyyMmDd);
  }

  let raw =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tlv('26', tag26Val) +
    tlv('52', '0000') +
    tlv('53', '702');
  if (isDynamic) {
    raw += tlv('54', formatAmount(params.amountMinorSgd, 2));
  }
  raw +=
    tlv('58', 'SG') +
    tlv('59', sanitizeAscii(params.merchantName, 25, 'MERCHANT')) +
    tlv('60', 'Singapore');
  const cleanMemo = sanitizeAscii(params.memo, 25);
  if (cleanMemo) {
    raw += tlv('62', tlv('01', cleanMemo));
  }
  return appendEmvcoCrc(raw);
}

/** 4. LOCAL_KHQR — Cambodia Bakong EMVCo Tag 29 (Individual) or Tag 30 (Merchant), 58=KH, 53=116|840 */
export function buildKhQr(params: {
  bakongAccountId: string;
  merchantId?: string;
  acquiringBank?: string;
  accountType?: 'INDIVIDUAL' | 'MERCHANT';
  merchantName: string;
  city?: string;
  currency: 'KHR' | 'USD';
  amountMinor: number;
  memo?: string;
  createdAtMs?: number;
  expiresAtMs?: number;
}): string {
  const bakongId = String(params.bakongAccountId || '').trim();
  if (!bakongId || !bakongId.includes('@')) {
    throw new SellerGatewayConfigError('INVALID_KHQR_ACCOUNT', 'KHQR requires a valid Bakong Account ID (example: shop@aba).', 400);
  }
  const currency = String(params.currency || 'KHR').toUpperCase() === 'USD' ? 'USD' : 'KHR';
  const currencyNumeric = currency === 'USD' ? '840' : '116';
  const exponent: 0 | 2 = currency === 'USD' ? 2 : 0;
  const isMerchant = String(params.accountType || '').toUpperCase() === 'MERCHANT' || Boolean(params.merchantId);

  let acctSub = tlv('00', bakongId.slice(0, 32));
  if (isMerchant) {
    if (params.merchantId) acctSub += tlv('01', sanitizeAscii(params.merchantId, 32));
    if (params.acquiringBank) acctSub += tlv('02', sanitizeAscii(params.acquiringBank, 32));
  }
  const accountTag = tlv(isMerchant ? '30' : '29', acctSub);

  const isDynamic = params.amountMinor > 0;
  let raw =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    accountTag +
    tlv('52', '5999') +
    tlv('53', currencyNumeric);
  if (isDynamic) {
    raw += tlv('54', formatAmount(params.amountMinor, exponent));
  }
  raw +=
    tlv('58', 'KH') +
    tlv('59', sanitizeAscii(params.merchantName, 25, 'KH MERCHANT')) +
    tlv('60', sanitizeAscii(params.city, 15, 'Phnom Penh'));
  const cleanMemo = sanitizeAscii(params.memo, 25);
  if (cleanMemo) {
    raw += tlv('62', tlv('01', cleanMemo));
  }
  if (isDynamic) {
    const createdMs = Math.floor(
      typeof params.createdAtMs === 'number' && Number.isFinite(params.createdAtMs) ? params.createdAtMs : Date.now()
    );
    const expiresMs = Math.floor(
      typeof params.expiresAtMs === 'number' && Number.isFinite(params.expiresAtMs) && params.expiresAtMs > createdMs
        ? params.expiresAtMs
        : createdMs + 15 * 60_000
    );
    raw += tlv('99', tlv('00', String(createdMs)) + tlv('01', String(expiresMs)));
  }
  return appendEmvcoCrc(raw);
}

/** 5. LOCAL_PIX — Brazil EMVCo BR Code (br.gov.bcb.pix), TxID <= 25 [A-Za-z0-9] */
export function buildPixBrCode(params: {
  pixKey: string;
  merchantName: string;
  city?: string;
  amountMinorBrl: number;
  txId?: string;
  description?: string;
}): string {
  const pixKey = String(params.pixKey || '').trim();
  if (!pixKey) {
    throw new SellerGatewayConfigError('INVALID_PIX_KEY', 'Pix QR requires a Pix Key (CPF/CNPJ/Email/Phone/EVP).', 400);
  }
  let tag26Val = tlv('00', 'br.gov.bcb.pix') + tlv('01', pixKey.slice(0, 77));
  const desc = sanitizeAscii(params.description, 40);
  if (desc) tag26Val += tlv('02', desc);

  const rawTxId = String(params.txId || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 25);
  const finalTxId = rawTxId || '***';

  // BCB Pix BR Code spec: static Pix key (Tag 26.01) MUST use Point of Initiation '11' even with preset Tag 54 amount
  const hasAmount = params.amountMinorBrl > 0;
  let raw =
    tlv('00', '01') +
    tlv('01', '11') +
    tlv('26', tag26Val) +
    tlv('52', '0000') +
    tlv('53', '986');
  if (hasAmount) {
    raw += tlv('54', formatAmount(params.amountMinorBrl, 2));
  }
  raw +=
    tlv('58', 'BR') +
    tlv('59', sanitizeAscii(params.merchantName, 25, 'MERCHANT').toUpperCase()) +
    tlv('60', sanitizeAscii(params.city, 15, 'SAO PAULO').toUpperCase()) +
    tlv('62', tlv('05', finalTxId));
  return appendEmvcoCrc(raw);
}

/** 6. LOCAL_UPI — India NPCI upi://pay URI */
export function buildUpiUri(params: {
  vpa: string;
  payeeName: string;
  amountMinorInr: number;
  memo: string;
}): string {
  const vpa = String(params.vpa || '').trim();
  if (!vpa || !/^[\w.\-]{2,}@[\w.\-]{2,}$/i.test(vpa)) {
    throw new SellerGatewayConfigError('INVALID_UPI_VPA', 'UPI requires a valid VPA address (example: shop@okaxis).', 400);
  }
  const q = new URLSearchParams();
  q.set('pa', vpa);
  q.set('pn', sanitizeAscii(params.payeeName, 50, 'Merchant'));
  if (params.amountMinorInr > 0) {
    q.set('am', formatAmount(params.amountMinorInr, 2));
  }
  q.set('cu', 'INR');
  const cleanRef = sanitizeAscii(params.memo, 35);
  if (cleanRef) {
    q.set('tr', cleanRef);
    q.set('tn', cleanRef);
  }
  return `upi://pay?${q.toString().replace(/%40/gi, '@')}`;
}

/** 7. LOCAL_SEPA — European Payments Council EPC069-12 (strictly 12 lines) */
export function buildSepaEpcQr(params: {
  iban: string;
  bic?: string;
  beneficiaryName: string;
  amountMinorEur: number;
  memo?: string;
}): string {
  const iban = String(params.iban || '').toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(iban)) {
    throw new SellerGatewayConfigError('INVALID_SEPA_IBAN', 'SEPA EPC QR requires a valid European IBAN.', 400);
  }
  const bic = String(params.bic || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 11);
  const name = sanitizeAscii(params.beneficiaryName, 70, 'Beneficiary');
  const amtLine = params.amountMinorEur > 0 ? `EUR${formatAmount(params.amountMinorEur, 2)}` : '';
  const memo = sanitizeAscii(params.memo, 140);

  const lines = [
    'BCD',
    '002',
    '1',
    'SCT',
    bic,
    name,
    iban,
    amtLine,
    '',
    '',
    memo,
    '',
  ];
  return lines.join('\n');
}

/** 8. LOCAL_SWISSQR — SIX Swiss QR-bill SPC 0200 (strictly 31 lines ending with 'EPD') */
export function buildSwissQrBill(params: {
  iban: string;
  creditorName: string;
  street?: string;
  buildingNo?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  currency: 'CHF' | 'EUR';
  amountMinor: number;
  memo?: string;
}): string {
  const iban = String(params.iban || '').toUpperCase().replace(/\s+/g, '');
  if (!/^(CH|LI)\d{2}[A-Z0-9]{17}$/.test(iban)) {
    throw new SellerGatewayConfigError('INVALID_SWISS_IBAN', 'Swiss QR-bill requires a 21-character Switzerland/Liechtenstein IBAN (CH/LI...).', 400);
  }
  const iid = Number(iban.slice(4, 9));
  if (Number.isFinite(iid) && iid >= 30000 && iid <= 31999) {
    throw new SellerGatewayConfigError(
      'SWISS_QR_IBAN_REQUIRES_QRR',
      'Swiss QR-IBAN (IID 30000-31999) requires a structured QRR reference; please provide a standard IBAN when using NON reference mode.',
      400
    );
  }
  const currency = String(params.currency || 'CHF').toUpperCase() === 'EUR' ? 'EUR' : 'CHF';
  const lines = [
    'SPC',                                            // 1: Header
    '0200',                                           // 2: Version
    '1',                                              // 3: Coding UTF-8
    iban,                                             // 4: Creditor IBAN
    'S',                                              // 5: Creditor Address Type (Structured)
    sanitizeAscii(params.creditorName, 70, 'Creditor'), // 6: Creditor Name
    sanitizeAscii(params.street, 70, 'Bahnhofstrasse'), // 7: Street
    sanitizeAscii(params.buildingNo, 16, '1'),        // 8: Building number
    sanitizeAscii(params.postalCode, 16, '8001'),     // 9: Postal code
    sanitizeAscii(params.city, 35, 'Zurich'),         // 10: Town
    sanitizeAscii(params.country, 2, 'CH').toUpperCase(), // 11: Country
    '', '', '', '', '', '', '',                       // 12-18: Ultimate Creditor (7 empty lines)
    params.amountMinor > 0 ? formatAmount(params.amountMinor, 2) : '', // 19: Amount
    currency,                                         // 20: Currency (CHF | EUR)
    '', '', '', '', '', '', '',                       // 21-27: Ultimate Debtor (7 empty lines)
    'NON',                                            // 28: Reference Type
    '',                                               // 29: Reference
    sanitizeAscii(params.memo, 140),                  // 30: Unstructured message
    'EPD',                                            // 31: Trailer
  ];
  return lines.join('\n');
}

/** 9. LOCAL_LAOQR — Laos LAPNet LaoQR EMVCo Tag 38 (AID A0000005241010), 58=LA, 53=418 LAK, CRC16-CCITT */
export function buildLaoQrLocal(params: {
  bankCode?: string;
  accountNumber: string;
  merchantName: string;
  city?: string;
  amountMinorLak: number;
  memo?: string;
}): string {
  const cleanAccount = String(params.accountNumber || '').replace(/\s+/g, '').replace(/[^A-Za-z0-9.\-_]/g, '').slice(0, 32);
  if (cleanAccount.length < 4) {
    throw new SellerGatewayConfigError('INVALID_LAOQR_ACCOUNT', 'LaoQR requires an account number or Merchant ID of at least 4 characters.', 400);
  }
  const cleanBankCode = sanitizeAscii(params.bankCode, 16, 'BCEL').toUpperCase().replace(/[^A-Z0-9]/g, '') || 'BCEL';
  const tag38Val =
    tlv('00', 'A0000005241010') +
    tlv('01', cleanBankCode) +
    tlv('02', cleanAccount);

  const isDynamic = params.amountMinorLak > 0;
  let raw =
    tlv('00', '01') +
    tlv('01', isDynamic ? '12' : '11') +
    tlv('38', tag38Val) +
    tlv('52', '5999') +
    tlv('53', '418');
  if (isDynamic) {
    raw += tlv('54', formatAmount(params.amountMinorLak, 0));
  }
  raw +=
    tlv('58', 'LA') +
    tlv('59', sanitizeAscii(params.merchantName, 25, 'LAO MERCHANT')) +
    tlv('60', sanitizeAscii(params.city, 15, 'Vientiane'));
  const cleanMemo = sanitizeAscii(params.memo, 25);
  if (cleanMemo) {
    raw += tlv('62', tlv('01', cleanMemo));
  }
  return appendEmvcoCrc(raw);
}

export function buildLocalQrByStandard(params: {
  standard: LocalQrStandard;
  publicAccount: Record<string, any>;
  currency: string;
  amountMinor: number;
  memo: string;
  matchMode?: string;
}): string {
  const acc = params.publicAccount || {};
  switch (params.standard) {
    case 'LOCAL_VIETQR':
      return buildVietQrLocal({
        bankName: String(acc.bank_name || acc.bankName || ''),
        accountNumber: String(acc.account_number || acc.accountNumber || ''),
        amountVnd: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_PROMPTPAY':
      return buildPromptPayQr({
        proxyType: acc.proxy_type || acc.proxyType,
        proxyValue: String(acc.proxy_value || acc.proxyValue || acc.account_number || ''),
        amountMinorThb: params.amountMinor,
        matchMode: params.matchMode,
      });
    case 'LOCAL_SGQR':
      return buildSgQrPayNow({
        proxyType: acc.proxy_type || acc.proxyType,
        proxyValue: String(acc.proxy_value || acc.proxyValue || acc.account_number || ''),
        merchantName: String(acc.account_name || acc.merchant_name || 'STORE'),
        amountMinorSgd: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_KHQR':
      return buildKhQr({
        bakongAccountId: String(acc.bakong_account_id || acc.account_number || ''),
        merchantId: acc.merchant_id,
        acquiringBank: acc.acquiring_bank || acc.bank_name,
        accountType: acc.account_type,
        merchantName: String(acc.account_name || acc.merchant_name || 'KH STORE'),
        city: acc.city,
        currency: String(params.currency || 'KHR').toUpperCase() === 'USD' ? 'USD' : 'KHR',
        amountMinor: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_PIX':
      return buildPixBrCode({
        pixKey: String(acc.pix_key || acc.account_number || ''),
        merchantName: String(acc.account_name || acc.merchant_name || 'STORE'),
        city: acc.city,
        amountMinorBrl: params.amountMinor,
        txId: params.memo,
        description: acc.description,
      });
    case 'LOCAL_UPI':
      return buildUpiUri({
        vpa: String(acc.upi_vpa || acc.vpa || acc.account_number || ''),
        payeeName: String(acc.account_name || acc.merchant_name || 'Store'),
        amountMinorInr: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_SEPA':
      return buildSepaEpcQr({
        iban: String(acc.iban || acc.account_number || ''),
        bic: acc.bic,
        beneficiaryName: String(acc.account_name || acc.beneficiary_name || 'Beneficiary'),
        amountMinorEur: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_SWISSQR':
      return buildSwissQrBill({
        iban: String(acc.iban || acc.account_number || ''),
        creditorName: String(acc.account_name || acc.creditor_name || 'Creditor'),
        street: acc.street,
        buildingNo: acc.building_no,
        postalCode: acc.postal_code,
        city: acc.city,
        country: acc.country || 'CH',
        currency: String(params.currency || 'CHF').toUpperCase() === 'EUR' ? 'EUR' : 'CHF',
        amountMinor: params.amountMinor,
        memo: params.memo,
      });
    case 'LOCAL_LAOQR':
      return buildLaoQrLocal({
        bankCode: String(acc.receiving_bank_code || acc.bank_code || acc.bank_name || 'BCEL'),
        accountNumber: String(acc.account_number || acc.accountNumber || ''),
        merchantName: String(acc.account_name || acc.merchant_name || 'LAO STORE'),
        city: acc.city,
        amountMinorLak: params.amountMinor,
        memo: params.memo,
      });
    default:
      throw new SellerGatewayConfigError('UNSUPPORTED_QR_STANDARD', `QR standard "${String(params.standard)}" is not supported.`, 400);
  }
}
