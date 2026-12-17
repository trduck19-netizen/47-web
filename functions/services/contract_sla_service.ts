/**
 * Product License Metadata, Immutable Order Contract Snapshot, 24h Non-Custodial Dispute SLA & IP Reports
 * (Phase 5 — Wave 5.2)
 *
 * Invariants:
 * - Preserves `warranty_hours = 0` strictly (range 0..8760; never coalesces `0 || 48` or `0 || 24`).
 * - Extends `seller_disputes` directly (NO duplicate `order_disputes` table).
 * - Non-Custodial rule: NEVER debits Platform Wallet on Seller dispute quick-resolve.
 *   Offers 2 one-tap actions: (1) REPLACE_ITEM (new code or R2 grant) & (2) CONFIRM_DIRECT_REFUND (proof in evidence_json).
 * - 24h SLA breach -> marks `SLA_BREACHED`, records `sla_breached_at`, penalizes reputation (-10) & sets Soft-Quarantine (72h).
 */
import { decryptCode } from './marketplace_service';
import { verifyMemberAuth } from './mission_service';
import { verifyStoreApiAccess } from './store_api_service';
import { extractUserAiKeyFromRequest } from './user_ai_api_service';
import { getLatestActiveReleaseForProduct, prepareIssueDigitalFileGrantStatement } from './r2_digital_delivery_service';
import { hasSqliteTableStrict } from './voucher_helper';

function isBatchInvariantConflictError(err: unknown): boolean {
  const msg = String((err as any)?.message || err || '');
  return /bad_invariant|malformed JSON/i.test(msg);
}

export const VALID_LICENSE_TYPES = ['PERSONAL', 'COMMERCIAL', 'TEAM', 'EXTENDED_RESELL'] as const;
export type ProductLicenseType = (typeof VALID_LICENSE_TYPES)[number];

export const VALID_REFUND_POLICIES = ['REPLACE_ON_DEFECT', 'PRO_RATA_LEASE', 'FINAL_AFTER_REVEAL'] as const;
export type ProductRefundPolicyCode = (typeof VALID_REFUND_POLICIES)[number];

export const DISPUTE_SLA_HOURS = 24;
export const SLA_BREACH_REPUTATION_PENALTY = 10;
export const SLA_BREACH_QUARANTINE_HOURS = 72;

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Store-Key, X-Api-Key',
  'Cache-Control': 'no-store',
};

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: CORS_HEADERS });
}

function generateSecureId(prefix: string): string {
  const bytes = new Uint8Array(10);
  crypto.getRandomValues(bytes);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) hex += bytes[i].toString(16).padStart(2, '0');
  return `${prefix}_${hex}`;
}

/**
 * Strictly parses `warranty_hours` in [0, 8760], preserving `0` without falling back to 24 or 48.
 */
export function normalizeWarrantyHours(raw: unknown, fallback = 24): number {
  if (raw === null || raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(8760, Math.floor(n)));
}

export function normalizeLicenseType(raw: unknown): ProductLicenseType {
  const upper = String(raw || '').trim().toUpperCase();
  if ((VALID_LICENSE_TYPES as readonly string[]).includes(upper)) {
    return upper as ProductLicenseType;
  }
  return 'PERSONAL';
}

export function normalizeRefundPolicyCode(raw: unknown): ProductRefundPolicyCode {
  const upper = String(raw || '').trim().toUpperCase();
  if ((VALID_REFUND_POLICIES as readonly string[]).includes(upper)) {
    return upper as ProductRefundPolicyCode;
  }
  return 'REPLACE_ON_DEFECT';
}

export function normalizeCompatibilityTags(raw: unknown): string[] {
  let arr: unknown[] = [];
  if (Array.isArray(raw)) {
    arr = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) arr = parsed;
      else arr = raw.split(',');
    } catch {
      arr = raw.split(',');
    }
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of arr) {
    const clean = String(item || '').trim().slice(0, 40);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= 12) break;
  }
  return out;
}

export interface NormalizedProductContractMeta {
  license_type: ProductLicenseType;
  artifact_format: string | null;
  refund_policy_code: ProductRefundPolicyCode;
  compatibility_tags: string[];
  compatibility_tags_json: string;
}

export function normalizeProductLicenseMetadata(body: Record<string, any>): NormalizedProductContractMeta {
  const license_type = normalizeLicenseType(body?.license_type);
  const artifact_format = String(body?.artifact_format || '').trim().slice(0, 48) || null;
  const refund_policy_code = normalizeRefundPolicyCode(body?.refund_policy_code);
  const compatibility_tags = normalizeCompatibilityTags(
    body?.compatibility_tags !== undefined ? body.compatibility_tags : body?.compatibility_tags_json
  );
  return {
    license_type,
    artifact_format,
    refund_policy_code,
    compatibility_tags,
    compatibility_tags_json: JSON.stringify(compatibility_tags),
  };
}

export interface OrderContractSnapshot {
  version: '1.0';
  captured_at: string;
  settlement_model: 'NON_CUSTODIAL_DIRECT_TO_SHOP' | 'PLATFORM_WALLET';
  payment_channel: string;
  seller_id: string;
  seller_kyc_tier: string;
  product_id: string;
  license_type: ProductLicenseType;
  artifact_format: string | null;
  refund_policy_code: ProductRefundPolicyCode;
  warranty_hours: number;
  compatibility_tags: string[];
  dispute_sla_hours: number;
}

export function buildOrderContractSnapshot(params: {
  product: Record<string, any>;
  seller?: Record<string, any> | null;
  paymentChannel: string;
  nowIso?: string;
}): OrderContractSnapshot {
  const p = params.product || {};
  const s = params.seller || {};
  const channelUpper = String(params.paymentChannel || 'DIRECT_SEPAY').toUpperCase();
  const settlementModel = channelUpper === 'CORE' ? 'PLATFORM_WALLET' : 'NON_CUSTODIAL_DIRECT_TO_SHOP';
  return {
    version: '1.0',
    captured_at: params.nowIso || new Date().toISOString(),
    settlement_model: settlementModel,
    payment_channel: channelUpper,
    seller_id: String(p.seller_id || s.id || ''),
    seller_kyc_tier: String(p.seller_kyc_tier || s.seller_kyc_tier || 'BASIC').toUpperCase(),
    product_id: String(p.id || ''),
    license_type: normalizeLicenseType(p.license_type),
    artifact_format: String(p.artifact_format || '').trim().slice(0, 48) || null,
    refund_policy_code: normalizeRefundPolicyCode(p.refund_policy_code),
    warranty_hours: normalizeWarrantyHours(p.warranty_hours, 24),
    compatibility_tags: normalizeCompatibilityTags(p.compatibility_tags_json),
    dispute_sla_hours: DISPUTE_SLA_HOURS,
  };
}

export function parseOrderContractSnapshot(raw: unknown): OrderContractSnapshot | null {
  if (!raw || typeof raw !== 'string') return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as OrderContractSnapshot;
  } catch {
    return null;
  }
}

/**
 * Reads frozen `warranty_hours` from `seller_orders.contract_snapshot_json` first (preserving 0!),
 * falling back to legacy columns if snapshot is absent on historical orders.
 */
export function readWarrantyHoursFromOrderSnapshot(
  order: Record<string, any> | null | undefined,
  fallbackHours = 24
): number {
  const snap = parseOrderContractSnapshot(order?.contract_snapshot_json);
  if (snap && typeof snap.warranty_hours === 'number' && Number.isFinite(snap.warranty_hours)) {
    return Math.max(0, Math.min(8760, Math.floor(snap.warranty_hours)));
  }
  return normalizeWarrantyHours(order?.warranty_hours, fallbackHours);
}

export function computeDisputeSlaDeadlineIso(createdAtIso: string, slaHours = DISPUTE_SLA_HOURS): string {
  const baseMs = Date.parse(createdAtIso);
  const startMs = Number.isFinite(baseMs) ? baseMs : Date.now();
  return new Date(startMs + Math.max(1, slaHours) * 3600 * 1000).toISOString();
}

/**
 * Seller 1-Tap Non-Custodial Dispute Quick-Resolve (`POST /api/seller/disputes/:id/quick-resolve`).
 * NEVER debits Platform Wallet. Supports:
 * - `REPLACE_ITEM`: Issues replacement code from `seller_codes` OR issues fresh `digital_file_grants` for R2_FILE.
 * - `CONFIRM_DIRECT_REFUND`: Records off-platform direct refund proof into `seller_disputes.evidence_json`.
 */
export async function handleSellerDisputeQuickResolveRoute(
  context: { request: Request; env: any },
  disputeId: string
): Promise<Response> {
  const { request, env } = context;
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: CORS_HEADERS });
  }
  if (method !== 'POST') {
    return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);
  }

  // ISSUE-424: Auth FIRST
  if (extractUserAiKeyFromRequest(request)) {
    return jsonRes({ success: false, code: 'USER_API_KEY_FORBIDDEN', error: 'Forbidden for User AI Keys.' }, 403);
  }
  const auth = await verifyStoreApiAccess(request, env, { requiredRole: 'MANAGE_STOCK' });
  if (!auth.authorized || !auth.seller) {
    return jsonRes(
      { success: false, code: auth.errorCode || auth.code || 'UNAUTHORIZED', error: auth.error || 'Unauthorized' },
      auth.status || 401
    );
  }
  const db = env?.DB as D1Database | undefined;
  if (!db) {
    return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);
  }

  const sellerId = String(auth.seller.id);
  const actorId = String(auth.memberId || auth.seller.owner_member_id || sellerId);
  const body = (await request.json().catch(() => ({}))) as any;
  const action = String(body.action || '').trim().toUpperCase();

  if (action !== 'REPLACE_ITEM' && action !== 'CONFIRM_DIRECT_REFUND') {
    return jsonRes(
      {
        success: false,
        code: 'INVALID_RESOLUTION_ACTION',
        error: 'Action must be REPLACE_ITEM or CONFIRM_DIRECT_REFUND (Non-Custodial).',
      },
      400
    );
  }

  const dispute = await db
    .prepare(
      `SELECT d.*, so.product_id, so.buyer_member_id AS order_buyer_id, so.status AS order_status,
              sp.fulfillment_mode, sp.origin_product_id
       FROM seller_disputes d
       INNER JOIN seller_orders so ON so.id = d.order_id
       LEFT JOIN seller_products sp ON sp.id = so.product_id
       WHERE d.id = ? AND d.seller_id = ?
       LIMIT 1`
    )
    .bind(disputeId, sellerId)
    .first<any>()
    .catch(() => null);

  if (!dispute) {
    return jsonRes({ success: false, code: 'DISPUTE_NOT_FOUND', error: 'Dispute not found.' }, 404);
  }
  if (!['OPEN', 'WAITING_SELLER', 'SLA_BREACHED'].includes(String(dispute.status || '').toUpperCase())) {
    return jsonRes(
      { success: false, code: 'DISPUTE_ALREADY_RESOLVED', error: `Dispute is already ${dispute.status}.` },
      409
    );
  }

  const nowIso = new Date().toISOString();
  const note = String(body.note || '').trim().slice(0, 500);

  if (action === 'REPLACE_ITEM') {
    const mode = String(dispute.fulfillment_mode || 'AUTO_VAULT').toUpperCase();
    const targetProductId = String(dispute.origin_product_id || dispute.product_id || '');
    if (mode === 'R2_FILE') {
      const latestRel = await getLatestActiveReleaseForProduct(db, targetProductId);
      if (!latestRel) {
        return jsonRes({ success: false, code: 'NO_ACTIVE_R2_RELEASE', error: 'No active R2 release found to grant.' }, 400);
      }
      const grantPrep = prepareIssueDigitalFileGrantStatement({
        db,
        orderId: String(dispute.order_id),
        productId: targetProductId,
        sellerId,
        buyerMemberId: String(dispute.order_buyer_id || dispute.buyer_member_id),
        releaseId: latestRel.id,
        nowIso,
      });
      const upsertGrantStmt = db
        .prepare(
          `INSERT INTO digital_file_grants (
             id, order_id, product_id, seller_id, buyer_member_id, release_id,
             updates_policy, max_downloads, download_count, status, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 'PINNED_VERSION', 5, 0, 'ACTIVE', ?, ?)
           ON CONFLICT(order_id, product_id) DO UPDATE SET
             release_id = excluded.release_id,
             download_count = 0,
             status = 'ACTIVE',
             updated_at = excluded.updated_at`
        )
        .bind(
          grantPrep.grantId,
          String(dispute.order_id),
          targetProductId,
          sellerId,
          String(dispute.order_buyer_id || dispute.buyer_member_id),
          latestRel.id,
          nowIso,
          nowIso
        );
      const evidenceJson = JSON.stringify({
        action: 'REPLACE_ITEM',
        mode: 'R2_FILE',
        grant_id: grantPrep.grantId,
        release_id: latestRel.id,
        version: latestRel.version,
        note: note || 'Issued replacement R2 file grant',
        resolved_at: nowIso,
      });
      try {
        await db.batch([
          db
            .prepare(
              `SELECT CASE WHEN EXISTS (
                 SELECT 1 FROM seller_disputes WHERE id = ? AND seller_id = ? AND status IN ('OPEN', 'WAITING_SELLER', 'SLA_BREACHED')
               ) THEN 1 ELSE json('{"bad_invariant') END`
            )
            .bind(disputeId, sellerId),
          upsertGrantStmt,
          db
            .prepare(
              `UPDATE seller_disputes
               SET status = 'RESOLVED_REPLACED',
                   resolution_action = 'REPLACE_ITEM',
                   evidence_json = ?,
                   resolved_by = ?,
                   resolution_note = ?,
                   seller_responded_at = ?,
                   updated_at = ?
               WHERE id = ? AND seller_id = ?`
            )
            .bind(evidenceJson, actorId, note || 'Replaced R2 release grant', nowIso, nowIso, disputeId, sellerId),
          db
            .prepare(
              `UPDATE seller_orders
               SET status = 'DELIVERED',
                   replacement_code = ?,
                   resolution_type = 'REPLACE_ITEM',
                   resolution_note = ?,
                   resolved_at = ?,
                   updated_at = ?
               WHERE id = ?`
            )
            .bind(`R2_GRANT:${grantPrep.grantId}`, note || 'Replaced R2 release grant', nowIso, nowIso, dispute.order_id),
        ]);
      } catch (err) {
        if (isBatchInvariantConflictError(err)) {
          return jsonRes(
            {
              success: false,
              code: 'DISPUTE_ALREADY_RESOLVED',
              error: 'Dispute was already resolved or updated concurrently.',
            },
            409
          );
        }
        throw err;
      }
      return jsonRes({
        success: true,
        dispute_id: disputeId,
        status: 'RESOLVED_REPLACED',
        resolution_action: 'REPLACE_ITEM',
        replacement_grant_id: grantPrep.grantId,
      });
    }

    // Inventory code replacement
    const newCode = await db
      .prepare(
        `SELECT id, code_encrypted FROM seller_codes
         WHERE product_id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
         ORDER BY created_at ASC LIMIT 1`
      )
      .bind(targetProductId)
      .first<any>()
      .catch(() => null);
    if (!newCode) {
      return jsonRes(
        { success: false, code: 'OUT_OF_REPLACEMENT_CODES', error: 'No IN_STOCK replacement codes available.' },
        400
      );
    }
    const codeKey = String(env?.MARKETPLACE_CODE_KEY || '').trim();
    if (codeKey.length < 16) {
      return jsonRes({ success: false, code: 'SERVER_MISCONFIGURED', error: 'Missing MARKETPLACE_CODE_KEY.' }, 503);
    }
    const plainCode = await decryptCode(newCode.code_encrypted, codeKey);
    const evidenceJson = JSON.stringify({
      action: 'REPLACE_ITEM',
      mode: 'INVENTORY',
      replacement_code_id: newCode.id,
      note: note || 'Replaced defective code',
      resolved_at: nowIso,
    });
    try {
      await db.batch([
        db
          .prepare(
            `SELECT CASE WHEN EXISTS (
               SELECT 1 FROM seller_codes WHERE id = ? AND status = 'IN_STOCK' AND deleted_at IS NULL
             ) AND EXISTS (
               SELECT 1 FROM seller_disputes WHERE id = ? AND seller_id = ? AND status IN ('OPEN', 'WAITING_SELLER', 'SLA_BREACHED')
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(newCode.id, disputeId, sellerId),
        db
          .prepare(`UPDATE seller_codes SET status = 'SOLD', order_id = ?, sold_at = ?, updated_at = ? WHERE id = ? AND status = 'IN_STOCK'`)
          .bind(dispute.order_id, nowIso, nowIso, newCode.id),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
        db
          .prepare(
            `UPDATE seller_disputes
             SET status = 'RESOLVED_REPLACED',
                 seller_replacement_code = ?,
                 resolution_action = 'REPLACE_ITEM',
                 evidence_json = ?,
                 resolved_by = ?,
                 resolution_note = ?,
                 seller_responded_at = ?,
                 updated_at = ?
             WHERE id = ? AND seller_id = ?`
          )
          .bind(plainCode, evidenceJson, actorId, note || 'Replaced code', nowIso, nowIso, disputeId, sellerId),
        db
          .prepare(
            `UPDATE seller_orders
             SET status = 'DELIVERED',
                 replacement_code_id = ?,
                 replacement_code = ?,
                 resolution_type = 'REPLACE_CODE',
                 resolution_note = ?,
                 resolved_at = ?,
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(newCode.id, plainCode, note || 'Replaced code', nowIso, nowIso, dispute.order_id),
      ]);
    } catch (err) {
      if (isBatchInvariantConflictError(err)) {
        return jsonRes(
          {
            success: false,
            code: 'DISPUTE_CONFLICT_OR_CODE_UNAVAILABLE',
            error: 'Dispute was already resolved or replacement code was claimed concurrently.',
          },
          409
        );
      }
      throw err;
    }
    return jsonRes({
      success: true,
      dispute_id: disputeId,
      status: 'RESOLVED_REPLACED',
      resolution_action: 'REPLACE_ITEM',
      replacement_code_id: newCode.id,
    });
  }

  // action === 'CONFIRM_DIRECT_REFUND' (Non-Custodial: Seller proves direct off-platform refund, 0 Platform Wallet debit!)
  const txReference = String(body.tx_reference || body.refund_tx_ref || '').trim().slice(0, 120);
  const refundChannel = String(body.refund_channel || 'DIRECT_BANK').trim().toUpperCase().slice(0, 40);
  const proofUrl = String(body.proof_url || '').trim().slice(0, 300) || null;
  if (!txReference || txReference.length < 4) {
    return jsonRes(
      {
        success: false,
        code: 'REFUND_EVIDENCE_REQUIRED',
        error: 'tx_reference (bank/wallet/tx hash >= 4 chars) is required to confirm direct refund.',
      },
      400
    );
  }
  const evidenceJson = JSON.stringify({
    action: 'CONFIRM_DIRECT_REFUND',
    settlement_model: 'NON_CUSTODIAL_DIRECT_TO_SHOP',
    tx_reference: txReference,
    refund_channel: refundChannel,
    proof_url: proofUrl,
    note: note || 'Seller confirmed direct refund to buyer',
    confirmed_by: actorId,
    confirmed_at: nowIso,
  });

  const hasDigitalFileGrantsTbl = await hasSqliteTableStrict(db, 'digital_file_grants');
  const confirmDirectRefundBatch: D1PreparedStatement[] = [
    db
      .prepare(
        `SELECT CASE WHEN EXISTS (
           SELECT 1 FROM seller_disputes WHERE id = ? AND seller_id = ? AND status IN ('OPEN', 'WAITING_SELLER', 'SLA_BREACHED')
         ) THEN 1 ELSE json('{"bad_invariant') END`
      )
      .bind(disputeId, sellerId),
    db
      .prepare(
        `UPDATE seller_disputes
         SET status = 'RESOLVED_DIRECT_REFUND',
             resolution_action = 'CONFIRM_DIRECT_REFUND',
             seller_replacement_code = NULL,
             evidence_json = ?,
             resolved_by = ?,
             resolution_note = ?,
             seller_responded_at = ?,
             updated_at = ?
         WHERE id = ? AND seller_id = ?`
      )
      .bind(evidenceJson, actorId, note || `Direct refund ref: ${txReference}`, nowIso, nowIso, disputeId, sellerId),
    db
      .prepare(
        `UPDATE seller_orders
         SET status = 'REFUNDED',
             delivered_code = NULL,
             replacement_code = NULL,
             resolution_type = 'DIRECT_REFUND_CONFIRMED',
             resolution_note = ?,
             resolved_at = ?,
             updated_at = ?
         WHERE id = ?`
      )
      .bind(note || `Direct refund ref: ${txReference}`, nowIso, nowIso, dispute.order_id),
  ];

  if (hasDigitalFileGrantsTbl) {
    confirmDirectRefundBatch.push(
      db
        .prepare(
          `UPDATE digital_file_grants
           SET status = 'REVOKED', updated_at = ?
           WHERE order_id = ? AND status != 'REVOKED'`
        )
        .bind(nowIso, dispute.order_id)
    );
  }

  try {
    await db.batch(confirmDirectRefundBatch);
  } catch (err) {
    if (isBatchInvariantConflictError(err)) {
      return jsonRes(
        {
          success: false,
          code: 'DISPUTE_ALREADY_RESOLVED',
          error: 'Dispute was already resolved or updated concurrently.',
        },
        409
      );
    }
    throw err;
  }

  return jsonRes({
    success: true,
    dispute_id: disputeId,
    status: 'RESOLVED_DIRECT_REFUND',
    resolution_action: 'CONFIRM_DIRECT_REFUND',
    non_custodial_wallet_debited: false,
    evidence: JSON.parse(evidenceJson),
  });
}

/**
 * Sweeps open `seller_disputes` past their 24-hour `seller_sla_deadline_at`:
 * - Marks `status = 'SLA_BREACHED'`, `sla_breached_at = nowIso`
 * - Penalizes seller reputation (-10, floor 0) & activates 72h Soft-Quarantine (`mcp_quarantined_until`)
 * - Audits to `security_logs`
 */
export async function sweepBreachedDisputeSlas(
  db: D1Database,
  nowMs = Date.now()
): Promise<{ breachedCount: number; breachedDisputeIds: string[]; quarantinedSellerIds: string[] }> {
  const nowIso = new Date(nowMs).toISOString();
  const quarantineUntilIso = new Date(nowMs + SLA_BREACH_QUARANTINE_HOURS * 3600 * 1000).toISOString();

  const overdue = await db
    .prepare(
      `SELECT id, order_id, seller_id, seller_sla_deadline_at
       FROM seller_disputes
       WHERE status IN ('OPEN', 'WAITING_SELLER')
         AND seller_sla_deadline_at IS NOT NULL
         AND seller_sla_deadline_at <= ?
         AND sla_breached_at IS NULL
       LIMIT 50`
    )
    .bind(nowIso)
    .all<{ id: string; order_id: string; seller_id: string; seller_sla_deadline_at: string }>();

  const rows = overdue?.results || [];
  const breachedDisputeIds: string[] = [];
  const quarantinedSellerIds: string[] = [];

  for (const row of rows) {
    try {
      const logId = generateSecureId('seclog');
      await db.batch([
        db
          .prepare(
            `SELECT CASE WHEN EXISTS (
               SELECT 1 FROM seller_disputes
               WHERE id = ? AND status IN ('OPEN', 'WAITING_SELLER') AND sla_breached_at IS NULL
             ) THEN 1 ELSE json('{"bad_invariant') END`
          )
          .bind(row.id),
        db
          .prepare(
            `UPDATE seller_disputes
             SET status = 'SLA_BREACHED',
                 sla_breached_at = ?,
                 updated_at = ?
             WHERE id = ? AND status IN ('OPEN', 'WAITING_SELLER') AND sla_breached_at IS NULL`
          )
          .bind(nowIso, nowIso, row.id),
        db.prepare(`SELECT CASE WHEN changes() = 1 THEN 1 ELSE json('{"bad_invariant') END`),
        db
          .prepare(
            `UPDATE sellers
             SET reputation_score = MAX(0, COALESCE(reputation_score, 75) - ?),
                 mcp_quarantined_until = CASE
                   WHEN mcp_quarantined_until IS NULL OR mcp_quarantined_until < ? THEN ?
                   ELSE mcp_quarantined_until
                 END,
                 updated_at = ?
             WHERE id = ?`
          )
          .bind(SLA_BREACH_REPUTATION_PENALTY, quarantineUntilIso, quarantineUntilIso, nowIso, row.seller_id),
        db
          .prepare(
            `INSERT INTO security_logs (id, actor_name, action, target_id, severity, details, created_at)
             VALUES (?, 'SYSTEM_SLA_SWEEPER', 'DISPUTE_SLA_BREACHED', ?, 'CRITICAL', ?, ?)`
          )
          .bind(
            logId,
            row.seller_id,
            JSON.stringify({
              dispute_id: row.id,
              order_id: row.order_id,
              seller_id: row.seller_id,
              sla_deadline_at: row.seller_sla_deadline_at,
              reputation_penalty: SLA_BREACH_REPUTATION_PENALTY,
              mcp_quarantined_until: quarantineUntilIso,
            }),
            nowIso
          ),
      ]);
      breachedDisputeIds.push(row.id);
      if (!quarantinedSellerIds.includes(row.seller_id)) {
        quarantinedSellerIds.push(row.seller_id);
      }
    } catch {
      // Skip concurrent already-processed dispute
    }
  }

  return {
    breachedCount: breachedDisputeIds.length,
    breachedDisputeIds,
    quarantinedSellerIds,
  };
}

/**
 * IP Copyright Report endpoint (`POST /api/ip-copyright-reports`).
 */
export async function handleIpCopyrightReportRoute(request: Request, env: any): Promise<Response> {
  const method = request.method.toUpperCase();
  if (method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS_HEADERS });
  if (method !== 'POST') return jsonRes({ success: false, code: 'METHOD_NOT_ALLOWED', error: 'Method Not Allowed' }, 405);

  const db = env?.DB as D1Database | undefined;
  if (!db) return jsonRes({ success: false, code: 'DB_UNAVAILABLE', error: 'Database unavailable.' }, 503);

  const auth = await verifyMemberAuth(request, env).catch(() => ({ authorized: false, member: null }));
  const body = (await request.json().catch(() => ({}))) as any;
  const productId = String(body.product_id || '').trim();
  const reporterEmail = String(body.reporter_email || auth?.member?.email || '').trim().toLowerCase();
  const description = String(body.description || '').trim().slice(0, 1500);
  const evidenceUrl = String(body.evidence_url || '').trim().slice(0, 400) || null;

  if (!productId || !reporterEmail || !reporterEmail.includes('@') || description.length < 15) {
    return jsonRes(
      {
        success: false,
        code: 'INVALID_IP_REPORT',
        error: 'product_id, valid reporter_email, and description (>= 15 chars) are required.',
      },
      400
    );
  }
  const prod = await db
    .prepare('SELECT id, seller_id FROM seller_products WHERE id = ? AND deleted_at IS NULL LIMIT 1')
    .bind(productId)
    .first<{ id: string; seller_id: string }>()
    .catch(() => null);
  if (!prod) {
    return jsonRes({ success: false, code: 'PRODUCT_NOT_FOUND', error: 'Product not found.' }, 404);
  }

  const reportId = generateSecureId('iprep');
  const nowIso = new Date().toISOString();
  await db
    .prepare(
      `INSERT INTO ip_copyright_reports (
         id, reporter_member_id, reporter_email, product_id, seller_id,
         claim_type, evidence_url, description, status, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, 'IP_COPYRIGHT_REPORT', ?, ?, 'OPEN', ?, ?)`
    )
    .bind(
      reportId,
      auth?.member?.id || null,
      reporterEmail,
      prod.id,
      prod.seller_id,
      evidenceUrl,
      description,
      nowIso,
      nowIso
    )
    .run();

  return jsonRes({ success: true, report_id: reportId, claim_type: 'IP_COPYRIGHT_REPORT', status: 'OPEN' }, 201);
}
