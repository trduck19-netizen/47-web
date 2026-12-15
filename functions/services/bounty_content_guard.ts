/**
 * Buyer Bounty Board Content Guard (Đợt 7.3 — Mẫu 10B)
 * Independent anti-contact-leak scanner for bounty requests & seller proposals.
 * Rejects phones (spaced/dotted), bank accounts, crypto wallets, emails, URLs/domains,
 * and off-platform contact lures with 422 CONTACT_LEAK_PROHIBITED.
 */

export interface ContentGuardViolation {
  field: string;
  reason: string;
  code: 'CONTACT_LEAK_PROHIBITED';
}

export interface ContentGuardResult {
  ok: boolean;
  violation?: ContentGuardViolation;
}

const PHONE_REGEX =
  /(?:\+?\d[\d\s.\-()]{7,18}\d)|(?:0[35789](?:[\s.\-]*\d){8})/i;

const VIET_BANK_CONTEXT_REGEX =
  /(?<![a-zA-ZÀ-ỹ0-9])(stk|so tai khoan|số tài khoản|tai khoan|tài khoản|vietqr|momo|zalopay|vcb|vietcombank|vietinbank|bidv|agribank|techcombank|tcb|mb\s*bank|mbbank|acb|vpbank|tpbank|sacombank|shb|hdbank|vib|ocb|msb|seabank|eximbank|bank)(?![a-zA-ZÀ-ỹ0-9])/i;

const BANK_DIGITS_REGEX = /(?<!\d)\d(?:[\s.\-]*\d){7,18}(?!\d)/;

const EVM_WALLET_REGEX = /0x[a-fA-F0-9]{40}(?![a-fA-F0-9])/;
const TRON_WALLET_REGEX = /(?<![a-zA-Z0-9])T[1-9A-HJ-NP-Za-km-z]{33}(?![a-zA-Z0-9])/;
const BTC_BECH32_REGEX = /(?<![a-zA-Z0-9])bc1[ac-hj-np-z02-9]{25,62}(?![a-zA-Z0-9])/i;

const EMAIL_REGEX = /[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/i;

const URL_SCHEME_OR_SHORT_REGEX =
  /(?:https?:\/\/|www\.|t\.me\/|zalo\.me\/|fb\.com\/|fb\.me\/|discord\.gg\/|discord\.com\/invite|wa\.me\/|bit\.ly\/|tinyurl\.com\/)/i;

const BARE_DOMAIN_REGEX =
  /(?<![a-zA-Z0-9.@])(?:[a-zA-Z0-9\-]{2,}\.)+(?:com|net|org|vn|io|me|dev|xyz|info|biz|co|cc|tv|gg|app|shop|store|online|club|site|top|pro|tech|ai|edu|gov)(?![a-zA-Z0-9])/i;

const OFF_PLATFORM_LURE_REGEX =
  /(?<![a-zA-ZÀ-ỹ0-9])(zalo|zl|telegram|tele|discord|facebook|fb|messenger|whatsapp|viber|wechat|skype|inbox\s*riêng|ib\s*riêng|nhắn\s*riêng|liên\s*hệ\s*ngoài|giao\s*dịch\s*ngoài|chuyển\s*khoản\s*ngoài|mua\s*ngoài|kết\s*bạn|dm\s*me|pm\s*me|add\s*friend|contact\s*outside)(?![a-zA-ZÀ-ỹ0-9])/i;

function normalizeObfuscatedSpacing(raw: string): string {
  return raw
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function scanBountyTextForContactLeak(field: string, rawText: unknown): ContentGuardViolation | null {
  const text = normalizeObfuscatedSpacing(String(rawText ?? ''));
  if (!text) return null;

  if (EMAIL_REGEX.test(text)) {
    return {
      field,
      code: 'CONTACT_LEAK_PROHIBITED',
      reason: 'Không được chứa địa chỉ email trong nội dung yêu cầu hoặc chào hàng.',
    };
  }

  if (EVM_WALLET_REGEX.test(text) || TRON_WALLET_REGEX.test(text) || BTC_BECH32_REGEX.test(text)) {
    return {
      field,
      code: 'CONTACT_LEAK_PROHIBITED',
      reason: 'Không được chứa địa chỉ ví tiền mã hóa trong nội dung.',
    };
  }

  if (URL_SCHEME_OR_SHORT_REGEX.test(text) || BARE_DOMAIN_REGEX.test(text)) {
    return {
      field,
      code: 'CONTACT_LEAK_PROHIBITED',
      reason: 'Không được chứa liên kết (URL) hoặc tên miền bên ngoài.',
    };
  }

  if (OFF_PLATFORM_LURE_REGEX.test(text)) {
    return {
      field,
      code: 'CONTACT_LEAK_PROHIBITED',
      reason: 'Không được chứa từ khóa lôi kéo giao dịch ngoài sàn (Zalo, Telegram, Discord, Facebook, inbox riêng...).',
    };
  }

  // Check phone numbers (including spaced/dotted/dashed digits >= 9 digits)
  const digitRuns = text.match(/(?:\+?\d[\d\s.\-()]{6,20}\d)/g) || [];
  for (const candidate of digitRuns) {
    const digitsOnly = candidate.replace(/\D+/g, '');
    if (digitsOnly.length >= 9 && digitsOnly.length <= 19) {
      // Allow clean round prices like 100000000 only if it's purely digits? No, prices go in budget_max_core/offered_price_core numeric fields, not text, OR allow "100.000" (6 digits).
      // >= 9 digits in text with separators or starting with 0/+84/84 is phone/bank account!
      if (PHONE_REGEX.test(candidate) || digitsOnly.startsWith('0') || digitsOnly.startsWith('84') || digitsOnly.length >= 9) {
        return {
          field,
          code: 'CONTACT_LEAK_PROHIBITED',
          reason: 'Không được chứa số điện thoại hoặc chuỗi số tài khoản ngân hàng (kể cả viết cách/dấu chấm).',
        };
      }
    }
  }

  if (VIET_BANK_CONTEXT_REGEX.test(text) && BANK_DIGITS_REGEX.test(text)) {
    return {
      field,
      code: 'CONTACT_LEAK_PROHIBITED',
      reason: 'Không được chứa số tài khoản ngân hàng trong nội dung.',
    };
  }

  return null;
}

export function assertNoBountyContactLeak(fields: Record<string, unknown>): ContentGuardResult {
  for (const [field, value] of Object.entries(fields)) {
    const violation = scanBountyTextForContactLeak(field, value);
    if (violation) {
      return { ok: false, violation };
    }
  }
  return { ok: true };
}
