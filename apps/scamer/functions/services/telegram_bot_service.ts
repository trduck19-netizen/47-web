/**
 * Scamer Telegram Bot Check Service
 * - Commands: /start, /help, /check <BankAcct/Phone/Link/Username>, /gdv <BankAcct/Phone/Link>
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
    return `[${siteName}] Could not detect a valid identifier. Please enter a bank account, phone number, website/Facebook/Telegram link, or Crypto wallet.\nExample: /check 0912345678 or /check MB 190312345678`;
  }

  const qVal = res.query?.matched_value || '';
  const qType = res.query?.detected_type || '';

  if (res.verdict === 'TRUSTED_GDV' && res.trusted_gdv) {
    const g = res.trusted_gdv;
    const fundFmt = Number(g.insurance_fund_vnd || 0).toLocaleString('vi-VN');
    return [
      `✅ [${siteName}] VERIFIED ESCROW ADMIN WITH INSURANCE FUND (REAL)`,
      `• GDV: ${g.display_name} (${g.gdv_code})`,
      `• Tier: ${g.tier} | Insurance Fund: ${fundFmt} VND`,
      `• Official Match: ${qVal} (${qType})`,
      `⚠️ Anti-Fake Admin Notice: Only transact with the exact 100% bank account/phone/link listed on the official insurance profile.`,
    ].join('\n');
  }

  if (res.verdict === 'CONFIRMED_SCAM' || res.verdict === 'HIGH_RISK' || res.verdict === 'CAUTION') {
    const badge =
      res.verdict === 'CONFIRMED_SCAM'
        ? '🚨 CONFIRMED SCAM'
        : res.verdict === 'HIGH_RISK'
          ? '⚠️ HIGH RISK ALERT'
          : '⚠️ REPORTED CAUTION';
    const sourcesStr = (res.summary?.sources || []).join(', ') || 'Community';
    const lossFmt = Number(res.summary?.total_loss_vnd || 0).toLocaleString('vi-VN');
    return [
      `${badge} — [${siteName}]`,
      `• Identifier: ${qVal} (${qType})`,
      `• Risk Score: ${res.risk_score}/100`,
      `• Scam Reports: ${res.summary?.total_reports || 0} (across ${res.summary?.source_count || 0} sources: ${sourcesStr})`,
      `• Recorded Loss: ${lossFmt} VND`,
      `🛑 ADVISORY: Do NOT transfer money to this party!`,
    ].join('\n');
  }

  return [
    `ℹ️ [${siteName}] NO SCAM REPORTS RECORDED`,
    `• Query: ${qVal} (${qType})`,
    `• No scam reports found across the 4 aggregated sources. However, this is NOT a guarantee of safety — use a Verified Escrow Insurance Fund (GDV) for large transactions.`,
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
      `🛡️ Welcome to ${brand.siteName} Check Bot!`,
      `Use /check <BankAcct / Phone / Website / FB / @Telegram / Crypto Wallet> to query aggregated data from admin.vn, adminvietnam.vn, checkscam.com.vn, checkscam.vn & community reports.`,
      `Example: /check 0912345678`,
      `Example: /check VCB 0123456789`,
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
