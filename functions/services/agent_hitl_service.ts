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

    // If approving a Seller MCP draft mutation, apply the draft price/fields to seller_products now
    let appliedDraft = false;
    if (
      nextStatus === 'APPROVED' &&
      row.actor_type === 'SELLER_MCP_KEY' &&
      row.seller_id &&
      (row.action_type === 'SELLER_DEEP_DISCOUNT' || row.action_type === 'SELLER_BULK_EDIT')
    ) {
      try {
        const draft = JSON.parse(row.payload_json || '{}');
        if (draft.product_id && typeof draft.price_core === 'number' && draft.price_core >= 1000) {
          await db
            .prepare(
              `UPDATE seller_products
               SET price_core = ?,
                   name = COALESCE(?, name),
                   description = COALESCE(?, description),
                   updated_at = ?
               WHERE id = ? AND seller_id = ?`
            )
            .bind(
              Math.round(draft.price_core),
              draft.name ?? null,
              draft.description ?? null,
              nowIso,
              String(draft.product_id),
              String(row.seller_id)
            )
            .run();
          await bumpCatalogEpoch(db, 'hitl_seller_draft_approved').catch(() => {});
          appliedDraft = true;
        }
      } catch {
        // leave approval recorded cleanly
      }
    }

    return jsonRes({
      success: true,
      approval_id: approvalId,
      status: nextStatus,
      applied_draft: appliedDraft,
      decided_at: nowIso,
    });
  }

  return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
}
