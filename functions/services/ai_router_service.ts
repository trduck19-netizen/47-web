/**
 * AI Production Wave 2 — Step 10: Multi-Model Complexity Router & Gemini 3.x Config Builder
 *
 * Grounded in official Google Gemini API specs (Dec 2026):
 * - `gemini-2.5-flash` deprecated/shut down Dec 1, 2026 (auto-routed to `gemini-3.5-flash-lite`).
 * - Tier 1 (LITE / High-Throughput): `gemini-3.5-flash-lite` ($0.30/1M in, $2.50/1M out, default thinkingLevel: minimal).
 * - Tier 2 (STRONG / Complex Reasoning): `gemini-3.6-flash` ($1.50/1M in, $7.50/1M out, thinkingLevel: low/medium).
 * - Fallback: `gemini-2.5-flash-lite` (active non-deprecated fallback).
 * - Gemini 3.x API hygiene: omits deprecated `temperature`/`topP`/`topK` and uses `thinkingConfig.thinkingLevel`
 *   instead of `thinkingBudget` (while preserving `thinkingBudget: 0` for legacy `gemini-2.5-*` models).
 */

import { normalizeVietnameseSearchText } from './ai_knowledge_service';
import {
  DEFAULT_FALLBACK_GEMINI_MODEL,
  DEFAULT_LITE_GEMINI_MODEL,
  DEFAULT_STRONG_GEMINI_MODEL,
} from './ai_model_constants';

export { DEFAULT_LITE_GEMINI_MODEL, DEFAULT_STRONG_GEMINI_MODEL, DEFAULT_FALLBACK_GEMINI_MODEL };

export type AiRoutingTier = 'RULE_ONLY' | 'LITE' | 'STRONG' | 'ESCALATED_TO_STRONG';
export type GeminiThinkingLevel = 'minimal' | 'low' | 'medium' | 'high';

export interface AiRouterEnv {
  GEMINI_MODEL?: string;
  GEMINI_MODEL_LITE?: string;
  GEMINI_MODEL_STRONG?: string;
  GEMINI_FALLBACK_MODEL?: string;
}

export interface CskhRoutingDecision {
  tier: 'LITE' | 'STRONG';
  model: string;
  fallbackModel: string;
  thinkingLevel: GeminiThinkingLevel;
  needsTools: boolean;
  allowAutoEscalateToStrong: boolean;
  reason: string;
}

export interface ProductModRoutingDecision {
  tier: 'LITE' | 'STRONG';
  model: string;
  fallbackModel: string;
  thinkingLevel: GeminiThinkingLevel;
  reason: string;
}

export function isGemini3OrNewerModel(modelName: string): boolean {
  return /^gemini-(?:3(?:\.\d+)?|4)\b/i.test(String(modelName || '').trim());
}

export function isGemini25Model(modelName: string): boolean {
  return /^gemini-2\.5-/i.test(String(modelName || '').trim());
}

export function resolveConfiguredModels(env?: Partial<AiRouterEnv>): {
  liteModel: string;
  strongModel: string;
  fallbackModel: string;
} {
  const rawPinned = String(env?.GEMINI_MODEL || '').trim();
  // Ignore deprecated non-lite `gemini-2.5-flash` (shut down Dec 1, 2026) so legacy env pins cannot downgrade STRONG traffic
  const isDeprecated25Flash = /^gemini-2\.5-flash$/i.test(rawPinned);
  const pinnedSingle = isDeprecated25Flash ? '' : rawPinned;
  const liteModel =
    String(env?.GEMINI_MODEL_LITE || '').trim() ||
    (pinnedSingle && /lite/i.test(pinnedSingle) ? pinnedSingle : DEFAULT_LITE_GEMINI_MODEL);
  const strongModel =
    String(env?.GEMINI_MODEL_STRONG || '').trim() ||
    (pinnedSingle && !/lite/i.test(pinnedSingle) ? pinnedSingle : DEFAULT_STRONG_GEMINI_MODEL);
  const fallbackModel = String(env?.GEMINI_FALLBACK_MODEL || '').trim() || DEFAULT_FALLBACK_GEMINI_MODEL;
  return { liteModel, strongModel, fallbackModel };
}

function supportsMinimalThinkingLevel(modelName: string): boolean {
  return /^gemini-(?:3\.5-flash-lite|3\.6-flash|3\.1-flash-lite|3-flash)/i.test(String(modelName || '').trim());
}

/**
 * Build API-compliant `generationConfig` for both Gemini 3.x (omits deprecated temperature,
 * uses `thinkingLevel`) and legacy Gemini 2.5 (keeps `temperature` & `thinkingBudget: 0`).
 */
export function buildGeminiGenerationConfig(
  modelName: string,
  opts: {
    responseMimeType?: string;
    responseSchema?: Record<string, any>;
    maxOutputTokens?: number;
    temperature?: number;
    thinkingLevel?: GeminiThinkingLevel;
  }
): Record<string, any> {
  const config: Record<string, any> = {};

  if (opts.responseMimeType) {
    config.responseMimeType = opts.responseMimeType;
  }
  if (opts.responseSchema) {
    config.responseSchema = opts.responseSchema;
  }
  if (opts.maxOutputTokens && opts.maxOutputTokens > 0) {
    config.maxOutputTokens = Math.round(opts.maxOutputTokens);
  }

  if (isGemini3OrNewerModel(modelName)) {
    // Gemini 3.5 Flash-Lite / 3.6 Flash deprecate temperature/topP/topK & use thinkingLevel.
    // Clamp `minimal` -> `low` for models (e.g., gemini-3.8-flash / gemini-4-* / gemini-3.1-pro-*) whose minimum level is `low`.
    let level: GeminiThinkingLevel = opts.thinkingLevel || (/lite/i.test(modelName) ? 'minimal' : 'low');
    if (level === 'minimal' && !supportsMinimalThinkingLevel(modelName)) {
      level = 'low';
    }
    config.thinkingConfig = { thinkingLevel: level };
  } else {
    if (typeof opts.temperature === 'number' && Number.isFinite(opts.temperature)) {
      config.temperature = opts.temperature;
    }
    if (isGemini25Model(modelName)) {
      config.thinkingConfig = { thinkingBudget: 0 };
    }
  }

  return config;
}

const COMPLEX_DISPUTE_RE =
  /\b(hoan\s+tien|refund|khieu\s+nai|tranh\s+chap|dispute|lua\s+dao|scam|mat\s+tien|bi\s+tru\s+tien|chua\s+nhan\s+duoc\s+tien|nap\s+khong\s+vao|ma\s+loi|key\s+loi|sai\s+mo\s+ta|cong\s+no|fee\s+debt|dong\s+bang|khoa\s+shop|suspended|gap\s+admin|nhan\s+vien\s+that|luat\s+su|to\s+cao|chargeback)\b/i;

const TOOL_LOOKUP_HINT_RE =
  /\b(ord-[a-z0-9-]+|cgm-[a-z0-9-]+|utl-[a-z0-9-]+|don\s+hang|ma\s+don|kiem\s+tra\s+don|tra\s+don|giao\s+chua|van\s+don|tracking|ghtk|ghn|viettel|con\s+hang|con\s+ma|ton\s+kho|in\s+stock|availability|lich\s+su\s+vi|so\s+du|giao\s+dich\s+vi|nap\s+vi|rut\s+tien|chinh\s+sach|quy\s+dinh|escrow|bao\s+hanh|hoan\s+tien|khieu\s+nai|bao\s+loi|tao\s+yeu\s+cau|ticket|order\s+status|wallet\s+history|policy|warranty|refund)\b/i;

const SIMPLE_GREETING_OR_OOS_RE =
  /^(?:xin\s+chao|chao\s+shop|chao\s+admin|chao\s+ban|hello|hi|hey|alo|co\s+ai\s+khong|viet\s+bai\s+van|lam\s+bai\s+tap|thoi\s+tiet|viet\s+code\s+python|write\s+an?\s+essay|tell\s+me\s+a\s+joke)\b/i;

export function routeCskhRequest(params: {
  latestMessage: string;
  customerTurnsCount: number;
  channelType: string;
  ragTopScore: number;
  guardrailFlags: string[];
  smartRoutingEnabled: boolean;
  toolCallingEnabled: boolean;
  env?: Partial<AiRouterEnv>;
}): CskhRoutingDecision {
  const { liteModel, strongModel, fallbackModel } = resolveConfiguredModels(params.env);
  const norm = normalizeVietnameseSearchText(params.latestMessage);
  const wordCount = norm ? norm.split(/\s+/).length : 0;

  // Determine whether live D1 tool calling could help this query
  const mentionsOrderCode = /\b(?:ord|cgm|utl)-[a-z0-9]{3,}\b/i.test(params.latestMessage);
  const isSimpleGreetingOrOos = wordCount <= 8 && SIMPLE_GREETING_OR_OOS_RE.test(norm);
  const needsTools =
    params.toolCallingEnabled &&
    !isSimpleGreetingOrOos &&
    (mentionsOrderCode || TOOL_LOOKUP_HINT_RE.test(norm) || COMPLEX_DISPUTE_RE.test(norm));

  // If smart routing disabled, default to strong model (with lite fallback)
  if (!params.smartRoutingEnabled) {
    return {
      tier: 'STRONG',
      model: strongModel,
      fallbackModel: liteModel,
      thinkingLevel: needsTools ? 'low' : 'low',
      needsTools,
      allowAutoEscalateToStrong: false,
      reason: 'smart_routing_disabled',
    };
  }

  // Complex signals -> Tier 2 STRONG (gemini-3.6-flash)
  const hasGuardrailSuspicion = params.guardrailFlags.length > 0;
  const hasComplexDispute = COMPLEX_DISPUTE_RE.test(norm);
  const isLongMultiTurn = params.customerTurnsCount >= 4 && wordCount >= 18;
  const isSellerFinancialQuery =
    params.channelType === 'SELLER_ADMIN' &&
    /\b(cong\s+no|sepay|momo|rut\s+tien|escrow|giai\s+ngan|fee|hoa\s+hong|khoa|tranh\s+chap|affiliate)\b/i.test(norm);

  if (hasGuardrailSuspicion || hasComplexDispute || isLongMultiTurn || isSellerFinancialQuery || wordCount >= 65) {
    const reasons: string[] = [];
    if (hasGuardrailSuspicion) reasons.push('guardrail_suspicion');
    if (hasComplexDispute) reasons.push('dispute_or_financial');
    if (isLongMultiTurn) reasons.push('multi_turn_complex');
    if (isSellerFinancialQuery) reasons.push('seller_finance');
    if (wordCount >= 65) reasons.push('long_query');
    return {
      tier: 'STRONG',
      model: strongModel,
      fallbackModel: liteModel,
      thinkingLevel: hasComplexDispute || hasGuardrailSuspicion ? 'medium' : 'low',
      needsTools,
      allowAutoEscalateToStrong: false,
      reason: reasons.join('+'),
    };
  }

  // Easy / Medium queries -> Tier 1 LITE (gemini-3.5-flash-lite, 5x cheaper input)
  // Per Gemini 3.5 Flash-Lite migration guide: use `low` thinking when calling tools to avoid premature tool stop, `minimal` otherwise
  const reason = isSimpleGreetingOrOos
    ? 'greeting_or_oos'
    : params.ragTopScore >= 3.5
      ? 'high_confidence_rag_faq'
      : mentionsOrderCode
        ? 'direct_order_lookup'
        : 'standard_cskh';

  return {
    tier: 'LITE',
    model: liteModel,
    fallbackModel,
    thinkingLevel: needsTools ? 'low' : 'minimal',
    needsTools,
    allowAutoEscalateToStrong: !isSimpleGreetingOrOos,
    reason,
  };
}

export function routeProductModRequest(params: {
  ruleFlags: string[];
  priceCore: number;
  descriptionLength: number;
  hasExternalUrls: boolean;
  injectionDetected: boolean;
  smartRoutingEnabled: boolean;
  env?: Partial<AiRouterEnv>;
}): ProductModRoutingDecision {
  const { liteModel, strongModel, fallbackModel } = resolveConfiguredModels(params.env);

  if (!params.smartRoutingEnabled) {
    return {
      tier: 'STRONG',
      model: strongModel,
      fallbackModel: liteModel,
      thinkingLevel: 'low',
      reason: 'smart_routing_disabled',
    };
  }

  const isComplexListing =
    params.injectionDetected ||
    params.ruleFlags.length > 0 ||
    params.hasExternalUrls ||
    params.priceCore >= 2_000_000 ||
    params.descriptionLength >= 450;

  if (isComplexListing) {
    return {
      tier: 'STRONG',
      model: strongModel,
      fallbackModel: liteModel,
      thinkingLevel: params.injectionDetected ? 'medium' : 'low',
      reason: params.injectionDetected ? 'injection_detected' : 'flagged_or_high_value_listing',
    };
  }

  return {
    tier: 'LITE',
    model: liteModel,
    fallbackModel,
    thinkingLevel: 'minimal',
    reason: 'clean_standard_listing',
  };
}
