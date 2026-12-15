import { isSafeExternalUrl, parseIpv4ToNumber, resolveAndValidateHostDns } from './ssrf_service';
import { isPepperSaltConfigured, lookupIdentifierRisk, type ScamRiskEnv } from './scam_risk_service';
import {
  classifyExternalHost,
  isBlindShortenerHost,
  isOwnPlatformHost,
  type ExternalPlatformCode,
} from '../../src/utils/externalLinkClassifier';

export type DnsValidatorFn = (hostname: string) => Promise<{ ok: boolean; error?: string }>;

export interface ValidateExternalLinkParams {
  rawUrl: string;
  db: D1Database;
  env: Partial<ScamRiskEnv> & { DB?: D1Database };
  sellerId?: string | null;
  actorName?: string | null;
  actorEmail?: string | null;
  fetchImpl?: typeof fetch;
  dnsResolver?: DnsValidatorFn;
}

export type ValidateExternalLinkResult =
  | { ok: true; externalUrl: string; externalPlatform: ExternalPlatformCode; externalDomain: string }
  | { ok: false; status: number; code: string; error: string };

const fail = (code: string, error: string, status = 400): ValidateExternalLinkResult => ({
  ok: false,
  status,
  code,
  error,
});

function parseBasicUrl(raw: string): { ok: true; url: URL; host: string } | { ok: false; res: ValidateExternalLinkResult } {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed.length > 2048) {
    return { ok: false, res: fail('INVALID_EXTERNAL_URL', 'Liên kết ngoài không hợp lệ hoặc quá dài.') };
  }
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, res: fail('INVALID_EXTERNAL_URL', 'Định dạng URL không hợp lệ.') };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, res: fail('EXTERNAL_URL_HTTPS_REQUIRED', 'Chỉ chấp nhận liên kết HTTPS.') };
  }
  if (parsed.port !== '' && parsed.port !== '443') {
    return { ok: false, res: fail('EXTERNAL_URL_INVALID_PORT', 'Chỉ chấp nhận cổng mặc định HTTPS (443).') };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, res: fail('EXTERNAL_URL_USERINFO_FORBIDDEN', 'URL không được chứa thông tin đăng nhập.') };
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '');
  if (!host || !host.includes('.') || host.length < 4 || parseIpv4ToNumber(host) !== null || host.includes(':')) {
    return { ok: false, res: fail('EXTERNAL_URL_RAW_IP_FORBIDDEN', 'Không chấp nhận IP trần hoặc tên miền nội bộ.') };
  }
  if (!isSafeExternalUrl(parsed.toString())) {
    return { ok: false, res: fail('EXTERNAL_URL_SSRF_BLOCKED', 'URL không vượt qua kiểm tra an toàn SSRF.') };
  }
  if (isOwnPlatformHost(host)) {
    return { ok: false, res: fail('SELF_PLATFORM_URL_NOT_ALLOWED', 'Không thể gắn liên kết nội bộ của chính sàn.') };
  }
  if (isBlindShortenerHost(host)) {
    return { ok: false, res: fail('BLIND_SHORTENER_NOT_ALLOWED', 'Không chấp nhận dịch vụ rút gọn link mù bên thứ 3.') };
  }
  return { ok: true, url: parsed, host };
}

async function checkScamDomain(params: ValidateExternalLinkParams, host: string): Promise<boolean> {
  if (!isPepperSaltConfigured(params.env)) return false;
  const risk = await lookupIdentifierRisk({ db: params.db, env: params.env, idType: 'DOMAIN', rawValue: host });
  const clearedMax = (Array.isArray(risk?.overrides) ? risk.overrides : [])
    .filter((o: any) => String(o?.action || '').toUpperCase() === 'CLEARED' && String(o?.source || '*') === '*')
    .reduce((m: number, o: any) => Math.max(m, Number(o?.cleared_report_count || 0)), 0);
  const active = (Array.isArray(risk?.reports) ? risk.reports : []).filter((r: any) => {
    const st = String(r?.status || 'REPORTED').toUpperCase();
    return st !== 'EXPIRED' && st !== 'DISMISSED';
  });
  const totalCount = active.reduce((s: number, r: any) => s + Math.max(1, Number(r?.report_count || 1)), 0);
  const linkedBlocked = (Array.isArray(risk?.linked_shops) ? risk.linked_shops : []).some(
    (ls: any) => Number(ls?.fraud_banned || 0) === 1 || String(ls?.risk_tier || '').toUpperCase() === 'BLOCKED'
  );
  if (!linkedBlocked && (active.length === 0 || totalCount <= clearedMax)) return false;

  await params.db
    .prepare(
      `INSERT INTO security_logs (id, actor_name, actor_email, action, target_id, severity, details, created_at)
       VALUES (?, ?, ?, 'EXTERNAL_LINK_SCAM_DOMAIN_BLOCKED', ?, 'WARN', ?, datetime('now'))`
    )
    .bind(
      `sec_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
      params.actorName || 'Seller',
      params.actorEmail || null,
      params.sellerId || null,
      JSON.stringify({ domain: host, report_count: totalCount, linked_blocked: linkedBlocked })
    )
    .run()
    .catch(() => {});
  return true;
}

export async function validateAndClassifyExternalUrl(
  params: ValidateExternalLinkParams
): Promise<ValidateExternalLinkResult> {
  const initial = parseBasicUrl(params.rawUrl);
  if (!initial.ok) return initial.res;

  const dnsResolver: DnsValidatorFn = params.dnsResolver || ((h) => resolveAndValidateHostDns(h));
  const fetchImpl: typeof fetch = params.fetchImpl || fetch;

  const dns0 = await dnsResolver(initial.host);
  if (!dns0.ok) return fail('EXTERNAL_URL_DNS_FAILED', dns0.error || 'Không thể xác minh DNS an toàn.');
  if (await checkScamDomain(params, initial.host)) {
    return fail('SCAM_DOMAIN_BLOCKED', 'Tên miền này nằm trong danh sách cảnh báo lừa đảo/rủi ro cao.');
  }

  const initialClass = classifyExternalHost(initial.host);
  if (!initialClass.isOfficialShortener) {
    return {
      ok: true,
      externalUrl: initial.url.toString(),
      externalPlatform: initialClass.platform,
      externalDomain: initial.host,
    };
  }

  let currentUrl = initial.url.toString();
  let resolvedDomain = initial.host;
  for (let hop = 0; hop < 3; hop++) {
    let res: Response;
    try {
      res = await fetchImpl(currentUrl, {
        method: 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(2500),
        headers: { 'User-Agent': 'Mozilla/5.0 (compatible; UniversalMallLinkChecker/1.0)' },
      });
    } catch {
      break;
    }

    const loc = res.headers.get('location');
    await res.body?.cancel().catch(() => {});

    if (loc && res.status >= 300 && res.status < 400) {
      let nextUrlStr: string;
      try {
        nextUrlStr = new URL(loc, currentUrl).toString();
      } catch {
        return fail('SHORTLINK_DESTINATION_MISMATCH', 'Đích chuyển hướng của shortlink không hợp lệ.');
      }
      const nextParsed = parseBasicUrl(nextUrlStr);
      if (!nextParsed.ok) return fail('SHORTLINK_DESTINATION_MISMATCH', 'Đích chuyển hướng vi phạm an toàn.');
      const nextDns = await dnsResolver(nextParsed.host);
      if (!nextDns.ok) return fail('SHORTLINK_DESTINATION_MISMATCH', 'Đích chuyển hướng không qua kiểm tra DNS.');
      if (await checkScamDomain(params, nextParsed.host)) {
        return fail('SCAM_DOMAIN_BLOCKED', 'Đích chuyển hướng thuộc tên miền cảnh báo lừa đảo.');
      }
      const destClass = classifyExternalHost(nextParsed.host);
      if (destClass.platform !== initialClass.platform) {
        return fail('SHORTLINK_DESTINATION_MISMATCH', `Shortlink ${initialClass.platform} chuyển hướng lệch hệ sinh thái (${destClass.platform}).`);
      }
      resolvedDomain = nextParsed.host;
      if (!destClass.isOfficialShortener) break;
      currentUrl = nextParsed.url.toString();
      continue;
    }

    if (loc) {
      try {
        const foreignHost = new URL(loc, currentUrl).hostname.toLowerCase().replace(/\.+$/, '');
        if (classifyExternalHost(foreignHost).platform !== initialClass.platform) {
          return fail('SHORTLINK_DESTINATION_MISMATCH', 'Shortlink trả về chuyển hướng lệch hệ sinh thái.');
        }
      } catch {}
    }
    break;
  }

  return {
    ok: true,
    externalUrl: initial.url.toString(),
    externalPlatform: initialClass.platform,
    externalDomain: resolvedDomain,
  };
}
