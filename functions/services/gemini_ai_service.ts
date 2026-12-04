/**
 * Gemini AI Automation Service (Đợt 2)
 * - AI CSKH 24/7 trên kênh BUYER_ADMIN & SELLER_ADMIN + Copilot gợi ý trả lời Admin
 * - AI Tự Duyệt Sản Phẩm Gian Hàng (2 tầng: Rule Engine + Gemini JSON Risk Scoring)
 * - Bảo mật Rule 10: Chỉ đọc GEMINI_API_KEY / AI_API_KEY từ Cloudflare Environment Secrets
 */

import { ensureMarketplaceSchema, getSettingD1, logAdminAudit, setSettingD1 } from './d1_service';
import { bumpCatalogEpoch } from './cache_service';
import { getConversationWithParties, sendChatMessage } from './messaging_service';
import { sendTelegramMessageDetailed } from './telegram_service';
import {
  hashNormalizedIdentifier,
  isPepperSaltConfigured,
  normalizeScamIdentifier,
  requirePepperSalt,
} from './scam_risk_service';

export const AI_AUTOMATION_CONFIG_KEY = 'wcg_ai_automation_config_v1';
export const AI_CSKH_ACTOR_ID = 'ai_cskh_bot';
export const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash';
export const FALLBACK_GEMINI_MODEL = 'gemini-2.0-flash';

export interface AiAutomationConfig {
  ai_cskh_enabled: boolean;
  cskh_auto_reply_buyer: boolean;
  cskh_auto_reply_seller: boolean;
  cskh_min_confidence: number;
  ai_product_mod_enabled: boolean;
  product_auto_approve_score: number;
  product_auto_reject_score: number;
  telegram_escalate_enabled: boolean;
  updated_at: string | null;
  updated_by: string | null;
}

export const DEFAULT_AI_AUTOMATION_CONFIG: AiAutomationConfig = {
  ai_cskh_enabled: true,
  cskh_auto_reply_buyer: true,
  cskh_auto_reply_seller: true,
  cskh_min_confidence: 75,
  ai_product_mod_enabled: true,
  product_auto_approve_score: 88,
  product_auto_reject_score: 25,
  telegram_escalate_enabled: true,
  updated_at: null,
  updated_by: null,
};

export interface AiAutomationEnv {
  DB: D1Database;
  GEMINI_API_KEY?: string;
  AI_API_KEY?: string;
  GEMINI_MODEL?: string;
  TELEGRAM_BOT_TOKEN?: string;
  TELEGRAM_CHAT_ID?: string;
}

export interface AiLogEntry {
  module: 'CSKH' | 'PRODUCT_MOD';
  targetId: string;
  actorId?: string | null;
  model: string;
  score: number;
  decision: string;
  escalated?: boolean;
  summaryVi?: string | null;
  summaryEn?: string | null;
  policyFlags?: string[];
  latencyMs?: number;
}

function clampScore(value: unknown, fallback: number, min = 0, max = 100): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

export function resolveGeminiApiKey(env: Partial<AiAutomationEnv> | undefined): string {
  return String(env?.GEMINI_API_KEY || env?.AI_API_KEY || '').trim();
}

export function hasGeminiKeyConfigured(env: Partial<AiAutomationEnv> | undefined): boolean {
  return resolveGeminiApiKey(env).length > 0;
}

export async function ensureAiLogsTable(db: D1Database): Promise<void> {
  await db
    .prepare(`
      CREATE TABLE IF NOT EXISTS ai_automation_logs (
        id TEXT PRIMARY KEY,
        module TEXT NOT NULL,
        target_id TEXT NOT NULL,
        actor_id TEXT DEFAULT NULL,
        model TEXT NOT NULL DEFAULT 'rule_engine',
        score INTEGER NOT NULL DEFAULT 0,
        decision TEXT NOT NULL,
        escalated INTEGER NOT NULL DEFAULT 0,
        summary_vi TEXT DEFAULT NULL,
        summary_en TEXT DEFAULT NULL,
        policy_flags TEXT DEFAULT NULL,
        latency_ms INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (datetime('now'))
      )
    `)
    .run()
    .catch(() => {});
}

export async function getAiAutomationConfig(db: D1Database): Promise<AiAutomationConfig> {
  const saved = await getSettingD1(db, AI_AUTOMATION_CONFIG_KEY).catch(() => null);
  if (!saved || typeof saved !== 'object') {
    return { ...DEFAULT_AI_AUTOMATION_CONFIG };
  }
  const s = saved as Record<string, any>;
  return {
    ai_cskh_enabled: s.ai_cskh_enabled !== undefined ? Boolean(s.ai_cskh_enabled) : DEFAULT_AI_AUTOMATION_CONFIG.ai_cskh_enabled,
    cskh_auto_reply_buyer: s.cskh_auto_reply_buyer !== undefined ? Boolean(s.cskh_auto_reply_buyer) : DEFAULT_AI_AUTOMATION_CONFIG.cskh_auto_reply_buyer,
    cskh_auto_reply_seller: s.cskh_auto_reply_seller !== undefined ? Boolean(s.cskh_auto_reply_seller) : DEFAULT_AI_AUTOMATION_CONFIG.cskh_auto_reply_seller,
    cskh_min_confidence: clampScore(s.cskh_min_confidence, DEFAULT_AI_AUTOMATION_CONFIG.cskh_min_confidence, 40, 99),
    ai_product_mod_enabled: s.ai_product_mod_enabled !== undefined ? Boolean(s.ai_product_mod_enabled) : DEFAULT_AI_AUTOMATION_CONFIG.ai_product_mod_enabled,
    product_auto_approve_score: clampScore(s.product_auto_approve_score, DEFAULT_AI_AUTOMATION_CONFIG.product_auto_approve_score, 50, 99),
    product_auto_reject_score: clampScore(s.product_auto_reject_score, DEFAULT_AI_AUTOMATION_CONFIG.product_auto_reject_score, 0, 49),
    telegram_escalate_enabled: s.telegram_escalate_enabled !== undefined ? Boolean(s.telegram_escalate_enabled) : DEFAULT_AI_AUTOMATION_CONFIG.telegram_escalate_enabled,
    updated_at: typeof s.updated_at === 'string' ? s.updated_at : null,
    updated_by: typeof s.updated_by === 'string' ? s.updated_by : null,
  };
}

export async function saveAiAutomationConfig(
  db: D1Database,
  patch: Partial<AiAutomationConfig>,
  actorName: string
): Promise<AiAutomationConfig> {
  const current = await getAiAutomationConfig(db);
  const approveScore = clampScore(patch.product_auto_approve_score, current.product_auto_approve_score, 50, 99);
  const rejectScore = Math.min(
    approveScore - 10,
    clampScore(patch.product_auto_reject_score, current.product_auto_reject_score, 0, 49)
  );
  const next: AiAutomationConfig = {
    ai_cskh_enabled: patch.ai_cskh_enabled !== undefined ? Boolean(patch.ai_cskh_enabled) : current.ai_cskh_enabled,
    cskh_auto_reply_buyer: patch.cskh_auto_reply_buyer !== undefined ? Boolean(patch.cskh_auto_reply_buyer) : current.cskh_auto_reply_buyer,
    cskh_auto_reply_seller: patch.cskh_auto_reply_seller !== undefined ? Boolean(patch.cskh_auto_reply_seller) : current.cskh_auto_reply_seller,
    cskh_min_confidence: clampScore(patch.cskh_min_confidence, current.cskh_min_confidence, 40, 99),
    ai_product_mod_enabled: patch.ai_product_mod_enabled !== undefined ? Boolean(patch.ai_product_mod_enabled) : current.ai_product_mod_enabled,
    product_auto_approve_score: approveScore,
    product_auto_reject_score: Math.max(0, rejectScore),
    telegram_escalate_enabled: patch.telegram_escalate_enabled !== undefined ? Boolean(patch.telegram_escalate_enabled) : current.telegram_escalate_enabled,
    updated_at: new Date().toISOString(),
    updated_by: actorName || 'Admin',
  };
  await setSettingD1(db, AI_AUTOMATION_CONFIG_KEY, next);
  return next;
}

export async function logAiAutomationDecision(db: D1Database, entry: AiLogEntry): Promise<string> {
  await ensureAiLogsTable(db);
  const id = `ailog_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const flagsJson = Array.isArray(entry.policyFlags) && entry.policyFlags.length > 0 ? JSON.stringify(entry.policyFlags) : null;
  await db
    .prepare(`
      INSERT INTO ai_automation_logs (
        id, module, target_id, actor_id, model, score, decision, escalated, summary_vi, summary_en, policy_flags, latency_ms, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .bind(
      id,
      entry.module,
      entry.targetId,
      entry.actorId || null,
      entry.model || 'rule_engine',
      clampScore(entry.score, 0),
      entry.decision,
      entry.escalated ? 1 : 0,
      entry.summaryVi ? String(entry.summaryVi).slice(0, 400) : null,
      entry.summaryEn ? String(entry.summaryEn).slice(0, 400) : null,
      flagsJson,
      Math.max(0, Math.round(Number(entry.latencyMs) || 0)),
      new Date().toISOString()
    )
    .run()
    .catch((e: any) => console.warn('[AI log write warning]', e?.message));
  return id;
}

export async function listAiAutomationLogs(
  db: D1Database,
  opts?: { module?: string; limit?: number }
): Promise<{ logs: any[]; summary: { total: number; cskhAutoReplied: number; cskhEscalated: number; prodApproved: number; prodRejected: number; prodManual: number } }> {
  await ensureAiLogsTable(db);
  const limit = Math.max(1, Math.min(100, Number(opts?.limit) || 40));
  const mod = String(opts?.module || '').toUpperCase().trim();
  const hasFilter = mod === 'CSKH' || mod === 'PRODUCT_MOD';

  const [rowsRes, statsRes] = await Promise.all([
    (hasFilter
      ? db.prepare('SELECT * FROM ai_automation_logs WHERE module = ? ORDER BY created_at DESC LIMIT ?').bind(mod, limit)
      : db.prepare('SELECT * FROM ai_automation_logs ORDER BY created_at DESC LIMIT ?').bind(limit)
    )
      .all<any>()
      .catch(() => ({ results: [] as any[] })),
    db
      .prepare(`
        SELECT
          COUNT(*) as total,
          SUM(CASE WHEN module = 'CSKH' AND decision = 'AUTO_REPLIED' THEN 1 ELSE 0 END) as cskh_auto,
          SUM(CASE WHEN module = 'CSKH' AND escalated = 1 THEN 1 ELSE 0 END) as cskh_esc,
          SUM(CASE WHEN module = 'PRODUCT_MOD' AND decision = 'APPROVED' THEN 1 ELSE 0 END) as prod_app,
          SUM(CASE WHEN module = 'PRODUCT_MOD' AND decision = 'REJECTED' THEN 1 ELSE 0 END) as prod_rej,
          SUM(CASE WHEN module = 'PRODUCT_MOD' AND decision = 'PENDING_REVIEW' THEN 1 ELSE 0 END) as prod_man
        FROM ai_automation_logs
      `)
      .first<any>()
      .catch(() => null),
  ]);

  const logs = (rowsRes?.results || []).map((r: any) => {
    let parsedFlags: string[] = [];
    if (r.policy_flags) {
      try {
        const arr = JSON.parse(r.policy_flags);
        if (Array.isArray(arr)) parsedFlags = arr.map(String);
      } catch {}
    }
    return {
      ...r,
      escalated: Number(r.escalated || 0) === 1,
      policy_flags: parsedFlags,
    };
  });

  return {
    logs,
    summary: {
      total: Number(statsRes?.total || 0),
      cskhAutoReplied: Number(statsRes?.cskh_auto || 0),
      cskhEscalated: Number(statsRes?.cskh_esc || 0),
      prodApproved: Number(statsRes?.prod_app || 0),
      prodRejected: Number(statsRes?.prod_rej || 0),
      prodManual: Number(statsRes?.prod_man || 0),
    },
  };
}

function stripJsonCodeFence(raw: string): string {
  const trimmed = String(raw || '').trim();
  const fenced = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i);
  return fenced ? fenced[1].trim() : trimmed;
}

export async function callGeminiStructuredJson<T = Record<string, any>>(params: {
  env: Partial<AiAutomationEnv>;
  systemPrompt: string;
  userPrompt: string;
  temperature?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ ok: boolean; unconfigured?: boolean; model: string; data?: T; error?: string; latencyMs: number }> {
  const apiKey = resolveGeminiApiKey(params.env);
  const primaryModel = String(params.env?.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
  const startedAt = Date.now();

  if (!apiKey) {
    return {
      ok: false,
      unconfigured: true,
      model: 'unconfigured',
      error: 'GEMINI_API_KEY chưa được cấu hình trong Cloudflare Secrets.',
      latencyMs: 0,
    };
  }

  const fetchImpl = params.fetchImpl || fetch;
  const modelsToTry = primaryModel === FALLBACK_GEMINI_MODEL ? [primaryModel] : [primaryModel, FALLBACK_GEMINI_MODEL];

  let lastError = 'Unknown Gemini error';
  for (const modelName of modelsToTry) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(modelName)}:generateContent?key=${encodeURIComponent(apiKey)}`;
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                { text: params.systemPrompt },
                { text: params.userPrompt },
              ],
            },
          ],
          generationConfig: {
            temperature: params.temperature ?? 0.25,
            responseMimeType: 'application/json',
          },
        }),
        signal: AbortSignal.timeout(10000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        lastError = `HTTP ${res.status}: ${errBody.slice(0, 180)}`;
        if (res.status === 404 && modelName !== modelsToTry[modelsToTry.length - 1]) {
          continue;
        }
        return { ok: false, model: modelName, error: lastError, latencyMs: Date.now() - startedAt };
      }

      const payload: any = await res.json().catch(() => null);
      const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) {
        lastError = 'Gemini không trả nội dung phản hồi.';
        continue;
      }

      const parsed = JSON.parse(stripJsonCodeFence(String(rawText))) as T;
      return {
        ok: true,
        model: modelName,
        data: parsed,
        latencyMs: Date.now() - startedAt,
      };
    } catch (err: any) {
      lastError = err?.message || 'Timeout / Network error calling Gemini';
    }
  }

  return {
    ok: false,
    model: primaryModel,
    error: lastError,
    latencyMs: Date.now() - startedAt,
  };
}

// ==================== MODULE A: AI TỰ DUYỆT SẢN PHẨM (RULE ENGINE + GEMINI) ====================

const PROHIBITED_PRODUCT_PATTERNS: Array<{ flag: string; regex: RegExp; reasonVi: string; reasonEn: string }> = [
  {
    flag: 'OFF_PLATFORM_LURE',
    regex: /(?:t\.me\/|telegram\.me|\btelegram\b|zalo\.me|inbox\s*zalo|\b(?:ib|inbox|li[eê]n\s*h[eệ]|nh[aắ]n|lh|chat)\s*(?:zalo|fb|facebook|messenger|tele|tg)\b|\bzalo\b\s*[:\d@]|facebook\.com\/|fb\.com\/|m\.me\/|\bfacebook\b|\bmessenger\b|chuy[eể]n\s*kho[aả]n\s*ngo[aà]i|kh[oô]ng\s*qua\s*s[aà]n|giao\s*d[iị]ch\s*ri[eê]ng)/i,
    reasonVi: 'Mô tả hoặc tên sản phẩm chứa dấu hiệu lôi kéo giao dịch ngoài sàn (Telegram/Zalo/Facebook/Messenger).',
    reasonEn: 'Listing contains off-platform contact or external payment solicitation (Telegram/Zalo/Facebook/Messenger).',
  },
  {
    flag: 'PHISHING_CREDENTIAL',
    regex: /(?:hack\s*t[aà]i\s*kho[aả]n|ddos|ccv|th[eẻ]\s*t[ií]n\s*d[uụ]ng\s*l[aậ]u|carding|stealer|ransomware|keylogger|b[eẻ]\s*kh[oó]a\s*m[aậ]t\s*kh[aẩ]u)/i,
    reasonVi: 'Sản phẩm chứa từ khóa vi phạm pháp luật hoặc an ninh mạng (hack/carding/malware).',
    reasonEn: 'Product matches prohibited security or illegal goods keywords.',
  },
  {
    flag: 'SCAM_MISLEADING',
    regex: /(?:n[aạ]p\s*l[aậ]u|ho[aà]n\s*ti[eề]n\s*100%\s*ch[oơ]i\s*xong|v[iĩ]nh\s*vi[eễ]n\s*1đ|t[aặ]ng\s*free\s*100%\s*chuy[eể]n\s*ti[eề]n)/i,
    reasonVi: 'Nội dung có dấu hiệu quảng cáo gian lận hoặc gây hiểu nhầm nghiêm trọng.',
    reasonEn: 'Listing contains high-risk misleading or scam patterns.',
  },
];

export interface DeterministicRuleOutcome {
  passed: boolean;
  flags: string[];
  penaltyScore: number;
  hardReject: boolean;
  reasonVi?: string;
  reasonEn?: string;
}

export function runDeterministicProductRules(input: {
  name: string;
  description?: string | null;
  priceCore: number;
  productType?: string | null;
}): DeterministicRuleOutcome {
  const flags: string[] = [];
  let penaltyScore = 0;
  let hardReject = false;
  let reasonVi = '';
  let reasonEn = '';

  const fullText = `${input.name || ''}\n${input.description || ''}`;
  for (const rule of PROHIBITED_PRODUCT_PATTERNS) {
    if (rule.regex.test(fullText)) {
      flags.push(rule.flag);
      penaltyScore += 60;
      hardReject = true;
      reasonVi = rule.reasonVi;
      reasonEn = rule.reasonEn;
      break;
    }
  }

  if (!Number.isFinite(input.priceCore) || input.priceCore <= 0 || input.priceCore > 500_000_000) {
    flags.push('INVALID_PRICE_BOUNDS');
    penaltyScore += 50;
    hardReject = true;
    reasonVi = reasonVi || 'Giá bán sản phẩm nằm ngoài giới hạn hợp lệ của sàn.';
    reasonEn = reasonEn || 'Product price falls outside valid platform boundaries.';
  }

  const descLen = String(input.description || '').trim().length;
  if (descLen > 0 && descLen < 8) {
    flags.push('THIN_DESCRIPTION');
    penaltyScore += 12;
  }

  return {
    passed: !hardReject,
    flags,
    penaltyScore,
    hardReject,
    ...(reasonVi ? { reasonVi, reasonEn } : {}),
  };
}

export async function recordDeterministicRejectIfNeeded(params: {
  db: D1Database;
  productId: string;
  sellerId: string;
  name: string;
  description?: string | null;
  priceCore: number;
  productType?: string | null;
}): Promise<{
  rejected: boolean;
  score: number;
  flags: string[];
  reasonVi?: string;
  reasonEn?: string;
  rejectReasonCombined?: string;
}> {
  const outcome = runDeterministicProductRules({
    name: params.name,
    description: params.description,
    priceCore: params.priceCore,
    productType: params.productType,
  });
  if (!outcome.hardReject) {
    return { rejected: false, score: 100, flags: outcome.flags };
  }
  const score = Math.round(Math.max(0, 20 - outcome.penaltyScore / 3));
  const reasonVi = outcome.reasonVi || 'Vi phạm chính sách kiểm duyệt nội dung sàn.';
  const reasonEn = outcome.reasonEn || 'Violated marketplace listing policy.';
  await logAiAutomationDecision(params.db, {
    module: 'PRODUCT_MOD',
    targetId: params.productId,
    actorId: params.sellerId,
    model: 'rule_engine',
    score,
    decision: 'REJECTED',
    escalated: false,
    summaryVi: reasonVi,
    summaryEn: reasonEn,
    policyFlags: outcome.flags,
    latencyMs: 1,
  });
  await logAdminAudit(params.db, {
    actorName: 'AI Moderator (Rule Engine)',
    action: 'AI_REJECT_SELLER_PRODUCT',
    targetId: params.productId,
    details: { product_name: params.name, seller_id: params.sellerId, safety_score: score, policy_flags: outcome.flags },
  }).catch(() => {});
  return {
    rejected: true,
    score,
    flags: outcome.flags,
    reasonVi,
    reasonEn,
    rejectReasonCombined: `${reasonVi} (${reasonEn})`,
  };
}

export interface ExtractedListingIdentifiers {
  phones: string[];
  bankAccounts: Array<{ accountNumber: string; bankHint: string | null }>;
}

const BANK_KEYWORDS_FOR_LISTING: Array<{ regex: RegExp; alias: string }> = [
  { regex: /\b(vietcombank|vcb)\b/i, alias: 'VCB' },
  { regex: /\b(techcombank|tcb)\b/i, alias: 'Techcombank' },
  { regex: /\b(mbbank|mb\s*bank|ngan hang quan doi)\b/i, alias: 'MBBank' },
  { regex: /\b(vietinbank|icb|ctg)\b/i, alias: 'VietinBank' },
  { regex: /\b(bidv)\b/i, alias: 'BIDV' },
  { regex: /\b(acb)\b/i, alias: 'ACB' },
  { regex: /\b(vpbank)\b/i, alias: 'VPBank' },
  { regex: /\b(tpbank)\b/i, alias: 'TPBank' },
  { regex: /\b(sacombank)\b/i, alias: 'Sacombank' },
  { regex: /\b(agribank)\b/i, alias: 'Agribank' },
  { regex: /\b(vib)\b/i, alias: 'VIB' },
  { regex: /\b(msb)\b/i, alias: 'MSB' },
  { regex: /\b(ocb)\b/i, alias: 'OCB' },
  { regex: /\b(hdbank)\b/i, alias: 'HDBank' },
  { regex: /\b(shb)\b/i, alias: 'SHB' },
];

const FALLBACK_POPULAR_BANK_BINS = ['VCB', 'Techcombank', 'MBBank', 'BIDV', 'VietinBank', 'ACB', 'VPBank', 'TPBank'];

export function extractPaymentIdentifiersFromText(rawText: string): ExtractedListingIdentifiers {
  const text = String(rawText || '').normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd');
  const phonesSet = new Set<string>();
  const bankAccounts: Array<{ accountNumber: string; bankHint: string | null }> = [];
  const seenAccKeys = new Set<string>();
  const explicitAccountLabel = /\b(?:stk|so\s+tai\s+khoan|tai\s+khoan\s+ngan\s+hang|bank\s+account)\b[^\d\r\n]{0,35}$/i;
  const explicitPaymentContext = /\b(?:stk|so\s+tai\s+khoan|chuyen\s+khoan|bank|vietqr|ngan\s+hang)\b/i;

  const addBankAccount = (digits: string, alias: string) => {
    const key = `${alias}|${digits}`;
    if (seenAccKeys.has(key)) return;
    seenAccKeys.add(key);
    bankAccounts.push({ accountNumber: digits, bankHint: alias });
  };

  const lines = text.split(/\r\n?|[\n\u2028\u2029]/);
  const listingBanks = BANK_KEYWORDS_FOR_LISTING.filter((b) => b.regex.test(text)).map((b) => b.alias);
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex++) {
    const line = lines[lineIndex];
    const bankHints = BANK_KEYWORDS_FOR_LISTING.filter((b) => b.regex.test(line)).map((b) => b.alias);
    const precedingLine = lines[lineIndex - 1]?.trim() || '';
    // Some editors place a label alone on the line before its number.
    const precedingLabel = precedingLine.length <= 55 && !/\d/.test(precedingLine) &&
      explicitAccountLabel.test(precedingLine) && /^\s*\d/.test(line) ? `${precedingLine} ` : '';
    const precedingContext = (pos: number) => precedingLabel + line.slice(Math.max(0, pos - 70), pos);

    // Bắt trọn SĐT Việt Nam 10–11 chữ số (kể cả đầu số 11 số như 09012041235, máy bàn 02x, +84/84, có dấu cách/chấm/gạch/ngoặc hoặc viết liền nhãn SĐT:/Zalo:)
    for (const phone of line.matchAll(/(?:^|[^0-9])((?:\+?\s*\(?84\)?|\(?0\)?)[ \t.\-/]*[1-9](?:[ \t.\-/]*\d){8,9})(?=$|[^0-9])/g)) {
      const rawPhone = phone[1] || '';
      const rawOffset = (phone.index ?? 0) + (phone[0].length - rawPhone.length);
      const before = precedingContext(rawOffset);
      if (!explicitAccountLabel.test(before)) {
        const digits = rawPhone.replace(/\D+/g, '');
        if (digits.length >= 10 && digits.length <= 12) {
          phonesSet.add(digits);
        }
      }
    }

    if (!listingBanks.length && !explicitPaymentContext.test(precedingLabel + line)) continue;
    for (const candidate of line.matchAll(/\b\d[\d \t.-]{4,22}\d\b/g)) {
      const digits = candidate[0].replace(/\D+/g, '');
      if (digits.length < 6 || digits.length > 19) continue;
      const idx = candidate.index ?? 0;
      const before = precedingContext(idx);
      const hasAccountLabel = explicitAccountLabel.test(before);
      // A labelled account remains a bank account even when its digits resemble a phone number.
      if (!hasAccountLabel && /^(?:0|84)[1-9]\d{8,9}$/.test(digits)) continue;

      const nearby = precedingLabel + line.slice(Math.max(0, idx - 45), Math.min(line.length, idx + candidate[0].length + 35));
      const nearbyBanks = BANK_KEYWORDS_FOR_LISTING.filter((b) => b.regex.test(nearby)).map((b) => b.alias);
      const aliases = nearbyBanks.length
        ? nearbyBanks.slice(0, 3)
        : bankHints.length
          ? bankHints.slice(0, 3)
          : listingBanks.length
            ? listingBanks.slice(0, 3)
            : digits.length >= 8 && (hasAccountLabel || explicitPaymentContext.test(nearby))
              ? FALLBACK_POPULAR_BANK_BINS
              : [];

      for (const alias of aliases) addBankAccount(digits, alias);
    }
  }

  return {
    phones: Array.from(phonesSet).slice(0, 10),
    bankAccounts: bankAccounts.slice(0, 20),
  };
}

interface ProductTextScamMatch {
  matched: boolean;
  checkedCount: number;
  flags: string[];
  matchedTypes: string[];
  unavailable?: 'MISSING_CONFIGURATION' | 'LOOKUP_FAILED';
  reasonVi?: string;
  reasonEn?: string;
  rejectReasonCombined?: string;
}

export async function checkProductTextAgainstScamReports(params: {
  db: D1Database;
  env?: { PEPPER_SALT?: string } | null;
  productId?: string;
  sellerId?: string;
  name: string;
  description?: string | null;
  buyerNotePrompt?: string | null;
}): Promise<ProductTextScamMatch> {
  const startedAt = Date.now();
  const cleanResult = { matched: false, checkedCount: 0, flags: [], matchedTypes: [] };
  const extracted = extractPaymentIdentifiersFromText(
    `${params.name || ''}\n${params.description || ''}\n${params.buyerNotePrompt || ''}`
  );
  if (extracted.phones.length === 0 && extracted.bankAccounts.length === 0) {
    return cleanResult;
  }
  if (!isPepperSaltConfigured(params.env)) {
    return { ...cleanResult, unavailable: 'MISSING_CONFIGURATION' };
  }

  let rows: Array<{ id_type: string }>;
  const candidateHashes = new Set<string>();
  try {
    const pepperSalt = requirePepperSalt(params.env);
    for (const ph of extracted.phones) {
      const norm = await normalizeScamIdentifier({ db: params.db, idType: 'PHONE', rawValue: ph });
      if (norm.ok) {
        candidateHashes.add(await hashNormalizedIdentifier(norm.normalizedValue, pepperSalt));
      }
    }
    for (const ba of extracted.bankAccounts) {
      if (!ba.bankHint) continue;
      const norm = await normalizeScamIdentifier({
        db: params.db,
        idType: 'BANK_ACCOUNT',
        rawValue: ba.accountNumber,
        bankName: ba.bankHint,
      });
      if (norm.ok) {
        candidateHashes.add(await hashNormalizedIdentifier(norm.normalizedValue, pepperSalt));
      }
    }

    const hashes = Array.from(candidateHashes);
    if (hashes.length === 0) return cleanResult;

    const placeholders = hashes.map(() => '?').join(',');
    const result = await params.db
      .prepare(
        `SELECT DISTINCT id_type FROM scam_identifier_reports WHERE id_hash IN (${placeholders}) AND COALESCE(status, 'REPORTED') != 'EXPIRED'`
      )
      .bind(...hashes)
      .all<{ id_type: string }>();
    if (result.success === false || !Array.isArray(result.results)) {
      return { ...cleanResult, unavailable: 'LOOKUP_FAILED' };
    }
    rows = result.results;
  } catch {
    return { ...cleanResult, unavailable: 'LOOKUP_FAILED' };
  }

  if (rows.length === 0) return { ...cleanResult, checkedCount: candidateHashes.size };

  const matchedTypes = Array.from(new Set(rows.map((r) => String(r.id_type || '').toUpperCase()).filter(Boolean))).sort();
  const flags = ['SCAM_IDENTIFIER_MATCH_IN_LISTING', ...matchedTypes.map((type) => `SCAM_IDENTIFIER_MATCH_${type}`)];
  const reasonVi = `Phát hiện SĐT/STK trong nội dung sản phẩm trùng với danh sách cảnh báo lừa đảo (${matchedTypes.join(', ')}).`;
  const reasonEn = `Detected phone/bank account in listing text matching scam risk alert signals (${matchedTypes.join(', ')}).`;

  if (params.productId && params.sellerId) {
    await logAiAutomationDecision(params.db, {
      module: 'PRODUCT_MOD',
      targetId: params.productId,
      actorId: params.sellerId,
      model: 'rule_engine',
      score: 0,
      decision: 'REJECTED',
      escalated: true,
      summaryVi: reasonVi,
      summaryEn: reasonEn,
      policyFlags: flags,
      latencyMs: Date.now() - startedAt,
    }).catch(() => {});
  }

  return {
    matched: true,
    checkedCount: candidateHashes.size,
    flags,
    matchedTypes,
    reasonVi,
    reasonEn,
    rejectReasonCombined: `${reasonVi} (${reasonEn})`,
  };
}

export async function recordLayer1ProductPassForActiveShop(params: {
  db: D1Database;
  productId: string;
  sellerId: string;
  name: string;
  isEdit?: boolean;
}): Promise<string> {
  const summaryVi = params.isEdit
    ? 'Cập nhật đạt kiểm duyệt chính sách Tầng 1 (Rule Engine) — duyệt cho gian hàng ACTIVE.'
    : 'Đạt kiểm duyệt chính sách Tầng 1 (Rule Engine) — tự động duyệt cho gian hàng ACTIVE.';
  const summaryEn = params.isEdit
    ? 'Update passed Layer 1 policy check (Rule Engine) — approved for ACTIVE store.'
    : 'Passed Layer 1 policy check (Rule Engine) — fast-approved for ACTIVE store.';
  return logAiAutomationDecision(params.db, {
    module: 'PRODUCT_MOD',
    targetId: params.productId,
    actorId: params.sellerId,
    model: 'rule_engine',
    score: 100,
    decision: 'APPROVED',
    escalated: false,
    summaryVi,
    summaryEn,
    policyFlags: [],
    latencyMs: 1,
  });
}

export interface ProductAiReviewResult {
  product_id: string;
  previous_status: string;
  final_status: 'APPROVED' | 'REJECTED' | 'PENDING_REVIEW';
  changed: boolean;
  safety_score: number;
  model: string;
  gemini_configured: boolean;
  reason_vi: string;
  reason_en: string;
  policy_flags: string[];
  latency_ms: number;
}

export async function evaluateSellerProductWithAi(params: {
  env: AiAutomationEnv;
  productId: string;
  forceRun?: boolean;
  applyDecision?: boolean;
  fetchImpl?: typeof fetch;
}): Promise<ProductAiReviewResult | null> {
  const { env, productId, forceRun = false, applyDecision = true, fetchImpl } = params;
  await ensureMarketplaceSchema(env.DB);

  const cfg = await getAiAutomationConfig(env.DB);
  if (!cfg.ai_product_mod_enabled && !forceRun) {
    return null;
  }

  const prod = await env.DB
    .prepare(`
      SELECT sp.*, s.name as seller_name, s.status as seller_status, s.reputation_score as seller_reputation_score
      FROM seller_products sp
      JOIN sellers s ON sp.seller_id = s.id
      WHERE sp.id = ? AND sp.deleted_at IS NULL
      LIMIT 1
    `)
    .bind(productId)
    .first<any>();

  if (!prod) return null;

  const previousStatus = String(prod.status || 'PENDING_REVIEW');
  const ruleOutcome = runDeterministicProductRules({
    name: String(prod.name || ''),
    description: prod.description,
    priceCore: Number(prod.price_core || 0),
    productType: prod.product_type,
  });

  // Kiểm tra trùng tên sản phẩm spam trong cùng gian hàng
  const dupRow = await env.DB
    .prepare('SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND LOWER(TRIM(name)) = LOWER(TRIM(?)) AND id != ? AND deleted_at IS NULL')
    .bind(prod.seller_id, prod.name, prod.id)
    .first<{ c: number }>()
    .catch(() => ({ c: 0 }));

  const flags = [...ruleOutcome.flags];
  if (Number(dupRow?.c || 0) > 0) {
    flags.push('DUPLICATE_LISTING_SAME_SHOP');
  }

  // Layer 1 Hard Reject ngay lập tức (an toàn tuyệt đối kể cả khi thiếu GEMINI_API_KEY)
  if (ruleOutcome.hardReject) {
    const score = Math.max(0, 20 - ruleOutcome.penaltyScore / 3);
    const reasonVi = ruleOutcome.reasonVi || 'Vi phạm chính sách kiểm duyệt nội dung sàn.';
    const reasonEn = ruleOutcome.reasonEn || 'Violated marketplace listing policy.';

    if (applyDecision && previousStatus !== 'REJECTED') {
      const nowIso = new Date().toISOString();
      await env.DB
        .prepare("UPDATE seller_products SET status = 'REJECTED', reject_reason = ?, updated_at = ? WHERE id = ?")
        .bind(`${reasonVi} (${reasonEn})`, nowIso, prod.id)
        .run();
      await bumpCatalogEpoch(env.DB).catch(() => {});
      await logAdminAudit(env.DB, {
        actorName: 'AI Moderator (Rule Engine)',
        action: 'AI_REJECT_SELLER_PRODUCT',
        targetId: prod.id,
        details: { product_name: prod.name, seller_id: prod.seller_id, safety_score: score, policy_flags: flags },
      }).catch(() => {});
    }

    await logAiAutomationDecision(env.DB, {
      module: 'PRODUCT_MOD',
      targetId: prod.id,
      actorId: prod.seller_id,
      model: 'rule_engine',
      score,
      decision: applyDecision ? 'REJECTED' : previousStatus,
      escalated: false,
      summaryVi: reasonVi,
      summaryEn: reasonEn,
      policyFlags: flags,
      latencyMs: 1,
    });

    return {
      product_id: prod.id,
      previous_status: previousStatus,
      final_status: applyDecision ? 'REJECTED' : (previousStatus as any),
      changed: applyDecision && previousStatus !== 'REJECTED',
      safety_score: Math.round(score),
      model: 'rule_engine',
      gemini_configured: hasGeminiKeyConfigured(env),
      reason_vi: reasonVi,
      reason_en: reasonEn,
      policy_flags: flags,
      latency_ms: 1,
    };
  }

  // Layer 1.5: Kiểm tra chéo SĐT/STK trong nội dung sản phẩm với danh sách cảnh báo lừa đảo (đồng nhất với lúc đăng/sửa)
  const scamTextCheck = await checkProductTextAgainstScamReports({
    db: env.DB,
    env: env as any,
    productId: prod.id,
    sellerId: prod.seller_id,
    name: String(prod.name || ''),
    description: prod.description,
    buyerNotePrompt: prod.buyer_note_prompt,
  });
  if (scamTextCheck.matched) {
    const reasonVi = scamTextCheck.reasonVi || 'Nội dung sản phẩm trùng tín hiệu cảnh báo lừa đảo.';
    const reasonEn = scamTextCheck.reasonEn || 'Listing text matches scam risk alert signals.';
    const combinedFlags = [...flags, ...scamTextCheck.flags];

    if (applyDecision && previousStatus !== 'REJECTED') {
      const nowIso = new Date().toISOString();
      await env.DB
        .prepare("UPDATE seller_products SET status = 'REJECTED', reject_reason = ?, updated_at = ? WHERE id = ?")
        .bind(scamTextCheck.rejectReasonCombined || `${reasonVi} (${reasonEn})`, nowIso, prod.id)
        .run();
      await bumpCatalogEpoch(env.DB).catch(() => {});
      await logAdminAudit(env.DB, {
        actorName: 'AI Moderator (Scam Risk Check)',
        action: 'AI_REJECT_SELLER_PRODUCT',
        targetId: prod.id,
        details: { product_name: prod.name, seller_id: prod.seller_id, safety_score: 0, policy_flags: combinedFlags },
      }).catch(() => {});
    }

    return {
      product_id: prod.id,
      previous_status: previousStatus,
      final_status: applyDecision ? 'REJECTED' : (previousStatus as any),
      changed: applyDecision && previousStatus !== 'REJECTED',
      safety_score: 0,
      model: 'rule_engine',
      gemini_configured: hasGeminiKeyConfigured(env),
      reason_vi: reasonVi,
      reason_en: reasonEn,
      policy_flags: combinedFlags,
      latency_ms: 2,
    };
  }

  // Layer 2: Gọi Gemini chấm điểm chi tiết
  const systemPrompt = `Bạn là AI Kiểm Duyệt Sản Phẩm của sàn TMĐT Universal Mall (hỗ trợ cả hàng số/mã game/dịch vụ lẫn hàng vật lý).
Hãy đánh giá mức độ an toàn, hợp pháp và rõ ràng của sản phẩm dựa trên thông tin được cung cấp.
Không được phê duyệt sản phẩm có dấu hiệu lừa đảo, phần mềm độc hại, lôi kéo giao dịch ngoài sàn, hoặc mô tả mập mờ dễ gây tranh chấp.
BẮT BUỘC trả JSON chuẩn:
{
  "decision": "APPROVE" | "REJECT" | "MANUAL",
  "safety_score": số nguyên từ 0 đến 100 (100 là hoàn toàn an toàn, minh bạch),
  "reason_vi": "Nhận xét súc tích bằng tiếng Việt (tối đa 160 ký tự)",
  "reason_en": "Concise review summary in English (max 160 chars)",
  "policy_flags": ["mảng mã cờ nếu có cảnh báo, rỗng [] nếu sạch"]
}`;

  const userPrompt = JSON.stringify({
    product_name: prod.name,
    category: prod.category_name || prod.game_slug,
    product_type: prod.product_type,
    fulfillment_mode: prod.fulfillment_mode,
    price_core: Number(prod.price_core || 0),
    warranty_hours: Number(prod.warranty_hours || 24),
    description: String(prod.description || '').slice(0, 600),
    seller_status: prod.seller_status,
    seller_reputation_score: Number(prod.seller_reputation_score ?? 75),
    pre_check_flags: flags,
  });

  const gemRes = await callGeminiStructuredJson<{
    decision?: string;
    safety_score?: number;
    reason_vi?: string;
    reason_en?: string;
    policy_flags?: string[];
  }>({
    env,
    systemPrompt,
    userPrompt,
    temperature: 0.15,
    fetchImpl,
  });

  if (!gemRes.ok || !gemRes.data) {
    const fallbackVi = gemRes.unconfigured
      ? 'Chưa cấu hình GEMINI_API_KEY — giữ ở hàng đợi Admin duyệt tay sau khi đã qua vòng lọc từ khóa.'
      : `Không kết nối được Gemini (${gemRes.error || 'Lỗi mạng'}) — giữ nguyên chờ Admin duyệt.`;
    const fallbackEn = gemRes.unconfigured
      ? 'GEMINI_API_KEY not configured — held for manual Admin review after passing keyword rules.'
      : `Gemini unavailable (${gemRes.error || 'network error'}) — held for manual review.`;

    await logAiAutomationDecision(env.DB, {
      module: 'PRODUCT_MOD',
      targetId: prod.id,
      actorId: prod.seller_id,
      model: gemRes.model,
      score: 50,
      decision: 'PENDING_REVIEW',
      escalated: !gemRes.unconfigured,
      summaryVi: fallbackVi,
      summaryEn: fallbackEn,
      policyFlags: flags,
      latencyMs: gemRes.latencyMs,
    });

    return {
      product_id: prod.id,
      previous_status: previousStatus,
      final_status: previousStatus as any,
      changed: false,
      safety_score: 50,
      model: gemRes.model,
      gemini_configured: hasGeminiKeyConfigured(env),
      reason_vi: fallbackVi,
      reason_en: fallbackEn,
      policy_flags: flags,
      latency_ms: gemRes.latencyMs,
    };
  }

  const aiFlags = Array.isArray(gemRes.data.policy_flags) ? gemRes.data.policy_flags.map(String) : [];
  const mergedFlags = Array.from(new Set([...flags, ...aiFlags]));
  const rawScore = clampScore(gemRes.data.safety_score, 60);
  const adjustedScore = Math.max(0, rawScore - (flags.includes('DUPLICATE_LISTING_SAME_SHOP') ? 18 : 0) - ruleOutcome.penaltyScore);
  const reasonVi = String(gemRes.data.reason_vi || 'Đã chấm điểm kiểm duyệt AI.').slice(0, 240);
  const reasonEn = String(gemRes.data.reason_en || 'Evaluated by AI moderation.').slice(0, 240);

  let nextStatus: 'APPROVED' | 'REJECTED' | 'PENDING_REVIEW' = 'PENDING_REVIEW';
  const modelDecisionUpper = String(gemRes.data.decision || '').toUpperCase();
  if (adjustedScore >= cfg.product_auto_approve_score && mergedFlags.length === 0 && modelDecisionUpper === 'APPROVE') {
    nextStatus = 'APPROVED';
  } else if (adjustedScore <= cfg.product_auto_reject_score || modelDecisionUpper === 'REJECT') {
    if (adjustedScore <= cfg.product_auto_reject_score) {
      nextStatus = 'REJECTED';
    }
  }

  let changed = false;
  if (applyDecision && (nextStatus === 'APPROVED' || nextStatus === 'REJECTED') && previousStatus !== nextStatus) {
    const nowIso = new Date().toISOString();
    if (nextStatus === 'APPROVED') {
      await env.DB
        .prepare("UPDATE seller_products SET status = 'APPROVED', reject_reason = NULL, updated_at = ? WHERE id = ?")
        .bind(nowIso, prod.id)
        .run();
      await logAdminAudit(env.DB, {
        actorName: `AI Moderator (${gemRes.model})`,
        action: 'AI_APPROVE_SELLER_PRODUCT',
        targetId: prod.id,
        details: { product_name: prod.name, seller_id: prod.seller_id, safety_score: adjustedScore },
      }).catch(() => {});
    } else {
      await env.DB
        .prepare("UPDATE seller_products SET status = 'REJECTED', reject_reason = ?, updated_at = ? WHERE id = ?")
        .bind(`${reasonVi} (${reasonEn})`, nowIso, prod.id)
        .run();
      await logAdminAudit(env.DB, {
        actorName: `AI Moderator (${gemRes.model})`,
        action: 'AI_REJECT_SELLER_PRODUCT',
        targetId: prod.id,
        details: { product_name: prod.name, seller_id: prod.seller_id, safety_score: adjustedScore, policy_flags: mergedFlags },
      }).catch(() => {});
    }
    await bumpCatalogEpoch(env.DB).catch(() => {});
    changed = true;
  }

  await logAiAutomationDecision(env.DB, {
    module: 'PRODUCT_MOD',
    targetId: prod.id,
    actorId: prod.seller_id,
    model: gemRes.model,
    score: adjustedScore,
    decision: nextStatus,
    escalated: nextStatus === 'PENDING_REVIEW',
    summaryVi: reasonVi,
    summaryEn: reasonEn,
    policyFlags: mergedFlags,
    latencyMs: gemRes.latencyMs,
  });

  return {
    product_id: prod.id,
    previous_status: previousStatus,
    final_status: nextStatus,
    changed,
    safety_score: adjustedScore,
    model: gemRes.model,
    gemini_configured: true,
    reason_vi: reasonVi,
    reason_en: reasonEn,
    policy_flags: mergedFlags,
    latency_ms: gemRes.latencyMs,
  };
}

export async function scanPendingProductsWithAi(params: {
  env: AiAutomationEnv;
  limit?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ scanned: number; approved: number; rejected: number; manual: number; results: ProductAiReviewResult[] }> {
  const limit = Math.max(1, Math.min(20, Number(params.limit) || 10));
  await ensureMarketplaceSchema(params.env.DB);
  const pendingRows = await params.env.DB
    .prepare("SELECT id FROM seller_products WHERE status = 'PENDING_REVIEW' AND deleted_at IS NULL ORDER BY created_at DESC LIMIT ?")
    .bind(limit)
    .all<{ id: string }>()
    .catch(() => ({ results: [] as Array<{ id: string }> }));

  const results: ProductAiReviewResult[] = [];
  let approved = 0;
  let rejected = 0;
  let manual = 0;

  for (const row of pendingRows?.results || []) {
    const r = await evaluateSellerProductWithAi({
      env: params.env,
      productId: row.id,
      forceRun: true,
      applyDecision: true,
      fetchImpl: params.fetchImpl,
    });
    if (r) {
      results.push(r);
      if (r.final_status === 'APPROVED') approved++;
      else if (r.final_status === 'REJECTED') rejected++;
      else manual++;
    }
  }

  return { scanned: results.length, approved, rejected, manual, results };
}

// ==================== MODULE B: AI CSKH 24/7 & COPILOT GỢI Ý ADMIN ====================

async function buildSupportAiContext(db: D1Database, conv: any): Promise<Record<string, any>> {
  const ctx: Record<string, any> = {
    channel_type: conv.channel_type,
    subject: conv.subject || '',
    conversation_id: conv.id,
  };

  if (conv.channel_type === 'BUYER_ADMIN' && conv.buyer_member_id) {
    const [memberRow, ordersRes] = await Promise.all([
      db.prepare('SELECT id, username, display_name, balance, trust_score, status FROM members WHERE id = ? LIMIT 1')
        .bind(conv.buyer_member_id)
        .first<any>()
        .catch(() => null),
      db
        .prepare(`
          SELECT so.order_code, spo.parent_order_code, so.product_name, so.price_core, so.status, so.payment_method,
                 so.payment_channel, (so.delivered_code IS NOT NULL AND so.delivered_code != '') as has_delivered_code,
                 so.expires_at, so.created_at
          FROM seller_orders so
          LEFT JOIN seller_parent_orders spo ON so.parent_order_id = spo.id
          WHERE so.buyer_member_id = ? AND so.deleted_at IS NULL
          ORDER BY so.created_at DESC
          LIMIT 5
        `)
        .bind(conv.buyer_member_id)
        .all<any>()
        .catch(() => ({ results: [] as any[] })),
    ]);

    if (memberRow) {
      ctx.buyer_profile = {
        display_name: memberRow.display_name || memberRow.username || 'Buyer',
        wallet_balance_core: Number(memberRow.balance || 0),
        trust_score: Number(memberRow.trust_score ?? 70),
        account_status: memberRow.status,
      };
    }
    ctx.recent_orders = (ordersRes?.results || []).map((o: any) => ({
      order_code: o.order_code,
      parent_order_code: o.parent_order_code,
      product_name: o.product_name,
      amount_vnd: Number(o.price_core || 0),
      status: o.status,
      payment_channel: o.payment_channel || o.payment_method,
      code_delivered: Boolean(o.has_delivered_code),
      expires_at: o.expires_at || null,
      created_at: o.created_at,
    }));
  }

  if (conv.channel_type === 'SELLER_ADMIN' && conv.seller_id) {
    const [sellerRow, sepayRow, momoRow, pendingProdRow] = await Promise.all([
      db.prepare('SELECT id, name, slug, status, reputation_score, available_balance_core, pending_balance_core FROM sellers WHERE id = ? LIMIT 1')
        .bind(conv.seller_id)
        .first<any>()
        .catch(() => null),
      db.prepare('SELECT is_enabled, admin_locked, fee_debt_core FROM seller_sepay_configs WHERE seller_id = ? LIMIT 1')
        .bind(conv.seller_id)
        .first<any>()
        .catch(() => null),
      db.prepare('SELECT is_active, admin_locked, fee_debt_core, environment FROM seller_momo_config WHERE seller_id = ? LIMIT 1')
        .bind(conv.seller_id)
        .first<any>()
        .catch(() => null),
      db.prepare("SELECT COUNT(*) as c FROM seller_products WHERE seller_id = ? AND status = 'PENDING_REVIEW' AND deleted_at IS NULL")
        .bind(conv.seller_id)
        .first<{ c: number }>()
        .catch(() => ({ c: 0 })),
    ]);
    if (sellerRow) {
      ctx.seller_shop = {
        name: sellerRow.name,
        slug: sellerRow.slug,
        status: sellerRow.status,
        reputation_score: Number(sellerRow.reputation_score ?? 75),
        available_balance_core: Number(sellerRow.available_balance_core || 0),
        pending_balance_core: Number(sellerRow.pending_balance_core || 0),
        pending_products_count: Number(pendingProdRow?.c || 0),
        sepay_direct_active: Boolean(sepayRow && Number(sepayRow.is_enabled) === 1 && Number(sepayRow.admin_locked) !== 1),
        sepay_fee_debt_core: Number(sepayRow?.fee_debt_core || 0),
        momo_direct_active: Boolean(momoRow && Number(momoRow.is_active) === 1 && Number(momoRow.admin_locked) !== 1),
        momo_fee_debt_core: Number(momoRow?.fee_debt_core || 0),
      };
    }
  }

  return ctx;
}

export interface SupportAiEvaluation {
  ok: boolean;
  gemini_configured: boolean;
  model: string;
  reply: string;
  confidence: number;
  intent: string;
  escalate: boolean;
  escalation_reason?: string;
  latency_ms: number;
}

export async function generateSupportAiSuggestion(params: {
  env: AiAutomationEnv;
  conversationId: string;
  fetchImpl?: typeof fetch;
}): Promise<SupportAiEvaluation> {
  const { env, conversationId, fetchImpl } = params;
  const conv = await getConversationWithParties(env.DB, conversationId);
  if (!conv) {
    return {
      ok: false,
      gemini_configured: hasGeminiKeyConfigured(env),
      model: 'none',
      reply: '',
      confidence: 0,
      intent: 'NOT_FOUND',
      escalate: true,
      escalation_reason: 'Conversation not found',
      latency_ms: 0,
    };
  }

  const [historyRes, contextData] = await Promise.all([
    env.DB
      .prepare('SELECT id, sender_role, sender_display_name, body, created_at FROM chat_messages WHERE conversation_id = ? AND is_hidden = 0 ORDER BY id DESC LIMIT 12')
      .bind(conversationId)
      .all<any>()
      .catch(() => ({ results: [] as any[] })),
    buildSupportAiContext(env.DB, conv),
  ]);

  const recentMessages = (historyRes?.results || [])
    .slice()
    .reverse()
    .map((m: any) => ({
      role: m.sender_role,
      sender: m.sender_display_name,
      text: String(m.body || '').slice(0, 400),
      at: m.created_at,
    }));

  const systemPrompt = `Bạn là AI CSKH 24/7 chính thức của sàn TMĐT Universal Mall.
Nguyên tắc CỨNG BẮT BUỘC:
1. Chỉ dựa vào dữ liệu thật trong D1 (recent_orders, buyer_profile, seller_shop) và quy tắc sàn:
   - Đơn hàng VietQR/MoMo ở trạng thái PENDING_PAYMENT có hạn 15 phút; sau thanh toán thành công hàng số giao mã tức thì (0 giây).
   - MoMo chỉ hỗ trợ đơn từ 1.000đ trở lên; dưới 1.000đ dùng Ví Core hoặc VietQR SePay.
   - Bảo chứng escrow: hàng số 48h, hàng vật lý 168h.
2. TUYỆT ĐỐI KHÔNG tự hứa hoàn tiền, không bịa mã code, không hứa thay đổi số dư ví, không tiết lộ dữ liệu của tài khoản khác.
3. Nếu khách yêu cầu hoàn tiền / báo mất tiền sau chuyển khoản / khiếu nại tranh chấp / yêu cầu gặp nhân viên Admin thật → BẮT BUỘC đặt "escalate": true và confidence <= 65.
4. Trả lời bằng ĐÚNG ngôn ngữ mà khách đang nhắn (Tiếng Việt hoặc Tiếng Anh), lịch sự, ngắn gọn, có hành động tiếp theo rõ ràng.
5. BẮT BUỘC trả JSON chuẩn:
{
  "reply": "Câu trả lời cho khách hàng",
  "confidence": số nguyên 0..100,
  "intent": "ORDER_STATUS | PAYMENT_GUIDE | WALLET_INFO | SHOP_POLICY | DISPUTE_REFUND | OTHER",
  "escalate": boolean,
  "escalation_reason": "Lý do chuyển Admin nếu escalate=true, ngược lại chuỗi rỗng"
}`;

  const userPrompt = JSON.stringify({
    context: contextData,
    conversation_history: recentMessages,
  });

  const gemRes = await callGeminiStructuredJson<{
    reply?: string;
    confidence?: number;
    intent?: string;
    escalate?: boolean;
    escalation_reason?: string;
  }>({
    env,
    systemPrompt,
    userPrompt,
    temperature: 0.25,
    fetchImpl,
  });

  if (!gemRes.ok || !gemRes.data?.reply) {
    const latestBuyerMsg = recentMessages[recentMessages.length - 1]?.text || '';
    const isEn = /[a-z]/i.test(latestBuyerMsg) && !/[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(latestBuyerMsg);
    const latestOrd = Array.isArray(contextData.recent_orders) ? contextData.recent_orders[0] : null;
    const fallbackDraft = latestOrd
      ? isEn
        ? `Hello! We checked your latest order ${latestOrd.order_code} (${latestOrd.product_name}) — current status: ${latestOrd.status}. Please share any transfer receipt if you need further verification from Admin.`
        : `Chào bạn! Hệ thống ghi nhận đơn gần nhất ${latestOrd.order_code} (${latestOrd.product_name}) hiện đang ở trạng thái ${latestOrd.status}. Nếu cần đối soát thêm, bạn vui lòng cung cấp mã đơn để Admin kiểm tra ngay.`
      : isEn
        ? 'Hello! Thank you for contacting Universal Mall Support. An Admin specialist will review your request shortly.'
        : 'Chào bạn! Cảm ơn bạn đã liên hệ CSKH Universal Mall. Quản trị viên sẽ kiểm tra thông tin và phản hồi bạn ngay trong ít phút.';

    return {
      ok: false,
      gemini_configured: hasGeminiKeyConfigured(env),
      model: gemRes.model,
      reply: fallbackDraft,
      confidence: 0,
      intent: gemRes.unconfigured ? 'UNCONFIGURED_FALLBACK' : 'GEMINI_ERROR_FALLBACK',
      escalate: true,
      escalation_reason: gemRes.error || 'Gemini unavailable',
      latency_ms: gemRes.latencyMs,
    };
  }

  return {
    ok: true,
    gemini_configured: true,
    model: gemRes.model,
    reply: String(gemRes.data.reply).trim().slice(0, 1800),
    confidence: clampScore(gemRes.data.confidence, 60),
    intent: String(gemRes.data.intent || 'OTHER').slice(0, 40),
    escalate: Boolean(gemRes.data.escalate),
    escalation_reason: gemRes.data.escalation_reason ? String(gemRes.data.escalation_reason).slice(0, 200) : '',
    latency_ms: gemRes.latencyMs,
  };
}

export async function handleSupportChatAi(params: {
  env: AiAutomationEnv;
  conversationId: string;
  triggerRole: 'BUYER' | 'SELLER';
  triggerMessageId?: number;
  fetchImpl?: typeof fetch;
}): Promise<{ action: 'SKIPPED' | 'AUTO_REPLIED' | 'ESCALATED'; evaluation?: SupportAiEvaluation }> {
  const { env, conversationId, triggerRole, triggerMessageId, fetchImpl } = params;
  const cfg = await getAiAutomationConfig(env.DB);
  if (!cfg.ai_cskh_enabled) return { action: 'SKIPPED' };
  if (triggerRole === 'BUYER' && !cfg.cskh_auto_reply_buyer) return { action: 'SKIPPED' };
  if (triggerRole === 'SELLER' && !cfg.cskh_auto_reply_seller) return { action: 'SKIPPED' };

  const conv = await getConversationWithParties(env.DB, conversationId);
  if (!conv || conv.status === 'BLOCKED') return { action: 'SKIPPED' };
  if (conv.channel_type !== 'BUYER_ADMIN' && conv.channel_type !== 'SELLER_ADMIN') return { action: 'SKIPPED' };

  // Nhường quyền nếu nhân sự Admin thật vừa trả lời trong 10 phút gần nhất
  const recentHumanAdmin = await env.DB
    .prepare(`
      SELECT id, created_at FROM chat_messages
      WHERE conversation_id = ? AND sender_role = 'ADMIN' AND sender_member_id != ?
      ORDER BY id DESC LIMIT 1
    `)
    .bind(conversationId, AI_CSKH_ACTOR_ID)
    .first<{ id: number; created_at: string }>()
    .catch(() => null);

  if (recentHumanAdmin?.created_at) {
    const ageMs = Date.now() - Date.parse(recentHumanAdmin.created_at);
    if (Number.isFinite(ageMs) && ageMs >= 0 && ageMs < 10 * 60 * 1000) {
      return { action: 'SKIPPED' };
    }
  }

  const evalRes = await generateSupportAiSuggestion({ env, conversationId, fetchImpl });

  if (evalRes.ok && !evalRes.escalate && evalRes.confidence >= cfg.cskh_min_confidence && evalRes.reply) {
    const aiBody = `[AI Trợ Lý] ${evalRes.reply}`;
    const sendOut = await sendChatMessage(
      env.DB,
      {
        role: 'ADMIN',
        memberId: AI_CSKH_ACTOR_ID,
        displayName: 'AI CSKH 24/7',
        isSuperAdminOwner: false,
      },
      conversationId,
      {
        body: aiBody,
        clientMsgId: triggerMessageId ? `ai_cskh_${conversationId}_${triggerMessageId}` : undefined,
      }
    );

    if (sendOut.ok) {
      // Đánh dấu đã có AI xử lý tự động -> hạ admin_unread_count về 0 để Admin tập trung ca leo thang
      await env.DB
        .prepare("UPDATE chat_conversations SET admin_unread_count = 0, updated_at = ? WHERE id = ?")
        .bind(new Date().toISOString(), conversationId)
        .run()
        .catch(() => {});
    }

    await logAiAutomationDecision(env.DB, {
      module: 'CSKH',
      targetId: conversationId,
      actorId: conv.buyer_member_id || conv.seller_id,
      model: evalRes.model,
      score: evalRes.confidence,
      decision: 'AUTO_REPLIED',
      escalated: false,
      summaryVi: `[${evalRes.intent}] ${evalRes.reply}`,
      summaryEn: `[${evalRes.intent}] ${evalRes.reply}`,
      latencyMs: evalRes.latency_ms,
    });

    return { action: 'AUTO_REPLIED', evaluation: evalRes };
  }

  let telegramSent = false;
  let telegramStatus = cfg.telegram_escalate_enabled ? 'NOT_ATTEMPTED' : 'DISABLED';

  if (cfg.telegram_escalate_enabled) {
    const label = conv.channel_type === 'SELLER_ADMIN' ? `Shop ${conv.seller_name || conv.seller_id}` : `Khách ${conv.buyer_name || conv.buyer_member_id}`;
    const tgRes = await sendTelegramMessageDetailed(
      env as any,
      `🤖 <b>AI CSKH Chuyển Admin Xử Lý</b>\n• Kênh: <code>${conv.channel_type}</code> (${label})\n• Phòng: <code>${conversationId}</code>\n• Độ tin cậy AI: <b>${evalRes.confidence}%</b> | Ý định: <code>${evalRes.intent}</code>\n• Lý do: ${evalRes.escalation_reason || 'Cần nhân sự xác minh trực tiếp'}`
    );
    telegramSent = tgRes.ok;
    if (tgRes.ok) {
      telegramStatus = 'TG_SENT';
    } else if (tgRes.unconfigured) {
      telegramStatus = `TG_UNCONFIGURED (${tgRes.error || 'Chưa cấu hình Bot Token/Chat ID'})`;
    } else {
      telegramStatus = `TG_FAILED (${tgRes.error || 'Lỗi gửi Telegram'})`;
    }
  }

  const baseReason = evalRes.escalation_reason || evalRes.intent || 'ESCALATED';
  const summaryWithTg = cfg.telegram_escalate_enabled ? `${baseReason} [${telegramStatus}]` : baseReason;

  // Leo thang về Telegram Admin nếu bật (không gửi câu trả lời tự động mập mờ cho khách)
  await logAiAutomationDecision(env.DB, {
    module: 'CSKH',
    targetId: conversationId,
    actorId: conv.buyer_member_id || conv.seller_id,
    model: evalRes.model,
    score: evalRes.confidence,
    decision: 'ESCALATED',
    escalated: true,
    summaryVi: summaryWithTg,
    summaryEn: summaryWithTg,
    latencyMs: evalRes.latency_ms,
  });

  return { action: 'ESCALATED', evaluation: evalRes, telegram_sent: telegramSent, telegram_status: telegramStatus } as any;
}
