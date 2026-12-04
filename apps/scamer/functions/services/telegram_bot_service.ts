/**
 * Scamer Telegram Bot Check Service
 * - Commands: /start, /help, /check <STK/SĐT/Link/Username>, /gdv <STK/SĐT/Link>
 * - Strict webhook secret verification (`X-Telegram-Bot-Api-Secret-Token`)
 * - Never exposes TELEGRAM_BOT_TOKEN in logs or responses (Rule 10)
 */

import type { ScamerEnv } from '../env';
import { lookupIdentifier } from './lookup_service';
import { getBrandConfig } from './settings_service';

export function isTelegramConfigured(env: Partial<ScamerEnv>): boolean {
  return String(env.TELEGRAM_BOT_TOKEN || '').trim().length >= 20;
}

export function verifyTelegramWebhookSecret(request: Request, env: Partial<ScamerEnv>): boolean {
  const expected = String(env.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (expected.length < 16) return false;
  const provided = String(request.headers.get('x-telegram-bot-api-secret-token') || '').trim();
  if (!provided || provided.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

export function formatTelegramLookupReply(siteName: string, res: Awaited<ReturnType<typeof lookupIdentifier>>): string {
  if (!res.ok) {
    return `[${siteName}] Không nhận diện được định danh hợp lệ. Vui lòng nhập STK, SĐT, link website/Facebook/Telegram hoặc mã ví Crypto.\nVD: /check 0912345678 hoặc /check MB 190312345678`;
  }

  const qVal = res.query?.matched_value || '';
  const qType = res.query?.detected_type || '';

  if (res.verdict === 'TRUSTED_GDV' && res.trusted_gdv) {
    const g = res.trusted_gdv;
    const fundFmt = Number(g.insurance_fund_vnd || 0).toLocaleString('vi-VN');
    return [
      `✅ [${siteName}] XÁC THỰC GDV CÓ QUỸ BẢO HIỂM (REAL)`,
      `• GDV: ${g.display_name} (${g.gdv_code})`,
      `• Hạng: ${g.tier} | Quỹ bảo hiểm: ${fundFmt} VNĐ`,
      `• Khớp chính chủ: ${qVal} (${qType})`,
      `⚠️ Lưu ý chống Fake Admin: Chỉ giao dịch đúng 100% STK/SĐT/Link có trong hồ sơ bảo hiểm trên web chính thức.`,
    ].join('\n');
  }

  if (res.verdict === 'CONFIRMED_SCAM' || res.verdict === 'HIGH_RISK' || res.verdict === 'CAUTION') {
    const badge =
      res.verdict === 'CONFIRMED_SCAM'
        ? '🚨 ĐÃ XÁC THỰC LỪA ĐẢO'
        : res.verdict === 'HIGH_RISK'
          ? '⚠️ CẢNH BÁO RỦI RO CAO'
          : '⚠️ CÓ TỐ CÁO CẢNH BÁO';
    const sourcesStr = (res.summary?.sources || []).join(', ') || 'Cộng đồng';
    const lossFmt = Number(res.summary?.total_loss_vnd || 0).toLocaleString('vi-VN');
    return [
      `${badge} — [${siteName}]`,
      `• Định danh: ${qVal} (${qType})`,
      `• Điểm rủi ro: ${res.risk_score}/100`,
      `• Số hồ sơ tố cáo: ${res.summary?.total_reports || 0} (từ ${res.summary?.source_count || 0} nguồn: ${sourcesStr})`,
      `• Thiệt hại ghi nhận: ${lossFmt} VNĐ`,
      `🛑 KHUYẾN CÁO: Tuyệt đối KHÔNG chuyển tiền cho đối tượng này!`,
    ].join('\n');
  }

  return [
    `ℹ️ [${siteName}] CHƯA GHI NHẬN TỐ CÁO`,
    `• Tra cứu: ${qVal} (${qType})`,
    `• Chưa có dữ liệu tố cáo trên 4 nguồn tổng hợp. Tuy nhiên đây KHÔNG phải cam kết an toàn tuyệt đối — hãy giao dịch qua Quỹ Bảo Hiểm GDV nếu số tiền lớn.`,
  ].join('\n');
}

export async function handleTelegramWebhookUpdate(
  env: ScamerEnv,
  update: any,
  opts: { sendReply?: boolean; fetchImpl?: typeof fetch } = { sendReply: true }
): Promise<{ handled: boolean; replyText?: string; chatId?: number | string }> {
  const msg = update?.message || update?.edited_message;
  const text = String(msg?.text || '').trim();
  const chatId = msg?.chat?.id;
  if (!text || chatId === undefined || chatId === null) {
    return { handled: false };
  }

  const brand = await getBrandConfig(env.DB);
  let replyText = '';

  if (/^\/(start|help)(@\w+)?$/i.test(text)) {
    replyText = [
      `🛡️ Chào mừng tới Bot Check ${brand.siteName}!`,
      `Dùng lệnh /check <STK / SĐT / Website / FB / @Telegram / Ví Crypto> để tra cứu tổng hợp từ admin.vn, adminvietnam.vn, checkscam.com.vn, checkscam.vn & cộng đồng.`,
      `VD: /check 0912345678`,
      `VD: /check VCB 0123456789`,
    ].join('\n');
  } else {
    const cmdMatch = text.match(/^\/(check|gdv|scam)(?:@\w+)?\s+(.+)$/i);
    if (!cmdMatch) {
      return { handled: false };
    }
    const query = cmdMatch[2].trim();
    const res = await lookupIdentifier(env, query, { isBotCheck: true });
    replyText = formatTelegramLookupReply(brand.siteName, res);
  }

  if (opts.sendReply !== false && isTelegramConfigured(env)) {
    const fetchFn = opts.fetchImpl || fetch;
    await fetchFn(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: chatId,
        text: replyText,
        disable_web_page_preview: true,
      }),
      signal: AbortSignal.timeout(8000),
    }).catch(() => {});
  }

  return { handled: true, replyText, chatId };
}
