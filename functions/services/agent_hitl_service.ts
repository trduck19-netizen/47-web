/**
 * 5-Level Agent Action Governance & Human-in-the-Loop (HITL) Approval Gate (Phase 5 — Wave 5.4)
 *
 * Governance Levels:
 * - L1: Read-only catalog/order discovery (auto-allowed)
 * - L2: Low-risk scoped mutations (within thresholds)
 * - L3: Spend-governed orders (`wallet_permissions.per_order_spend_limit`, `wallet_permissions.auto_approve_pay`, `daily_spend_limit`)
 * - L4: High-impact HITL actions (first-time seller when `require_confirm_new_seller = 1`, seller discount > 30%, bulk edits > 20/min)
 * - L5: Permanently Forbidden for API keys (payout destination changes, Remote MCP secret rotation, self-approval `/api/user/ai-approvals/*`)
 *
 * Security invariants:
 * - Reuses existing columns on `user_ai_api_keys` (`daily_spend_limit`, `daily_spent_today`, `daily_spent_date`,
 *   `wallet_permissions.auto_approve_pay`, `wallet_permissions.per_order_spend_limit`) + ONLY `require_confirm_new_seller`.
 * - `/api/user/ai-approvals/*` is strictly Web-session-only (rejects `wcg_ai_usr_*` & `wcg_sk_*` with 403).
 */
import { bumpCatalogEpoch } from './cache_service';
import { validateBundleItemsOwnership } from './digital_bundle_service';
import { requireDigitalFeatureEnabled } from './digital_feature_service';
import { decryptCode, encryptCode } from './marketplace_service';
import { verifyMemberAuth } from './mission_service';
import { extractUserAiKeyFromRequest, parseUserAiWalletPermissions } from './user_ai_api_service';

export const HITL_APPROVAL_TTL_MS = 15 * 60 * 1000; // 15 minutes
export const SELLER_DEEP_DISCOUNT_THRESHOLD = 0.3; // > 30% drop triggers draft approval
export const SELLER_BULK_EDIT_LIMIT_PER_MIN = 20; // > 20 product edits/minute triggers draft approval

// Isolate-local sliding 60s window for Seller MCP bulk edit guard (testable via reset helper)
const sellerMcpMutationTimestamps = new Map<string, number[]>();

export function resetSellerMcpBulkEditWindowForTests(): void {
  sellerMcpMutationTimestamps.clear();
}

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function generateApprovalId(): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `aap_${hex}`;
}

export type BuyerHitlGateResult =
  | { allowed: true; approvedById?: string }
  | {
      allowed: false;
      status: 'AWAITING_HUMAN_APPROVAL';
      approval_id: string;
      approval_url: string;
      action_level: 3 | 4;
      approval_reason: string;
      expires_at: string;
    };

async function computeHitlSelectionsDigest(
  selections?: Array<{ product_id: string; quantity: number }> | null
): Promise<string | null> {
  if (!Array.isArray(selections) || selections.length === 0) return null;
  const canonical = selections
    .map((s) => `${String(s.product_id || '').trim()}:${Math.max(1, Math.floor(Number(s.quantity || 1)))}`)
    .sort()
    .join('|');
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  return Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
}

/**
 * Evaluates Buyer AI Agent order creation against `wallet_permissions.per_order_spend_limit`,
 * `wallet_permissions.auto_approve_pay`, and `require_confirm_new_seller = 1`.
 */
export async function evaluateBuyerOrderHitlGate(params: {
  db: D1Database;
  memberId: string;
  keyRecord: any;
  sellerId: string;
  sellerName: string;
  productId: string;
  productName: string;
  quantity: number;
  totalCore: number;
  selections?: Array<{ product_id: string; quantity: number }> | null;
  approvalId?: string | null;
  actionType?: 'CREATE_DIRECT_ORDER' | 'CREATE_BUNDLE_DIRECT_ORDER';
  requireAutonomousApproval?: boolean;
  nowMs?: number;
}): Promise<BuyerHitlGateResult> {
  const { db, memberId, keyRecord, sellerId, productId, quantity, totalCore } = params;
  if (!keyRecord) return { allowed: true };
  const targetActionType = params.actionType || 'CREATE_DIRECT_ORDER';
  const expectedPayloadDigest = await computeHitlSelectionsDigest(params.selections);

  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();

  // If caller supplies a pre-approved approval_id, validate it strictly against owner + payload (+ selections digest)
  const suppliedApprovalId = String(params.approvalId || '').trim();
  if (suppliedApprovalId) {
    const approvedRow = await db
      .prepare(
        `SELECT id, payload_json, estimated_amount_core, status, expires_at
         FROM agent_action_approvals
         WHERE id = ? AND owner_member_id = ? AND actor_type = 'BUYER_AI_KEY'
           AND action_type = ? AND status = 'APPROVED' AND expires_at > ?
         LIMIT 1`
      )
      .bind(suppliedApprovalId, memberId, targetActionType, nowIso)
      .first<any>()
      .catch(() => null);
    if (approvedRow) {
      try {
        const p = JSON.parse(approvedRow.payload_json || '{}');
        const digestMatches = expectedPayloadDigest
          ? String(p.payload_digest || '') === expectedPayloadDigest
          : !p.payload_digest;
        if (
          digestMatches &&
          String(p.product_id || '') === productId &&
          String(p.seller_id || '') === sellerId &&
          Number(p.quantity || 1) === quantity &&
          Number(approvedRow.estimated_amount_core || 0) >= totalCore
        ) {
          return { allowed: true, approvedById: approvedRow.id };
        }
      } catch {
        // fall through to standard gate
      }
    }
  }

  const perms = parseUserAiWalletPermissions(keyRecord.wallet_permissions);
  const perOrderCap = Math.max(0, Number(perms.per_order_spend_limit || 0));
  const dailySpendCap = Number(keyRecord.daily_spend_limit || 0);
  const requireNewSeller = Number(keyRecord.require_confirm_new_seller ?? 1) === 1;

  let triggerReason: string | null = null;
  let actionLevel: 3 | 4 = 3;

  if (dailySpendCap <= 0) {
    triggerReason = 'DAILY_SPEND_LIMIT_UNSET_REQUIRES_APPROVAL';
    actionLevel = 3;
  } else if (perOrderCap > 0 && totalCore > perOrderCap) {
    triggerReason = 'PER_ORDER_SPEND_LIMIT_EXCEEDED';
    actionLevel = 3;
  } else if (perms.payment_enabled && !perms.auto_approve_pay) {
    triggerReason = 'AUTO_APPROVE_PAY_DISABLED';
    actionLevel = 3;
  } else if (requireNewSeller && (perms.payment_enabled || params.requireAutonomousApproval === true)) {
    const priorOrder = await db
      .prepare(
        `SELECT id FROM seller_orders
         WHERE buyer_member_id = ? AND seller_id = ? AND status IN ('PAID', 'DELIVERED', 'COMPLETED')
         LIMIT 1`
      )
      .bind(memberId, sellerId)
      .first<{ id: string }>()
      .catch(() => null);
    if (!priorOrder?.id) {
      triggerReason = 'NEW_SELLER_FIRST_ORDER_CONFIRMATION';
      actionLevel = 4;
    }
  }

  if (!triggerReason) {
    return { allowed: true };
  }

  const approvalId = generateApprovalId();
  const expiresAt = new Date(nowMs + HITL_APPROVAL_TTL_MS).toISOString();
  const summary = `Buyer AI order: ${params.productName} x${quantity} (${totalCore} VND) from ${params.sellerName}`;
  const payloadJson = JSON.stringify({
    product_id: productId,
    product_name: params.productName,
    seller_id: sellerId,
    seller_name: params.sellerName,
    quantity,
    total_core: totalCore,
    ...(expectedPayloadDigest ? { payload_digest: expectedPayloadDigest } : {}),
    ...(Array.isArray(params.selections) && params.selections.length > 0 ? { selections: params.selections } : {}),
  });

  await db
    .prepare(
      `INSERT INTO agent_action_approvals (
         id, actor_type, owner_member_id, seller_id, api_key_id,
         action_level, action_type, summary, payload_json, estimated_amount_core,
         status, approval_reason, expires_at, created_at, updated_at
       ) VALUES (?, 'BUYER_AI_KEY', ?, ?, ?, ?, ?, ?, ?, ?, 'PENDING', ?, ?, ?, ?)`
    )
    .bind(
      approvalId,
      memberId,
      sellerId,
      String(keyRecord.id || ''),
      actionLevel,
      targetActionType,
      summary,
      payloadJson,
      totalCore,
      triggerReason,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  return {
    allowed: false,
    status: 'AWAITING_HUMAN_APPROVAL',
    approval_id: approvalId,
    approval_url: `/account/ai-approvals/${approvalId}`,
    action_level: actionLevel,
    approval_reason: triggerReason,
    expires_at: expiresAt,
  };
}

export type SellerMcpGuardResult =
  | { requiresDraftApproval: false }
  | {
      requiresDraftApproval: true;
      code: 'SELLER_DEEP_DISCOUNT_DRAFT_REQUIRED' | 'SELLER_BULK_EDIT_DRAFT_REQUIRED';
      approval_id: string;
      approval_url: string;
      action_level: 4;
      discount_pct?: number;
      mutations_last_60s?: number;
      expires_at: string;
    };

/**
 * Guards Seller MCP product/price mutations:
 * - Deep discount > 30% -> draft pending owner approval
 * - Bulk edits > 20 products/min -> draft pending owner approval
 */
export async function evaluateSellerMcpMutationGuard(params: {
  db: D1Database;
  sellerId: string;
  ownerMemberId: string;
  productId: string;
  productName: string;
  oldPriceCore: number;
  newPriceCore: number;
  draftPayload: Record<string, unknown>;
  nowMs?: number;
}): Promise<SellerMcpGuardResult> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + HITL_APPROVAL_TTL_MS).toISOString();

  // 1. Deep discount > 30% check
  if (params.oldPriceCore > 0 && params.newPriceCore < params.oldPriceCore) {
    const dropRatio = (params.oldPriceCore - params.newPriceCore) / params.oldPriceCore;
    if (dropRatio > SELLER_DEEP_DISCOUNT_THRESHOLD) {
      const discountPct = Math.round(dropRatio * 1000) / 10;
      const approvalId = generateApprovalId();
      await params.db
        .prepare(
          `INSERT INTO agent_action_approvals (
             id, actor_type, owner_member_id, seller_id, api_key_id,
             action_level, action_type, summary, payload_json, estimated_amount_core,
             status, approval_reason, expires_at, created_at, updated_at
           ) VALUES (?, 'SELLER_MCP_KEY', ?, ?, NULL, 4, 'SELLER_DEEP_DISCOUNT', ?, ?, ?, 'PENDING', 'DEEP_DISCOUNT_OVER_30_PCT', ?, ?, ?)`
        )
        .bind(
          approvalId,
          params.ownerMemberId,
          params.sellerId,
          `Seller MCP price drop -${discountPct}% on ${params.productName} (${params.oldPriceCore} -> ${params.newPriceCore})`,
          JSON.stringify({ product_id: params.productId, ...params.draftPayload }),
          params.newPriceCore,
          expiresAt,
          nowIso,
          nowIso
        )
        .run();
      return {
        requiresDraftApproval: true,
        code: 'SELLER_DEEP_DISCOUNT_DRAFT_REQUIRED',
        approval_id: approvalId,
        approval_url: `/seller#/approvals/${approvalId}`,
        action_level: 4,
        discount_pct: discountPct,
        expires_at: expiresAt,
      };
    }
  }

  // 2. Bulk edit velocity > 20 products/min check
  const prev = sellerMcpMutationTimestamps.get(params.sellerId) || [];
  const recent = prev.filter((ts) => nowMs - ts < 60_000);
  if (recent.length >= SELLER_BULK_EDIT_LIMIT_PER_MIN) {
    sellerMcpMutationTimestamps.set(params.sellerId, recent);
    const approvalId = generateApprovalId();
    await params.db
      .prepare(
        `INSERT INTO agent_action_approvals (
           id, actor_type, owner_member_id, seller_id, api_key_id,
           action_level, action_type, summary, payload_json, estimated_amount_core,
           status, approval_reason, expires_at, created_at, updated_at
         ) VALUES (?, 'SELLER_MCP_KEY', ?, ?, NULL, 4, 'SELLER_BULK_EDIT', ?, ?, ?, 'PENDING', 'BULK_EDIT_OVER_20_PER_MIN', ?, ?, ?)`
      )
      .bind(
        approvalId,
        params.ownerMemberId,
        params.sellerId,
        `Seller MCP bulk edit #${recent.length + 1}/min on ${params.productName}`,
        JSON.stringify({ product_id: params.productId, ...params.draftPayload }),
        params.newPriceCore,
        expiresAt,
        nowIso,
        nowIso
      )
      .run();
    return {
      requiresDraftApproval: true,
      code: 'SELLER_BULK_EDIT_DRAFT_REQUIRED',
      approval_id: approvalId,
      approval_url: `/seller#/approvals/${approvalId}`,
      action_level: 4,
      mutations_last_60s: recent.length,
      expires_at: expiresAt,
    };
  }
  recent.push(nowMs);
  sellerMcpMutationTimestamps.set(params.sellerId, recent);
  return { requiresDraftApproval: false };
}

function generateSecureId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `${prefix}_${hex}`;
}

export function maskSecretReplacementCode(rawCode: string): string {
  const clean = String(rawCode || '').trim();
  if (clean.length < 6) return '****';
  return `${clean.slice(0, 2)}****${clean.slice(-2)}`;
}

export interface SellerHitlApprovalCreated {
  status: 'AWAITING_HUMAN_APPROVAL';
  approval_id: string;
  approval_url: string;
  action_level: 4;
  action_type: 'SELLER_DEEP_VOUCHER_CREATE' | 'SELLER_DISPUTE_REPLACEMENT_CODE' | 'SELLER_DEEP_BUNDLE_CREATE';
  approval_reason: string;
  expires_at: string;
}

/**
 * Creates a structured Level-4 HITL approval for high-discount Seller MCP voucher creation
 * (`PERCENT > 30` OR `FIXED > 500000`). Executed atomically on Web-session approval.
 */
export async function createSellerVoucherHitlApproval(params: {
  db: D1Database;
  sellerId: string;
  ownerMemberId: string;
  voucherPayload: {
    code: string;
    title: string;
    description?: string | null;
    discount_type: 'PERCENT' | 'FIXED';
    discount_value: number;
    max_discount_core?: number | null;
    min_order_core?: number;
    usage_limit: number;
    per_user_limit?: number;
    min_qty?: number;
    first_shop_order_only?: number;
    scope_mode?: string;
    target_product_ids_json?: string | null;
    target_shop_category?: string | null;
    is_public?: number;
    starts_at?: string | null;
    expires_at?: string | null;
  };
  nowMs?: number;
}): Promise<SellerHitlApprovalCreated> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + HITL_APPROVAL_TTL_MS).toISOString();
  const approvalId = generateApprovalId();
  const vp = params.voucherPayload;
  const reason =
    vp.discount_type === 'PERCENT' ? 'VOUCHER_PERCENT_OVER_30' : 'VOUCHER_FIXED_OVER_500000';
  const summary = `Seller MCP voucher ${vp.code}: ${vp.discount_type} ${vp.discount_value} (limit ${vp.usage_limit})`;
  const estimatedCore = vp.discount_type === 'FIXED' ? Math.round(vp.discount_value) : Math.round(Number(vp.max_discount_core || 0));

  await params.db
    .prepare(
      `INSERT INTO agent_action_approvals (
         id, actor_type, owner_member_id, seller_id, api_key_id,
         action_level, action_type, summary, payload_json, estimated_amount_core,
         status, approval_reason, expires_at, created_at, updated_at
       ) VALUES (?, 'SELLER_MCP_KEY', ?, ?, NULL, 4, 'SELLER_DEEP_VOUCHER_CREATE', ?, ?, ?, 'PENDING', ?, ?, ?, ?)`
    )
    .bind(
      approvalId,
      params.ownerMemberId,
      params.sellerId,
      summary,
      JSON.stringify({ seller_id: params.sellerId, ...vp }),
      estimatedCore,
      reason,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  return {
    status: 'AWAITING_HUMAN_APPROVAL',
    approval_id: approvalId,
    approval_url: `/seller#/approvals/${approvalId}`,
    action_level: 4,
    action_type: 'SELLER_DEEP_VOUCHER_CREATE',
    approval_reason: reason,
    expires_at: expiresAt,
  };
}

/**
 * Creates a structured Level-4 HITL approval for Seller MCP dispute response with a replacement code.
 * Security (Rule 10 + P0 Audit Fix #1): Encrypts `replacement_code` with AES-256-GCM before persisting
 * in `payload_json` and masks it in `summary` — NEVER stores plaintext replacement codes in approvals.
 */
export async function createSellerDisputeCodeHitlApproval(params: {
  db: D1Database;
  env: { MARKETPLACE_CODE_KEY?: string };
  sellerId: string;
  ownerMemberId: string;
  disputeId: string;
  orderId: string;
  responseText: string;
  replacementCode: string;
  nowMs?: number;
}): Promise<SellerHitlApprovalCreated> {
  const cleanCode = String(params.replacementCode || '').trim();
  const encryptedCode = await encryptCode(cleanCode, params.env?.MARKETPLACE_CODE_KEY);
  const maskedCode = maskSecretReplacementCode(cleanCode);
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + HITL_APPROVAL_TTL_MS).toISOString();
  const approvalId = generateApprovalId();
  const reason = 'DISPUTE_REPLACEMENT_CODE_REQUIRES_APPROVAL';
  const summary = `Seller MCP dispute ${params.disputeId} replacement code (${maskedCode})`;

  await params.db
    .prepare(
      `INSERT INTO agent_action_approvals (
         id, actor_type, owner_member_id, seller_id, api_key_id,
         action_level, action_type, summary, payload_json, estimated_amount_core,
         status, approval_reason, expires_at, created_at, updated_at
       ) VALUES (?, 'SELLER_MCP_KEY', ?, ?, NULL, 4, 'SELLER_DISPUTE_REPLACEMENT_CODE', ?, ?, 0, 'PENDING', ?, ?, ?, ?)`
    )
    .bind(
      approvalId,
      params.ownerMemberId,
      params.sellerId,
      summary,
      JSON.stringify({
        dispute_id: params.disputeId,
        order_id: params.orderId,
        seller_id: params.sellerId,
        response_text: params.responseText,
        replacement_code_encrypted: encryptedCode,
        replacement_code_masked: maskedCode,
      }),
      reason,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  return {
    status: 'AWAITING_HUMAN_APPROVAL',
    approval_id: approvalId,
    approval_url: `/seller#/approvals/${approvalId}`,
    action_level: 4,
    action_type: 'SELLER_DISPUTE_REPLACEMENT_CODE',
    approval_reason: reason,
    expires_at: expiresAt,
  };
}

/**
 * Creates a structured Level-4 HITL approval for Seller MCP digital bundle creation
 * when the effective bundle discount exceeds 30%. Executed atomically on Web-session approval.
 */
export async function createSellerBundleHitlApproval(params: {
  db: D1Database;
  sellerId: string;
  ownerMemberId: string;
  bundlePayload: {
    title_vi: string;
    title_en: string;
    description_vi?: string;
    description_en?: string;
    required_pick_count: number;
    discount_type: 'PERCENT' | 'FIXED_CORE' | 'FIXED_BUNDLE_PRICE';
    discount_value: number;
    effective_discount_pct?: number;
    allow_voucher_stacking?: boolean;
    max_uses_per_buyer?: number;
    total_quota?: number | null;
    starts_at?: string | null;
    ends_at?: string | null;
    status?: string;
    items: Array<{
      product_id: string;
      variant_key?: string;
      max_qty_per_bundle?: number;
      sort_order?: number;
    }>;
  };
  nowMs?: number;
}): Promise<SellerHitlApprovalCreated> {
  const nowMs = params.nowMs ?? Date.now();
  const nowIso = new Date(nowMs).toISOString();
  const expiresAt = new Date(nowMs + HITL_APPROVAL_TTL_MS).toISOString();
  const approvalId = generateApprovalId();
  const bp = params.bundlePayload;
  const reason = 'BUNDLE_DISCOUNT_OVER_30_PCT';
  const pctLabel =
    typeof bp.effective_discount_pct === 'number' && Number.isFinite(bp.effective_discount_pct)
      ? `${Math.round(bp.effective_discount_pct)}%`
      : `${bp.discount_type} ${bp.discount_value}`;
  const summary = `Seller MCP bundle "${String(bp.title_en || bp.title_vi || 'Bundle').slice(0, 60)}": ${pctLabel} (${bp.required_pick_count} picks)`;
  const estimatedCore = bp.discount_type === 'FIXED_CORE' ? Math.max(0, Math.round(bp.discount_value)) : 0;

  await params.db
    .prepare(
      `INSERT INTO agent_action_approvals (
         id, actor_type, owner_member_id, seller_id, api_key_id,
         action_level, action_type, summary, payload_json, estimated_amount_core,
         status, approval_reason, expires_at, created_at, updated_at
       ) VALUES (?, 'SELLER_MCP_KEY', ?, ?, NULL, 4, 'SELLER_DEEP_BUNDLE_CREATE', ?, ?, ?, 'PENDING', ?, ?, ?, ?)`
    )
    .bind(
      approvalId,
      params.ownerMemberId,
      params.sellerId,
      summary,
      JSON.stringify({ seller_id: params.sellerId, ...bp }),
      estimatedCore,
      reason,
      expiresAt,
      nowIso,
      nowIso
    )
    .run();

  return {
    status: 'AWAITING_HUMAN_APPROVAL',
    approval_id: approvalId,
    approval_url: `/seller#/approvals/${approvalId}`,
    action_level: 4,
    action_type: 'SELLER_DEEP_BUNDLE_CREATE',
    approval_reason: reason,
    expires_at: expiresAt,
  };
}

/**
 * Prepares atomic `daily_spent_today` update statements for Non-Custodial multi-store checkout
 * when called with a User Personal AI Key (`wcg_ai_usr_*`).
 */
export function buildUserAiDailySpendBatchStatements(
  db: D1Database,
  keyId: string,
  amountCore: number,
  todayStr = new Date().toISOString().slice(0, 10)
): D1PreparedStatement[] {
  const cleanAmount = Math.max(0, Math.round(amountCore));
  if (!keyId || cleanAmount <= 0) return [];
  return [
    db
      .prepare(
        `UPDATE user_ai_api_keys
         SET daily_spent_today = CASE WHEN daily_spent_date = ? THEN daily_spent_today + ? ELSE ? END,
             daily_spent_date = ?,
             updated_at = datetime('now')
         WHERE id = ?
           AND is_active = 1
           AND (revoked_at IS NULL OR revoked_at = '')
           AND (daily_spend_limit <= 0 OR (CASE WHEN daily_spent_date = ? THEN daily_spent_today ELSE 0 END) + ? <= daily_spend_limit)`
      )
      .bind(todayStr, cleanAmount, cleanAmount, todayStr, keyId, todayStr, cleanAmount),
    db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_ai_daily_spend_invariant') END`),
  ];
}

/**
 * Interactive Web-Session-Only HITL Approvals Endpoint (`/api/user/ai-approvals*`):
 * - GET  /api/user/ai-approvals
 * - POST /api/user/ai-approvals/:id/approve
 * - POST /api/user/ai-approvals/:id/reject
 *
 * Security: Strictly blocks `wcg_ai_usr_*` (403 AI_KEY_CANNOT_SELF_APPROVE) and requires interactive Web session!
 */
export async function handleUserAiApprovalsRoute(
  request: Request,
  env: any,
  approvalId?: string,
  action?: string
): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });

  // Hard block User AI API keys from ever self-approving or inspecting approvals
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes(
      {
        success: false,
        code: 'AI_KEY_CANNOT_SELF_APPROVE',
        error: 'Personal AI API keys cannot inspect or approve their own Human-in-the-Loop requests.',
      },
      403
    );
  }
  if (request.headers.get('X-Store-Key')) {
    return jsonRes(
      {
        success: false,
        code: 'STORE_KEY_CANNOT_SELF_APPROVE',
        error: 'Seller API keys (wcg_sk_*) cannot approve their own draft mutations.',
      },
      403
    );
  }

  const auth = await verifyMemberAuth(request, env);
  if (!auth.authorized || !auth.member) {
    return jsonRes({ success: false, code: 'UNAUTHORIZED', error: auth.error || 'Unauthorized' }, 401);
  }
  if (auth.authSource === 'USER_API_KEY') {
    return jsonRes(
      { success: false, code: 'AI_KEY_CANNOT_SELF_APPROVE', error: 'Interactive Web session required.' },
      403
    );
  }

  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const memberId = String(auth.member.id);
  const nowIso = new Date().toISOString();

  // GET /api/user/ai-approvals
  if (method === 'GET' && !approvalId) {
    const rows = await db
      .prepare(
        `SELECT id, actor_type, seller_id, api_key_id, action_level, action_type, summary,
                payload_json, estimated_amount_core, status, approval_reason, expires_at,
                decided_at, created_at
         FROM agent_action_approvals
         WHERE owner_member_id = ?
         ORDER BY created_at DESC
         LIMIT 50`
      )
      .bind(memberId)
      .all<any>();
    return jsonRes({ success: true, approvals: rows?.results || [] });
  }

  // POST /api/user/ai-approvals/:id/(approve|reject)
  if (method === 'POST' && approvalId && (action === 'approve' || action === 'reject')) {
    const row = await db
      .prepare(
        `SELECT * FROM agent_action_approvals
         WHERE id = ? AND owner_member_id = ? LIMIT 1`
      )
      .bind(approvalId, memberId)
      .first<any>()
      .catch(() => null);
    if (!row) {
      return jsonRes({ success: false, code: 'APPROVAL_NOT_FOUND', error: 'Approval request not found.' }, 404);
    }
    if (row.status !== 'PENDING') {
      return jsonRes({ success: false, code: 'APPROVAL_ALREADY_DECIDED', error: `Already ${row.status}.` }, 409);
    }
    if (String(row.expires_at || '') <= nowIso) {
      await db
        .prepare(`UPDATE agent_action_approvals SET status = 'EXPIRED', updated_at = ? WHERE id = ? AND status = 'PENDING'`)
        .bind(nowIso, approvalId)
        .run()
        .catch(() => {});
      return jsonRes({ success: false, code: 'APPROVAL_EXPIRED', error: 'Approval request has expired (15m TTL).' }, 410);
    }

    const nextStatus = action === 'approve' ? 'APPROVED' : 'REJECTED';

    // P0 Audit Fix #1: Real atomic execution branches for structured Seller MCP HITL approvals
    if (
      nextStatus === 'APPROVED' &&
      row.actor_type === 'SELLER_MCP_KEY' &&
      row.seller_id &&
      row.action_type === 'SELLER_DEEP_VOUCHER_CREATE'
    ) {
      let draft: any = {};
      try {
        draft = JSON.parse(row.payload_json || '{}');
      } catch {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Malformed voucher draft payload.' }, 400);
      }
      const cleanCode = String(draft.code || '').trim().toUpperCase();
      const discountType = String(draft.discount_type || '').toUpperCase() === 'PERCENT' ? 'PERCENT' : 'FIXED';
      const discountValue = Math.round(Number(draft.discount_value || 0));
      const usageLimit = Math.min(1000, Math.max(1, Math.floor(Number(draft.usage_limit || 100))));
      if (!/^[A-Z0-9_-]{3,24}$/.test(cleanCode) || discountValue <= 0) {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Invalid voucher parameters in approval payload.' }, 400);
      }
      const dupVoucher = await db
        .prepare('SELECT id FROM seller_vouchers WHERE seller_id = ? AND code = ? LIMIT 1')
        .bind(String(row.seller_id), cleanCode)
        .first<{ id: string }>()
        .catch(() => null);
      if (dupVoucher?.id) {
        return jsonRes(
          { success: false, code: 'VOUCHER_CODE_ALREADY_EXISTS', error: `Voucher code ${cleanCode} already exists.` },
          409
        );
      }

      const voucherId = generateSecureId('svch');
      const scopeMode = ['ALL_SHOP', 'SPECIFIC_PRODUCTS', 'SHOP_CATEGORY'].includes(String(draft.scope_mode || 'ALL_SHOP').toUpperCase())
        ? String(draft.scope_mode || 'ALL_SHOP').toUpperCase()
        : 'ALL_SHOP';
      try {
        await db.batch([
          db
            .prepare(
              `UPDATE agent_action_approvals
               SET status = 'APPROVED', decided_by_member_id = ?, decided_at = ?, updated_at = ?
               WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND expires_at > ?`
            )
            .bind(memberId, nowIso, nowIso, approvalId, memberId, nowIso),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_approval_conflict') END`),
          db
            .prepare(
              `INSERT INTO seller_vouchers (
                 id, seller_id, code, title, description, discount_type, discount_value,
                 max_discount_core, min_order_core, usage_limit, used_count,
                 per_user_limit, min_qty, first_shop_order_only,
                 scope_mode, target_product_ids_json, target_shop_category, is_public,
                 starts_at, expires_at, is_active, admin_status, is_featured_on_mall,
                 created_at, updated_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, 'PENDING', 0, ?, ?)`
            )
            .bind(
              voucherId,
              String(row.seller_id),
              cleanCode,
              String(draft.title || cleanCode).trim().slice(0, 120),
              draft.description ? String(draft.description).trim().slice(0, 500) : null,
              discountType,
              discountValue,
              draft.max_discount_core !== undefined && draft.max_discount_core !== null
                ? Math.max(0, Math.round(Number(draft.max_discount_core)))
                : null,
              Math.max(0, Math.round(Number(draft.min_order_core || 0))),
              usageLimit,
              Math.max(1, Math.min(20, Math.floor(Number(draft.per_user_limit || 1)))),
              Math.max(1, Math.min(100, Math.floor(Number(draft.min_qty || 1)))),
              Number(draft.first_shop_order_only || 0) === 1 ? 1 : 0,
              scopeMode,
              typeof draft.target_product_ids_json === 'string' ? draft.target_product_ids_json : null,
              typeof draft.target_shop_category === 'string' ? draft.target_shop_category : null,
              Number(draft.is_public ?? 1) === 0 ? 0 : 1,
              typeof draft.starts_at === 'string' && draft.starts_at ? draft.starts_at : null,
              typeof draft.expires_at === 'string' && draft.expires_at ? draft.expires_at : null,
              nowIso,
              nowIso
            ),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_voucher_insert') END`),
        ]);
      } catch (batchErr: any) {
        const msg = String(batchErr?.message || '');
        if (msg.includes('UNIQUE constraint failed')) {
          return jsonRes({ success: false, code: 'VOUCHER_CODE_ALREADY_EXISTS', error: 'Voucher code already exists.' }, 409);
        }
        return jsonRes({ success: false, code: 'APPROVAL_CONFLICT', error: 'Approval state changed concurrently.' }, 409);
      }

      await bumpCatalogEpoch(db, 'hitl_seller_voucher_approved').catch(() => {});
      return jsonRes({
        success: true,
        approval_id: approvalId,
        status: nextStatus,
        applied_draft: true,
        voucher_id: voucherId,
        voucher_code: cleanCode,
        decided_at: nowIso,
      });
    }

    if (
      nextStatus === 'APPROVED' &&
      row.actor_type === 'SELLER_MCP_KEY' &&
      row.seller_id &&
      row.action_type === 'SELLER_DEEP_BUNDLE_CREATE'
    ) {
      let draft: any = {};
      try {
        draft = JSON.parse(row.payload_json || '{}');
      } catch {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Malformed bundle draft payload.' }, 400);
      }

      const gate = await requireDigitalFeatureEnabled(db, 'pick_bundle');
      if (!gate.enabled) {
        return jsonRes(
          { success: false, code: 'FEATURE_DISABLED', error: gate.error_en || gate.error_vi || 'Digital bundles feature is disabled.' },
          403
        );
      }

      const titleVi = String(draft.title_vi || draft.title_en || draft.title || '').trim().slice(0, 120);
      const titleEn = String(draft.title_en || titleVi).trim().slice(0, 120);
      const requiredPickCount = Math.round(Number(draft.required_pick_count || 0));
      const rawDiscType = String(draft.discount_type || '').trim().toUpperCase();
      const discountValue = Math.round(Number(draft.discount_value || 0));

      if (
        !titleVi ||
        !Number.isFinite(requiredPickCount) ||
        requiredPickCount < 2 ||
        requiredPickCount > 10 ||
        !['PERCENT', 'FIXED_CORE', 'FIXED_BUNDLE_PRICE'].includes(rawDiscType) ||
        !Number.isFinite(discountValue) ||
        discountValue <= 0 ||
        (rawDiscType === 'PERCENT' && discountValue > 90)
      ) {
        return jsonRes(
          { success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Invalid digital bundle parameters in approval payload.' },
          400
        );
      }

      const itemsCheck = await validateBundleItemsOwnership(
        db,
        String(row.seller_id),
        Array.isArray(draft.items) ? draft.items : [],
        requiredPickCount
      );
      if (!itemsCheck.ok || !itemsCheck.normalized) {
        return jsonRes(
          {
            success: false,
            code: itemsCheck.code || 'INVALID_BUNDLE_ITEMS',
            error: itemsCheck.error || 'Bundle items failed ownership/eligibility validation.',
          },
          400
        );
      }

      const rawStatus = String(draft.status || 'ACTIVE').trim().toUpperCase();
      const bundleStatus = ['DRAFT', 'ACTIVE', 'PAUSED'].includes(rawStatus) ? rawStatus : 'ACTIVE';
      const maxUsesPerBuyer = Math.max(1, Math.min(50, Math.round(Number(draft.max_uses_per_buyer || 5))));
      const totalQuota =
        draft.total_quota !== undefined && draft.total_quota !== null && String(draft.total_quota).trim() !== ''
          ? Math.max(1, Math.round(Number(draft.total_quota)))
          : null;
      const startsAt = typeof draft.starts_at === 'string' && draft.starts_at.trim() ? draft.starts_at.trim().slice(0, 40) : null;
      const endsAt = typeof draft.ends_at === 'string' && draft.ends_at.trim() ? draft.ends_at.trim().slice(0, 40) : null;
      const allowStacking = Boolean(gate.config?.allow_voucher_stacking) && Boolean(draft.allow_voucher_stacking) ? 1 : 0;
      const campaignId = generateSecureId('dbnd');

      const batchStmts: D1PreparedStatement[] = [
        db
          .prepare(
            `UPDATE agent_action_approvals
             SET status = 'APPROVED', decided_by_member_id = ?, decided_at = ?, updated_at = ?
             WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND expires_at > ?`
          )
          .bind(memberId, nowIso, nowIso, approvalId, memberId, nowIso),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_approval_conflict') END`),
        db
          .prepare(
            `INSERT INTO digital_bundle_campaigns (
               id, seller_id, title_vi, title_en, description_vi, description_en,
               required_pick_count, discount_type, discount_value, allow_voucher_stacking,
               max_uses_per_buyer, total_quota, used_count, starts_at, ends_at,
               status, version, created_at, updated_at
             ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 1, ?, ?)`
          )
          .bind(
            campaignId,
            String(row.seller_id),
            titleVi,
            titleEn,
            String(draft.description_vi || '').trim().slice(0, 300),
            String(draft.description_en || draft.description_vi || '').trim().slice(0, 300),
            requiredPickCount,
            rawDiscType,
            discountValue,
            allowStacking,
            maxUsesPerBuyer,
            totalQuota,
            startsAt,
            endsAt,
            bundleStatus,
            nowIso,
            nowIso
          ),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_bundle_insert') END`),
      ];

      for (const item of itemsCheck.normalized) {
        batchStmts.push(
          db
            .prepare(
              `INSERT INTO digital_bundle_items (
                 id, campaign_id, seller_id, product_id, variant_key, max_qty_per_bundle, sort_order, is_active, created_at
               ) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?)`
            )
            .bind(
              generateSecureId('dbi'),
              campaignId,
              String(row.seller_id),
              item.product_id,
              item.variant_key,
              item.max_qty_per_bundle,
              item.sort_order,
              nowIso
            )
        );
      }

      try {
        await db.batch(batchStmts);
      } catch {
        return jsonRes(
          { success: false, code: 'APPROVAL_CONFLICT', error: 'Approval or bundle state changed concurrently.' },
          409
        );
      }

      await bumpCatalogEpoch(db, 'hitl_seller_bundle_approved').catch(() => {});
      return jsonRes({
        success: true,
        approval_id: approvalId,
        status: nextStatus,
        applied_draft: true,
        campaign_id: campaignId,
        decided_at: nowIso,
      });
    }

    if (
      nextStatus === 'APPROVED' &&
      row.actor_type === 'SELLER_MCP_KEY' &&
      row.seller_id &&
      row.action_type === 'SELLER_DISPUTE_REPLACEMENT_CODE'
    ) {
      let draft: any = {};
      try {
        draft = JSON.parse(row.payload_json || '{}');
      } catch {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Malformed dispute draft payload.' }, 400);
      }
      const disputeId = String(draft.dispute_id || '').trim();
      const responseText = String(draft.response_text || '').trim().slice(0, 1000);
      const encCode = String(draft.replacement_code_encrypted || '').trim();
      if (!disputeId || !responseText || !encCode) {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Missing encrypted replacement code or dispute fields.' }, 400);
      }

      let plainReplacementCode = '';
      try {
        plainReplacementCode = await decryptCode(encCode, env?.MARKETPLACE_CODE_KEY);
      } catch (decErr: any) {
        const msg = String(decErr?.message || '');
        const isMisconfig = msg.includes('SERVER_CONFIG_ERROR');
        return jsonRes(
          {
            success: false,
            code: isMisconfig ? 'SERVER_MISCONFIGURED' : 'REPLACEMENT_CODE_DECRYPT_FAILED',
            error: isMisconfig
              ? 'Server encryption key is not configured.'
              : 'Unable to decrypt replacement code payload.',
          },
          isMisconfig ? 503 : 400
        );
      }

      const existingDispute = await db
        .prepare('SELECT id, status FROM seller_disputes WHERE id = ? AND seller_id = ? LIMIT 1')
        .bind(disputeId, String(row.seller_id))
        .first<{ id: string; status: string }>()
        .catch(() => null);
      if (!existingDispute) {
        return jsonRes({ success: false, code: 'DISPUTE_NOT_FOUND', error: 'Dispute not found for this seller.' }, 404);
      }
      const disputeSt = String(existingDispute.status || '').toUpperCase();
      if (disputeSt !== 'OPEN' && disputeSt !== 'WAITING_SELLER') {
        return jsonRes(
          { success: false, code: 'DISPUTE_NOT_OPEN', error: `Dispute is already in status ${disputeSt}.` },
          409
        );
      }

      try {
        await db.batch([
          db
            .prepare(
              `UPDATE agent_action_approvals
               SET status = 'APPROVED', decided_by_member_id = ?, decided_at = ?, updated_at = ?
               WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND expires_at > ?`
            )
            .bind(memberId, nowIso, nowIso, approvalId, memberId, nowIso),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_approval_conflict') END`),
          db
            .prepare(
              `UPDATE seller_disputes
               SET seller_response = ?,
                   seller_replacement_code = ?,
                   seller_responded_at = ?,
                   status = 'WAITING_SELLER',
                   updated_at = ?
               WHERE id = ? AND seller_id = ? AND status IN ('OPEN', 'WAITING_SELLER')`
            )
            .bind(responseText, plainReplacementCode, nowIso, nowIso, disputeId, String(row.seller_id)),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_dispute_update') END`),
        ]);
      } catch {
        return jsonRes(
          { success: false, code: 'APPROVAL_CONFLICT', error: 'Approval or dispute state changed concurrently.' },
          409
        );
      }

      return jsonRes({
        success: true,
        approval_id: approvalId,
        status: nextStatus,
        applied_draft: true,
        dispute_id: disputeId,
        decided_at: nowIso,
      });
    }

    if (
      nextStatus === 'APPROVED' &&
      row.actor_type === 'SELLER_MCP_KEY' &&
      row.seller_id &&
      (row.action_type === 'SELLER_DEEP_DISCOUNT' || row.action_type === 'SELLER_BULK_EDIT')
    ) {
      let draft: any = {};
      try {
        draft = JSON.parse(row.payload_json || '{}');
      } catch {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Malformed product draft payload.' }, 400);
      }
      const productId = String(draft.product_id || '').trim();
      if (!productId) {
        return jsonRes({ success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Missing product_id in draft payload.' }, 400);
      }

      const setClauses: string[] = [];
      const setBinds: unknown[] = [];
      let updatesPrice = false;

      if (draft.price_core !== undefined && draft.price_core !== null) {
        const parsedPrice = Math.round(Number(draft.price_core));
        if (!Number.isFinite(parsedPrice) || parsedPrice < 1000) {
          return jsonRes(
            { success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Invalid price_core (< 1000) in draft payload.' },
            400
          );
        }
        setClauses.push('price_core = ?');
        setBinds.push(parsedPrice);
        updatesPrice = true;
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'original_price_core')) {
        if (draft.original_price_core === null || draft.original_price_core === '') {
          setClauses.push('original_price_core = ?');
          setBinds.push(null);
        } else {
          const parsedOrig = Math.round(Number(draft.original_price_core));
          setClauses.push('original_price_core = ?');
          setBinds.push(Number.isFinite(parsedOrig) && parsedOrig > 0 ? parsedOrig : null);
        }
        updatesPrice = true;
      }
      if (draft.name !== undefined && draft.name !== null) {
        const cleanName = String(draft.name).trim().slice(0, 120);
        if (cleanName) {
          setClauses.push('name = ?');
          setBinds.push(cleanName);
        }
      }
      if (Object.prototype.hasOwnProperty.call(draft, 'description') && draft.description !== undefined) {
        setClauses.push('description = ?');
        setBinds.push(draft.description === null ? null : String(draft.description).trim().slice(0, 2000));
      }
      if (draft.is_paused !== undefined && draft.is_paused !== null) {
        const pausedFlag = draft.is_paused === true || Number(draft.is_paused) === 1 ? 1 : 0;
        setClauses.push('is_paused = ?');
        setBinds.push(pausedFlag);
      }
      // Strictly allow transitioning to PENDING_REVIEW (for TRIAL/DORMANT re-moderation); NEVER allow self-approving to APPROVED.
      if (String(draft.status || '').trim().toUpperCase() === 'PENDING_REVIEW') {
        setClauses.push('status = ?');
        setBinds.push('PENDING_REVIEW');
      }

      if (setClauses.length === 0) {
        return jsonRes(
          { success: false, code: 'INVALID_APPROVAL_PAYLOAD', error: 'Draft payload contains no applicable product fields.' },
          400
        );
      }
      setClauses.push('updated_at = ?');
      setBinds.push(nowIso);

      const affiliateGuardSql = updatesPrice ? ' AND COALESCE(is_affiliate, 0) = 0 AND origin_product_id IS NULL' : '';

      try {
        await db.batch([
          db
            .prepare(
              `UPDATE agent_action_approvals
               SET status = 'APPROVED', decided_by_member_id = ?, decided_at = ?, updated_at = ?
               WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND expires_at > ?`
            )
            .bind(memberId, nowIso, nowIso, approvalId, memberId, nowIso),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_approval_conflict') END`),
          db
            .prepare(
              `UPDATE seller_products
               SET ${setClauses.join(', ')}
               WHERE id = ? AND seller_id = ? AND deleted_at IS NULL${affiliateGuardSql}`
            )
            .bind(...setBinds, productId, String(row.seller_id)),
          db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_product_update') END`),
        ]);
      } catch {
        const currentApr = await db
          .prepare('SELECT status FROM agent_action_approvals WHERE id = ? LIMIT 1')
          .bind(approvalId)
          .first<{ status?: string }>()
          .catch(() => null);
        if (currentApr && currentApr.status !== 'PENDING') {
          return jsonRes(
            { success: false, code: 'APPROVAL_CONFLICT', error: 'Approval state changed concurrently.' },
            409
          );
        }
        const prodExists = await db
          .prepare(
            'SELECT id, is_affiliate, origin_product_id FROM seller_products WHERE id = ? AND seller_id = ? AND deleted_at IS NULL LIMIT 1'
          )
          .bind(productId, String(row.seller_id))
          .first<{ id: string; is_affiliate?: number | null; origin_product_id?: string | null }>()
          .catch(() => null);
        if (!prodExists) {
          return jsonRes(
            { success: false, code: 'PRODUCT_NOT_FOUND', error: 'Target product no longer exists or was deleted.' },
            404
          );
        }
        if (updatesPrice && (Number(prodExists.is_affiliate || 0) === 1 || Boolean(prodExists.origin_product_id))) {
          return jsonRes(
            {
              success: false,
              code: 'AFFILIATE_LISTING_LOCKED_FIELDS',
              error: 'Cannot directly edit pricing on a resold affiliate product via HITL approval.',
            },
            403
          );
        }
        return jsonRes(
          { success: false, code: 'APPROVAL_CONFLICT', error: 'Approval or product state changed concurrently.' },
          409
        );
      }

      await bumpCatalogEpoch(db, 'hitl_seller_draft_approved').catch(() => {});
      return jsonRes({
        success: true,
        approval_id: approvalId,
        status: nextStatus,
        applied_draft: true,
        product_id: productId,
        decided_at: nowIso,
      });
    }

    const upd = await db
      .prepare(
        `UPDATE agent_action_approvals
         SET status = ?, decided_by_member_id = ?, decided_at = ?, updated_at = ?
         WHERE id = ? AND owner_member_id = ? AND status = 'PENDING' AND expires_at > ?`
      )
      .bind(nextStatus, memberId, nowIso, nowIso, approvalId, memberId, nowIso)
      .run();
    if (Number(upd?.meta?.changes || 0) !== 1) {
      return jsonRes({ success: false, code: 'APPROVAL_CONFLICT', error: 'Approval state changed concurrently.' }, 409);
    }

    return jsonRes({
      success: true,
      approval_id: approvalId,
      status: nextStatus,
      applied_draft: false,
      decided_at: nowIso,
    });
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}
